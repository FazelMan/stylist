// M3.2 (ADR 0030): the TS geometry plan equals the worker's, case by case (one shared fixture).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GEOMETRY_VERSION, type GarmentKind, hemPlan, sleevePlan } from '@stylist/contracts';

interface Case {
  kind: GarmentKind | null;
  measurements: { length?: number; inseam?: number };
  heightCm: number | null;
  plan: { hemCm: number; share: number; landmark: string } | null;
}
const fixture = JSON.parse(
  readFileSync(
    join(__dirname, '../../../ai-worker/tests/fixtures/hem_plan_parity.json'),
    'utf8',
  ),
) as {
  version: string;
  cases: Case[];
  sleeves: {
    kind: GarmentKind;
    sleeveCm: number | null;
    heightCm: number | null;
    plan: { ratio: number; end: string } | null;
  }[];
};

describe('hemPlan parity with the worker', () => {
  it('same version', () => {
    expect(fixture.version).toBe(GEOMETRY_VERSION);
  });
  it.each(fixture.cases)('$kind $measurements on $heightCm', (c) => {
    expect(hemPlan(c.kind, c.measurements, c.heightCm)).toEqual(c.plan);
  });
  it.each(fixture.sleeves)('sleeve $kind $sleeveCm on $heightCm', (c) => {
    expect(sleevePlan(c.kind, c.sleeveCm, c.heightCm)).toEqual(c.plan);
  });
});
