/**
 * A small real GLB (glTF 2.0 binary) as CLO exports it: header, JSON chunk and a BIN chunk with
 * the positions of a box of the given size in metres (8 vertices).
 */
export function garmentGlb(widthM: number, heightM: number, depthM: number): Buffer {
  const xs = [-widthM / 2, widthM / 2];
  const ys = [0, heightM];
  const zs = [-depthM / 2, depthM / 2];
  const positions = new Float32Array(
    xs.flatMap((x) => ys.flatMap((y) => zs.flatMap((z) => [x, y, z]))),
  );
  const bin = Buffer.from(positions.buffer);
  const gltf = {
    asset: { version: '2.0', generator: 'CLO3D 2025.1.192 (glTF exporter)' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'Manteau_Body' }],
    meshes: [{ name: 'Manteau_Body', primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.byteLength }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 8,
        type: 'VEC3',
        min: [xs[0], ys[0], zs[0]],
        max: [xs[1], ys[1], zs[1]],
      },
    ],
  };
  let text = JSON.stringify(gltf);
  while (text.length % 4 !== 0) text += ' ';
  const json = Buffer.from(text, 'utf8');
  const total = 12 + 8 + json.byteLength + 8 + bin.byteLength;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(json.byteLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  json.copy(out, 20);
  const binAt = 20 + json.byteLength;
  out.writeUInt32LE(bin.byteLength, binAt);
  out.writeUInt32LE(0x004e4942, binAt + 4);
  bin.copy(out, binAt + 8);
  return out;
}
