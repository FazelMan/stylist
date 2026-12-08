"""`uv run models-sync`: reads the provider model lists into ModelCatalog (docs/03 §1.5).

Exit codes: 0 ok; 1 a provider list could not be read or a key is missing; 2 a model used by
routing.yaml is REMOVED, DEPRECATED or unknown (logged as WARN and stored in the
`ai.modelsSync.status` setting; the API alerts SUPER_ADMIN in-app, Decision Q99). No route is ever
changed automatically."""

import os
import sys
from collections.abc import Callable
from datetime import UTC, datetime

import httpx
import psycopg
from ai_worker.log import log
from ai_worker.router import RouterConfig, load_router_config

from models_sync.catalog import CatalogRepo, PgCatalogRepo, routed_model_problems, sync_provider
from models_sync.fetch import SyncError, fetch_provider

EXIT_FETCH = 1
EXIT_ROUTED_MODEL = 2


def run(
    config: RouterConfig,
    repo: CatalogRepo,
    client: httpx.Client,
    env: dict[str, str],
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> int:
    code = 0
    unread: set[str] = set()
    for name, provider in config.providers.items():
        if not provider.enabled:
            continue  # M4.1: e.g. local_gpu before it is deployed
        key = env.get(provider.api_key_env)
        if not key:
            log("models-sync: key missing", level="ERROR", provider=name, env=provider.api_key_env)
            code = EXIT_FETCH
            unread.add(name)
            continue
        try:
            entries = fetch_provider(client, name, provider, key)
        except SyncError as err:
            log("models-sync: list not read", level="ERROR", provider=name, detail=str(err))
            code = EXIT_FETCH
            unread.add(name)
            continue
        report = sync_provider(repo, name, entries, now())
        log(
            "models-sync: provider synced",
            provider=name,
            seen=report.seen,
            added=report.added,
            removed=report.removed,
        )
    problems = routed_model_problems(config, repo, frozenset(unread))
    repo.record_check(now(), problems)
    for problem in problems:
        log("models-sync: routed model not active", level="WARN", detail=problem)
    if problems:
        return EXIT_ROUTED_MODEL
    return code


def _dsn(url: str) -> str:
    return url.split("?", 1)[0]


def main() -> int:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        log("models-sync: DATABASE_URL is required", level="ERROR")
        return EXIT_FETCH
    # Only the yaml files: admin overrides are runtime switches, not the routed model list.
    config = load_router_config()
    with psycopg.connect(_dsn(database_url), autocommit=True) as conn, httpx.Client() as client:
        return run(config, PgCatalogRepo(conn), client, dict(os.environ))


if __name__ == "__main__":
    sys.exit(main())
