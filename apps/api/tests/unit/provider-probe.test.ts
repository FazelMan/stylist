// ADR 0075: reading a provider's free balance endpoints and the health rule (fake fetcher; no
// provider is reached).
import { describe, expect, it } from 'vitest';
import {
  healthOf,
  probeAccount,
  type Fetcher,
  type ProbeResult,
} from '../../src/infra/ai-accounts/provider-probe';

const answers =
  (map: Record<string, { status: number; body?: unknown }>): Fetcher =>
  (url) =>
    Promise.resolve({ body: null, ...(map[url] ?? { status: 404 }) });

const ok = (over: Partial<Extract<ProbeResult, { kind: 'ok' }>> = {}) =>
  ({
    kind: 'ok',
    balanceMicroUsd: 5_000_000n,
    reservedMicroUsd: 0n,
    spentMicroUsd: null,
    rpm: 15,
    plan: null,
    planExpiresAt: null,
    quotaLimit: null,
    quotaRemaining: null,
    quotaResetsAt: null,
    freeUsable: false,
    ...over,
  }) satisfies ProbeResult;

describe('probeAccount', () => {
  it('reads an APInex wallet and plan into micro-dollars', async () => {
    const r = await probeAccount(
      'apinex',
      'k',
      answers({
        'https://api.apinex.bond/v1/balance': {
          status: 200,
          body: { balance_usd: 7.61, reserved_usd: 0.25, rpm: 60, api_key: { spent_usd: 1.2 } },
        },
        'https://api.apinex.bond/v1/subscription': {
          status: 200,
          body: { plan: 'plan15', allowed: true, token_limit: 100, tokens_remaining: 40 },
        },
      }),
    );
    expect(r).toMatchObject({
      kind: 'ok',
      balanceMicroUsd: 7_610_000n,
      reservedMicroUsd: 250_000n,
      spentMicroUsd: 1_200_000n,
      rpm: 60,
      plan: 'plan15',
      freeUsable: true,
      quotaLimit: 100n,
      quotaRemaining: 40n,
    });
  });

  it('maps refusals and odd answers to fixed codes', async () => {
    const at = (status: number, body: unknown = null) =>
      probeAccount(
        'apinex',
        'k',
        answers({ 'https://api.apinex.bond/v1/balance': { status, body } }),
      );
    expect(await at(401)).toEqual({ kind: 'invalid' });
    expect(await at(403)).toEqual({ kind: 'invalid' });
    expect(await at(500)).toEqual({ kind: 'error', message: 'HTTP 500' });
    expect(await at(200, { nope: 1 })).toEqual({ kind: 'error', message: 'UNEXPECTED_ANSWER' });
    const offline = await probeAccount('apinex', 'k', () =>
      Promise.resolve({ status: 0, error: 'ECONNRESET' }),
    );
    expect(offline).toEqual({ kind: 'error', message: 'UNREACHABLE' });
  });

  it('reads OpenRouter credits as balance minus usage', async () => {
    const r = await probeAccount(
      'openrouter',
      'k',
      answers({
        'https://openrouter.ai/api/v1/credits': {
          status: 200,
          body: { data: { total_credits: 10, total_usage: 2.5 } },
        },
      }),
    );
    expect(r).toMatchObject({ kind: 'ok', balanceMicroUsd: 7_500_000n, freeUsable: null });
  });
});

describe('healthOf', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const low = 2_000_000n;
  it('empty without plan and money; quota when the plan is used up but money is left', () => {
    expect(healthOf(ok({ balanceMicroUsd: 0n }), low, now)).toEqual({
      health: 'empty',
      message: 'NO_PLAN_NO_MONEY',
      paidUsable: false,
    });
    expect(healthOf(ok({ plan: 'plan15', freeUsable: false }), low, now).health).toBe('quota');
  });
  it('low under the threshold, near the plan end, or under 5% of the tokens', () => {
    expect(healthOf(ok({ balanceMicroUsd: 1_000_000n }), low, now).message).toBe('LOW_BALANCE');
    expect(
      healthOf(
        ok({ plan: 'p', freeUsable: true, planExpiresAt: new Date('2026-12-21T00:00:00Z') }),
        low,
        now,
      ).message,
    ).toBe('PLAN_ENDING');
    expect(
      healthOf(
        ok({ plan: 'p', freeUsable: true, quotaLimit: 1000n, quotaRemaining: 10n }),
        low,
        now,
      ).message,
    ).toBe('QUOTA_LOW');
    expect(healthOf(ok(), low, now)).toEqual({ health: 'ok', message: null, paidUsable: true });
  });
  it('reserved money is not available', () => {
    const r = healthOf(ok({ balanceMicroUsd: 3_000_000n, reservedMicroUsd: 3_000_000n }), low, now);
    expect(r).toMatchObject({ health: 'empty', paidUsable: false });
  });
});
