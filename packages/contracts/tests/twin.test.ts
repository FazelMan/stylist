import { describe, expect, it } from 'vitest';
import { GlbError, readGlb, twinMeasurementsSchema, twinValuesCm } from '../src/twin';

/** A minimal GLB: header + JSON chunk (+ an empty BIN chunk), positions in metres. */
function glb(json: unknown, version = 2): Uint8Array {
  let text = JSON.stringify(json);
  while (text.length % 4 !== 0) text += ' ';
  const body = new TextEncoder().encode(text);
  const total = 12 + 8 + body.byteLength;
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, version, true);
  v.setUint32(8, total, true);
  v.setUint32(12, body.byteLength, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.set(body, 20);
  return out;
}

const manto = {
  asset: { version: '2.0', generator: 'CLO3D 2025.1' },
  meshes: [
    { primitives: [{ attributes: { POSITION: 0 } }] },
    { primitives: [{ attributes: { POSITION: 1, NORMAL: 2 } }] },
  ],
  accessors: [
    { count: 1200, min: [-0.27, 0, -0.12], max: [0.27, 1.05, 0.12] },
    { count: 300, min: [-0.32, 0.6, -0.1], max: [0.32, 1.02, 0.1] },
    { count: 300 },
  ],
};

describe('readGlb (M4.3)', () => {
  it('reads the bounding box in cm, the vertex count and the generator', () => {
    expect(readGlb(glb(manto))).toEqual({
      bboxCm: [64, 105, 24],
      vertices: 1500,
      meshes: 2,
      generator: 'CLO3D 2025.1',
    });
  });

  it('refuses what is not a glTF 2 mesh', () => {
    expect(() =>
      readGlb(new TextEncoder().encode('PK\u0003\u0004 a zip file, not a model')),
    ).toThrow(GlbError);
    expect(() => readGlb(glb(manto, 1))).toThrow('not glTF 2');
    expect(() => readGlb(glb({ ...manto, meshes: [] }))).toThrow(GlbError);
    expect(() => readGlb(glb({ ...manto, accessors: [{ count: 3 }] }))).toThrow('POSITION');
    const cut = glb(manto).subarray(0, 40);
    expect(() => readGlb(cut)).toThrow(GlbError);
  });
});

describe('twin measurements', () => {
  it('accepts the CAD sidecar and converts mm to cm', () => {
    const m = twinMeasurementsSchema.parse({
      tool: 'CLO',
      unit: 'mm',
      sizes: { M: { length: 1052, chest_flat: 545 }, L: { length: 1072 } },
    });
    expect(twinValuesCm(m)).toEqual([
      { size: 'M', key: 'length', valueCm: 105.2 },
      { size: 'M', key: 'chest_flat', valueCm: 54.5 },
      { size: 'L', key: 'length', valueCm: 107.2 },
    ]);
  });

  it('refuses an unknown key, tool or unit', () => {
    const base = { tool: 'CLO', unit: 'cm', sizes: { M: { length: 100 } } };
    expect(twinMeasurementsSchema.safeParse(base).success).toBe(true);
    expect(twinMeasurementsSchema.safeParse({ ...base, tool: 'MAYA' }).success).toBe(false);
    expect(twinMeasurementsSchema.safeParse({ ...base, unit: 'inch' }).success).toBe(false);
    expect(twinMeasurementsSchema.safeParse({ ...base, sizes: { M: { neck: 40 } } }).success).toBe(
      false,
    );
  });
});
