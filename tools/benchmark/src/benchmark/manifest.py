"""manifest.jsonl (docs/05 §3): one case per line. Image paths are relative to the manifest and
may not leave its folder; reference roles keep the fixed order of docs/03 §3.1."""

import itertools
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ai_worker.ai.request import AiJobInput, Headwear, PersonaDescription, Ref, Structured
from ai_worker.router.types import RefRole
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

_ORDER: dict[str, int] = {"PERSON": 0, "PERSONA": 0, "GARMENT": 1, "DETAIL": 2}


class ManifestError(Exception):
    def __init__(self, line: int, message: str) -> None:
        super().__init__(f"manifest line {line}: {message}")
        self.line = line


class _Ref(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1)
    role: RefRole


class _Line(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
    capability: str | None = None
    refs: list[_Ref] = Field(min_length=1, max_length=6)
    structured: Structured
    details: str | None = Field(default=None, max_length=500)
    tags: list[str] = Field(default_factory=list)
    # Garment measurements (docs/02 form) and expected labels; kept for the report and P0.4.
    measurements: dict[str, Any] | None = None
    expected: dict[str, Any] | None = None
    # ADR 0063: a model described in words (no persona image) and the head covering, as the
    # studio sends them.
    persona: PersonaDescription | None = None
    headwear: Headwear | None = None

    @field_validator("refs")
    @classmethod
    def _ordered(cls, refs: list[_Ref]) -> list[_Ref]:
        for prev, ref in itertools.pairwise(refs):
            if _ORDER[prev.role] > _ORDER[ref.role]:
                raise ValueError("refs must be in order person/persona, garment, detail")
        return refs


@dataclass(frozen=True)
class CaseRef:
    path: Path
    role: RefRole


@dataclass(frozen=True)
class Case:
    id: str
    capability: str | None
    refs: tuple[CaseRef, ...]
    structured: Structured
    details: str | None
    tags: list[str]
    measurements: dict[str, Any] | None
    expected: dict[str, Any] | None
    persona: PersonaDescription | None = None
    headwear: Headwear | None = None

    @property
    def has_person(self) -> bool:
        """A photo of a real person (golden set): the emergency switch applies (ADR 0011)."""
        return any(r.role == "PERSON" for r in self.refs)

    def job_input(self) -> AiJobInput:
        """The same input model the worker validates; media ids are the case-local indexes."""
        return AiJobInput(
            refs=[Ref(media_id=str(i), role=r.role) for i, r in enumerate(self.refs)],
            structured=self.structured,
            details=self.details,
            persona=self.persona,
            headwear=self.headwear,
        )


def load_manifest(path: Path) -> list[Case]:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as err:
        raise ManifestError(0, f"cannot read {path.name}: {err.strerror}") from err
    root = path.resolve().parent
    cases: list[Case] = []
    seen: set[str] = set()
    for number, raw in enumerate(text.splitlines(), start=1):
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as err:
            raise ManifestError(number, f"invalid JSON ({err.msg})") from err
        try:
            line = _Line.model_validate(data)
        except ValidationError as err:
            first = err.errors()[0]
            where = ".".join(str(p) for p in first["loc"])
            raise ManifestError(number, f"{where}: {first['msg']}") from err
        if line.id in seen:
            raise ManifestError(number, f"duplicate id {line.id}")
        seen.add(line.id)
        refs = []
        for ref in line.refs:
            file = (root / ref.path).resolve()
            if not file.is_relative_to(root):
                raise ManifestError(number, f"{ref.path} is outside the manifest folder")
            if not file.is_file():
                raise ManifestError(number, f"{ref.path} not found")
            refs.append(CaseRef(file, ref.role))
        cases.append(
            Case(
                line.id,
                line.capability,
                tuple(refs),
                line.structured,
                line.details,
                line.tags,
                line.measurements,
                line.expected,
                line.persona,
                line.headwear,
            )
        )
    if not cases:
        raise ManifestError(0, "no cases")
    return cases
