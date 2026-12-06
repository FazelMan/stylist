# Offline evaluation results (M1.13, Decision Q159)

- `runs/<configKey>.json`: the EvalRun of a real-provider benchmark run of one configuration
  (prompts, `routing.yaml`, `providers.yaml`, `qc.yaml`). `configKey` comes from
  `uv run benchmark run …`, which writes `evalrun.json`; copy it here under that name.
- `baseline.json`: the approved EvalRun every new configuration is compared with.
- `gate.yaml`: hard tags and tolerance.

CI (`.github/workflows/eval-gate.yml`) runs `benchmark check` on every change of those files: the
current configuration must have a committed, real (not Fake) run that passes the gate. CI never
calls a provider and holds no provider key; the real run happens outside CI with the keys from
the local Vault (ADR 0016).
