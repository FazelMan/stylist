// Testcontainers reads DOCKER_HOST but not the active `docker context` (e.g. Kiri, Colima).
// When DOCKER_HOST is unset, take the endpoint of the current docker context (PROGRESS.md Q45).
import { execFileSync } from 'node:child_process';

export function ensureDockerHost() {
  if (process.env.DOCKER_HOST) return;
  try {
    const host = execFileSync(
      'docker',
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    if (host) process.env.DOCKER_HOST = host;
  } catch {
    // No docker CLI: let Testcontainers use its own defaults.
  }
}
