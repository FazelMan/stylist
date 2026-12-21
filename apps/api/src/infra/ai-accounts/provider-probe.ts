import { Agent, get } from 'node:https';
import type { AiAccountHealth, AiProvider } from '@stylist/contracts';
import { z } from 'zod';

/**
 * ADR 0075: free GET endpoints that report an account's money and limits. No generation, no
 * charge. Through the egress proxy (HTTPS_PROXY), never logging the key or the body.
 */

export type ProbeResult =
  | { kind: 'invalid' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ok';
      balanceMicroUsd: bigint | null;
      reservedMicroUsd: bigint | null;
      spentMicroUsd: bigint | null;
      rpm: number | null;
      plan: string | null;
      planExpiresAt: Date | null;
      quotaLimit: bigint | null;
      quotaRemaining: bigint | null;
      quotaResetsAt: Date | null;
      /** free/ models usable (subscription allowed); null = provider has no such notion. */
      freeUsable: boolean | null;
    };

type Fetched = { status: number; body: unknown } | { status: 0; error: string };

const MAX_BODY = 65_536;
const TIMEOUT_MS = 8000;

/** One JSON GET through the environment proxy. Exported for tests (replaced by a fake). */
export function getJson(url: string, key: string): Promise<Fetched> {
  return new Promise<Fetched>((resolve) => {
    let settled = false;
    const done = (v: Fetched) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    try {
      const req = get(
        url,
        {
          agent: new Agent({ proxyEnv: process.env }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        },
        (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (s: string) => {
            raw += s;
            if (raw.length > MAX_BODY) res.destroy();
          });
          res.on('end', () => {
            let body: unknown;
            try {
              body = raw ? JSON.parse(raw) : null;
            } catch {
              body = null;
            }
            done({ status: res.statusCode ?? 0, body });
          });
          res.on('error', () => {
            done({ status: 0, error: 'response' });
          });
          res.on('close', () => {
            done({ status: 0, error: 'closed' });
          });
        },
      );
      req.on('error', (err) => {
        done({ status: 0, error: err.name || 'network' });
      });
    } catch (err) {
      done({ status: 0, error: (err as Error).name || 'network' });
    }
  });
}

export type Fetcher = typeof getJson;

const usd = (v: number | null | undefined): bigint | null =>
  typeof v === 'number' && Number.isFinite(v) ? BigInt(Math.round(v * 1_000_000)) : null;
const date = (v: string | null | undefined): Date | null => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const count = (v: number | null | undefined): bigint | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? BigInt(Math.floor(v)) : null;

const apinexBalance = z.object({
  balance_usd: z.number(),
  reserved_usd: z.number().nullish(),
  rpm: z.number().int().nullish(),
  api_key: z.object({ spent_usd: z.number().nullish() }).nullish(),
});
const apinexSubscription = z.object({
  plan: z.string().nullish(),
  expires_at_utc: z.string().nullish(),
  token_limit: z.number().nullish(),
  tokens_remaining: z.number().nullish(),
  resets_at_utc: z.string().nullish(),
  allowed: z.boolean().nullish(),
});
const openrouterCredits = z.object({
  data: z.object({ total_credits: z.number(), total_usage: z.number() }),
});

function refused(status: number): ProbeResult | null {
  if (status === 401 || status === 403) return { kind: 'invalid' };
  if (status === 0) return { kind: 'error', message: 'UNREACHABLE' };
  if (status !== 200) return { kind: 'error', message: `HTTP ${status}` };
  return null;
}

async function apinex(key: string, fetcher: Fetcher): Promise<ProbeResult> {
  const b = await fetcher('https://api.apinex.bond/v1/balance', key);
  const bad = refused(b.status);
  if (bad) return bad;
  const balance = apinexBalance.safeParse('body' in b ? b.body : null);
  if (!balance.success) return { kind: 'error', message: 'UNEXPECTED_ANSWER' };
  // The subscription endpoint is optional: an account without a plan answers 404 or no plan.
  const s = await fetcher('https://api.apinex.bond/v1/subscription', key);
  const sub = s.status === 200 ? apinexSubscription.safeParse('body' in s ? s.body : null) : null;
  const plan = sub?.success ? sub.data : null;
  return {
    kind: 'ok',
    balanceMicroUsd: usd(balance.data.balance_usd),
    reservedMicroUsd: usd(balance.data.reserved_usd),
    spentMicroUsd: usd(balance.data.api_key?.spent_usd),
    rpm: balance.data.rpm ?? null,
    plan: plan?.plan ?? null,
    planExpiresAt: date(plan?.expires_at_utc),
    quotaLimit: count(plan?.token_limit),
    quotaRemaining: count(plan?.tokens_remaining),
    quotaResetsAt: date(plan?.resets_at_utc),
    freeUsable: plan ? plan.allowed === true : false,
  };
}

async function openrouter(key: string, fetcher: Fetcher): Promise<ProbeResult> {
  const r = await fetcher('https://openrouter.ai/api/v1/credits', key);
  const bad = refused(r.status);
  if (bad) return bad;
  const parsed = openrouterCredits.safeParse('body' in r ? r.body : null);
  if (!parsed.success) return { kind: 'error', message: 'UNEXPECTED_ANSWER' };
  return {
    kind: 'ok',
    balanceMicroUsd: usd(parsed.data.data.total_credits - parsed.data.data.total_usage),
    reservedMicroUsd: null,
    spentMicroUsd: usd(parsed.data.data.total_usage),
    rpm: null,
    plan: null,
    planExpiresAt: null,
    quotaLimit: null,
    quotaRemaining: null,
    quotaResetsAt: null,
    freeUsable: null,
  };
}

export function probeAccount(
  provider: AiProvider,
  key: string,
  fetcher: Fetcher = getJson,
): Promise<ProbeResult> {
  switch (provider) {
    case 'apinex':
      return apinex(key, fetcher);
    case 'openrouter':
      return openrouter(key, fetcher);
  }
}

const DAY_MS = 86_400_000;

/** Reason codes (shown through fa.json admin.aiAccounts.reason_*). */
export type HealthCode =
  'NO_PLAN_NO_MONEY' | 'PLAN_QUOTA_USED' | 'LOW_BALANCE' | 'PLAN_ENDING' | 'QUOTA_LOW';

/**
 * The account's health from a probe (Varzeshkar's tested rule): empty = neither a usable plan
 * nor wallet money; quota = no usable plan but money; low = wallet under the provider threshold,
 * the plan ends within 3 days, or under 5% of today's tokens left.
 */
export function healthOf(
  probe: Extract<ProbeResult, { kind: 'ok' }>,
  lowMicroUsd: bigint,
  now: Date,
): { health: AiAccountHealth; message: HealthCode | null; paidUsable: boolean } {
  const available =
    probe.balanceMicroUsd === null ? null : probe.balanceMicroUsd - (probe.reservedMicroUsd ?? 0n);
  const paidUsable = available === null ? true : available > 0n;
  const freeUsable = probe.freeUsable === true;
  if (!paidUsable && !freeUsable) {
    return { health: 'empty', message: 'NO_PLAN_NO_MONEY', paidUsable };
  }
  if (probe.freeUsable === false && paidUsable && probe.plan !== null) {
    return { health: 'quota', message: 'PLAN_QUOTA_USED', paidUsable };
  }
  if (available !== null && available < lowMicroUsd) {
    return { health: 'low', message: 'LOW_BALANCE', paidUsable };
  }
  if (probe.planExpiresAt && probe.planExpiresAt.getTime() - now.getTime() < 3 * DAY_MS) {
    return { health: 'low', message: 'PLAN_ENDING', paidUsable };
  }
  if (
    probe.quotaLimit &&
    probe.quotaRemaining !== null &&
    probe.quotaLimit > 0n &&
    probe.quotaRemaining * 100n < probe.quotaLimit * 5n
  ) {
    return { health: 'low', message: 'QUOTA_LOW', paidUsable };
  }
  return { health: 'ok', message: null, paidUsable };
}
