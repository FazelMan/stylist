"""ADR 0014 owner conditions 2 and 3:
- with NODE_ENV=production the worker does not start on PROVISIONAL config, a PROVISIONAL admin
  override, a hard QC check without a licensed model, or a missing provider key;
- the Router and QC import and run without the queue, the database driver or object storage."""

import json
import os
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest
import yaml

from ai_worker.ai.readiness import assert_production_ready, production_problems
from ai_worker.qc import QcOutput, QualityControl, load_qc_config
from ai_worker.router import DEFAULT_CONFIG_DIR, ConfigError, load_router_config

KEYS = {"OPENROUTER_API_KEY": "k1", "APINEX_API_KEY": "k2"}


class Licensed:
    available = True

    def score(self, qc_in: object, out: QcOutput) -> float:
        return 0.0


def approved_dir(tmp_path: Path) -> Path:
    """A copy of the shipped config with both files marked APPROVED."""
    target = tmp_path / "config"
    shutil.copytree(DEFAULT_CONFIG_DIR, target)
    for name in ("routing.yaml", "qc.yaml"):
        path = target / name
        data = yaml.safe_load(path.read_text())
        data["status"] = "APPROVED"
        path.write_text(yaml.safe_dump(data))
    return target


def licensed_qc(config_dir: Path) -> QualityControl:
    names = ("top_length", "leg_shape", "face_preservation", "safety")
    return QualityControl(load_qc_config(config_dir), {n: Licensed() for n in names})


def test_shipped_config_blocks_production() -> None:
    router = load_router_config()
    qc = QualityControl(load_qc_config())
    with pytest.raises(ConfigError) as err:
        assert_production_ready("production", router, qc, KEYS)
    assert err.value.code == "CONFIG_PROVISIONAL_IN_PRODUCTION"
    provisional, _ = production_problems(router, qc, KEYS)
    joined = " ".join(provisional)
    assert "routing" in joined and "qc" in joined and "safety" in joined


@pytest.mark.parametrize("env", ["development", "test"])
def test_shipped_config_is_fine_outside_production(env: str) -> None:
    assert_production_ready(env, load_router_config(), QualityControl(load_qc_config()), {})


def test_approved_config_with_models_and_keys_starts(tmp_path: Path) -> None:
    cfg = approved_dir(tmp_path)
    assert_production_ready("production", load_router_config(cfg), licensed_qc(cfg), KEYS)


@pytest.mark.parametrize("which", ["routing.yaml", "qc.yaml"])
def test_each_provisional_file_blocks_production(tmp_path: Path, which: str) -> None:
    cfg = approved_dir(tmp_path)
    data = yaml.safe_load((cfg / which).read_text())
    data["status"] = "PROVISIONAL"
    (cfg / which).write_text(yaml.safe_dump(data))
    with pytest.raises(ConfigError) as err:
        assert_production_ready("production", load_router_config(cfg), licensed_qc(cfg), KEYS)
    assert err.value.code == "CONFIG_PROVISIONAL_IN_PRODUCTION"


def test_provisional_admin_override_blocks_production(tmp_path: Path) -> None:
    cfg = approved_dir(tmp_path)
    route = {"provider": "openrouter", "protocol": "openrouter_images", "model": "x/y"}
    router = load_router_config(
        cfg, routing_override={"capabilities": {"garment_on_model": [route]}}
    )
    with pytest.raises(ConfigError) as err:
        assert_production_ready("production", router, licensed_qc(cfg), KEYS)
    assert err.value.code == "CONFIG_PROVISIONAL_IN_PRODUCTION"


def test_hard_check_without_model_blocks_production(tmp_path: Path) -> None:
    cfg = approved_dir(tmp_path)
    qc = QualityControl(load_qc_config(cfg), {"safety": Licensed()})
    with pytest.raises(ConfigError) as err:
        assert_production_ready("production", load_router_config(cfg), qc, KEYS)
    assert "face_preservation" in str(err.value)


def test_missing_key_blocks_production(tmp_path: Path) -> None:
    cfg = approved_dir(tmp_path)
    with pytest.raises(ConfigError) as err:
        assert_production_ready(
            "production", load_router_config(cfg), licensed_qc(cfg), {"OPENROUTER_API_KEY": "k"}
        )
    assert err.value.code == "PROVIDER_KEY_MISSING" and "APINEX_API_KEY" in str(err.value)


def test_worker_process_refuses_to_start_in_production(tmp_path: Path) -> None:
    """The real entry point exits with code 3 before touching any job."""
    env = {
        **os.environ,
        "NODE_ENV": "production",
        "FAKE_PROVIDER": "0",
        "OPENROUTER_API_KEY": "k1",
        "APINEX_API_KEY": "k2",
        "DATABASE_URL": "postgresql://u:p@127.0.0.1:9/none",
    }
    code = textwrap.dedent(
        """
        import sys
        from unittest import mock
        import ai_worker.__main__ as m
        # No database: the overrides read returns nothing.
        with mock.patch.object(m.psycopg, "connect"), mock.patch.object(
            m, "load_overrides", return_value={}
        ), mock.patch.object(m, "S3Storage"):
            sys.exit(m.main([]))
        """
    )
    proc = subprocess.run(  # noqa: S603 - fixed interpreter and inline code
        [sys.executable, "-c", code], env=env, capture_output=True, text=True, timeout=60
    )
    assert proc.returncode == 3, proc.stderr
    assert "CONFIG_PROVISIONAL_IN_PRODUCTION" in proc.stdout


def test_router_and_qc_run_without_queue_db_or_storage(tmp_path: Path) -> None:
    """tools/benchmark imports these directly (ADR 0014, condition 3)."""
    code = textwrap.dedent(
        """
        import json, sys
        from ai_worker.router import (
            FakeAdapter, GenerationRequest, RefImage, build_router, load_router_config,
        )
        from ai_worker.qc import QcInput, QualityControl, load_qc_config
        from ai_worker.prompts import Prompts
        from PIL import Image
        import io

        buf = io.BytesIO(); Image.new("RGB", (600, 800), (180, 30, 40)).save(buf, "PNG")
        ref = RefImage(buf.getvalue(), "image/png", "GARMENT")
        req = GenerationRequest(prompt="p", images=(ref,))
        router = build_router(load_router_config(), fake=True, fake_adapter=FakeAdapter())
        qc = QualityControl(load_qc_config())
        garment = Image.open(io.BytesIO(buf.getvalue())).convert("RGB")
        route = router.routes("garment_on_model")[1]
        attempt = router.run_route(route, req, lambda r, _: qc.evaluate(QcInput(garment), r.images))
        text, version = Prompts().render("garment_on_model", route.model, {
            "roles": ["person", "garment"], "category": "top", "length_class": None, "fit": None,
            "leg_shape": None, "length_cm": None, "model_height_cm": None, "details": None})
        forbidden = [m for m in ("psycopg", "boto3", "ai_worker.queue", "ai_worker.storage")
                     if m in sys.modules]
        print(json.dumps({"ok": attempt.ok, "verdict": attempt.evaluation.decision.verdict,
                          "version": version, "forbidden": forbidden}))
        """
    )
    env = {k: v for k, v in os.environ.items() if not k.startswith(("DATABASE", "S3_"))}
    proc = subprocess.run(  # noqa: S603 - fixed interpreter and inline code
        [sys.executable, "-c", code], env=env, capture_output=True, text=True, timeout=60
    )
    assert proc.returncode == 0, proc.stderr
    report = json.loads(proc.stdout.strip().splitlines()[-1])
    assert report == {
        "ok": True,
        "verdict": "PASS",
        "version": "garment_on_model/default@10",
        "forbidden": [],
    }


def test_media_scope_claims_media_jobs_only() -> None:
    # ADR 0045: a media-only worker never claims a job that calls a model.
    from ai_worker.__main__ import JOB_TYPES, job_types
    from ai_worker.queue import AI_JOB_TYPES, MEDIA_JOB_TYPES

    assert job_types("media") == MEDIA_JOB_TYPES
    assert not set(job_types("media")) & set(AI_JOB_TYPES)
    assert job_types("all") == JOB_TYPES


def test_worker_scope_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    from ai_worker.settings import Settings

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost:5432/d")
    assert Settings().scope == "all"
    monkeypatch.setenv("WORKER_SCOPE", "media")
    assert Settings().scope == "media"
    monkeypatch.setenv("WORKER_SCOPE", "everything")
    with pytest.raises(ValueError):
        Settings()


def test_media_scope_embeds_locally_without_any_provider() -> None:
    # ADR 0048: the media worker loads the SigLIP embedder too. That is only acceptable because
    # embedding runs on the local CPU: the module imports no network client and no router code.
    import ast
    import inspect

    import ai_worker.router.embedding as embedding

    imported: set[str] = set()
    for node in ast.walk(ast.parse(inspect.getsource(embedding))):
        if isinstance(node, ast.Import):
            imported |= {a.name for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            imported.add(node.module or "")
    roots = {m.split(".")[0] for m in imported}
    assert not roots & {"httpx", "requests", "urllib", "socket"}
    assert not {m for m in imported if m.startswith("ai_worker")}
