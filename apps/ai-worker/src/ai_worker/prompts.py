"""Prompt templates built from structured data (docs/03 §3), versioned per capability and model
family: config/prompts/{capability}/{model_family}.j2, falling back to default.j2. The version is
the `{# version: ... #}` header of the template and goes to job.qc.promptVersion."""

import re
from pathlib import Path
from typing import Any

import jinja2

from ai_worker.router.config import DEFAULT_CONFIG_DIR, ConfigError

_VERSION = re.compile(r"\{#\s*version:\s*(\S+)\s*#\}")


def model_family(model: str) -> str:
    """google/gemini-3.1-flash-image → gemini; openai/gpt-image-2.6 → gpt."""
    name = model.rsplit("/", 1)[-1]
    return re.split(r"[-_.:]", name, maxsplit=1)[0].lower() or "default"


class Prompts:
    def __init__(
        self, config_dir: Path = DEFAULT_CONFIG_DIR, prompts_dir: Path | None = None
    ) -> None:
        # prompts_dir: another folder shaped like config/prompts (tools/benchmark --prompt-dir).
        self._dir = prompts_dir or config_dir / "prompts"
        # Plain-text prompts for model APIs, never HTML: autoescape would corrupt them.
        self._env = jinja2.Environment(
            loader=jinja2.FileSystemLoader(self._dir),
            undefined=jinja2.StrictUndefined,
            autoescape=False,  # noqa: S701 - plain-text model prompts, not HTML
            keep_trailing_newline=False,
            trim_blocks=True,
            lstrip_blocks=True,
        )

    def _template_name(self, capability: str, model: str) -> str:
        specific = f"{capability}/{model_family(model)}.j2"
        if (self._dir / specific).is_file():
            return specific
        return f"{capability}/default.j2"

    def render(self, capability: str, model: str, variables: dict[str, Any]) -> tuple[str, str]:
        """(prompt text, prompt version)."""
        name = self._template_name(capability, model)
        path = self._dir / name
        if not path.is_file():
            raise ConfigError("PROMPT_MISSING", name)
        match = _VERSION.search(path.read_text(encoding="utf-8"))
        if match is None:
            raise ConfigError("PROMPT_UNVERSIONED", name)
        text = self._env.get_template(name).render(**variables)
        return " ".join(line.strip() for line in text.splitlines() if line.strip()), match.group(1)
