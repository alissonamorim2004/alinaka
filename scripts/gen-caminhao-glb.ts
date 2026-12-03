// Converte o caminhao_montado.stl (OpenSCAD) em public/models/caminhao-6x2.glb,
// separado em peças (cabine, chassi, pneus, aros) para o visualizador 3D pintar cada uma.
// Uso: node --experimental-strip-types scripts/gen-caminhao-glb.ts caminho/para/caminhao_montado.stl
//
// A separação usa as medidas do caminhao.scad (mm, Z para cima):
//   rodas em x = 43, 130, 158; centro z = 12; y = ±31; pneu Ø24, aro Ø14
//   cabine de x = 0 a 60, acima de z = 14
// Se o .scad mudar, ajuste as constantes abaixo.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const WHEEL_X = [43, 130, 158];
const WHEEL_Z = 12;
const RIM_R = 7.3;
const TIRE_R = 12.6;
const WHEEL_Y = [26, 36];
const CAB_MAX_X = 61;
const CAB_MIN_Z = 14.2;

type Part = "cabine" | "chassi" | "pneus" | "aros";
const PARTS: Part[] = ["cabine", "chassi", "pneus", "aros"];

const input = process.argv[2];
if (!input) {
  console.error("Informe o caminho do caminhao_montado.stl");
  process.exit(1);
}

/* ---------- leitura do STL (texto ou binário) ---------- */
function readStl(path: string): Float32Array {
  const buf = readFileSync(path);
  const triCount = buf.readUInt32LE(80);
  if (buf.length === 84 + triCount * 50) {
    const out = new Float32Array(triCount * 9);
    for (let t = 0; t < triCount; t++) {
      for (let k = 0; k < 9; k++) out[t * 9 + k] = buf.readFloatLE(84 + t * 50 + 12 + k * 4);
    }
    return out;
  }
  const nums: number[] = [];
  for (const m of buf.toString("utf8").matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
    nums.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  return new Float32Array(nums);
}

/* ---------- classificação de cada triângulo pelo centro ---------- */
function classify(cx: number, cy: number, cz: number): Part {
  const ay = Math.abs(cy);
  if (ay >= WHEEL_Y[0] && ay <= WHEEL_Y[1]) {
    for (const wx of WHEEL_X) {
      const r = Math.hypot(cx - wx, cz - WHEEL_Z);
      if (r <= RIM_R) return "aros";
      if (r <= TIRE_R) return "pneus";
    }
  }
  if (cx <= CAB_MAX_X && cz >= CAB_MIN_Z) return "cabine";
  return "chassi";
}

const tris = readStl(input);
const groups: Record<Part, { pos: number[]; idx: number[]; map: Map<string, number> }> = Object.fromEntries(
  PARTS.map((p) => [p, { pos: [], idx: [], map: new Map() }]),
) as never;

for (let t = 0; t < tris.length; t += 9) {
  const cx = (tris[t] + tris[t + 3] + tris[t + 6]) / 3;
  const cy = (tris[t + 1] + tris[t + 4] + tris[t + 7]) / 3;
  const cz = (tris[t + 2] + tris[t + 5] + tris[t + 8]) / 3;
  const g = groups[classify(cx, cy, cz)];
  for (let v = 0; v < 3; v++) {
    const x = tris[t + v * 3], y = tris[t + v * 3 + 1], z = tris[t + v * 3 + 2];
    // Z para cima (OpenSCAD) -> Y para cima (glTF): (x, y, z) -> (x, z, -y)
    const nx = x, ny = z, nz = -y;
    const key = `${nx.toFixed(4)},${ny.toFixed(4)},${nz.toFixed(4)}`;
    let i = g.map.get(key);
    if (i === undefined) {
      i = g.pos.length / 3;
      g.pos.push(nx, ny, nz);
      g.map.set(key, i);
    }
    g.idx.push(i);
  }
}

/* ---------- escrita do GLB ---------- */
const bin: Buffer[] = [];
let offset = 0;
const bufferViews: object[] = [];
const accessors: object[] = [];
const meshes: object[] = [];
const nodes: object[] = [];

function pushView(data: Buffer, target: number) {
  const pad = (4 - (data.length % 4)) % 4;
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length, target });
  bin.push(data, Buffer.alloc(pad));
  offset += data.length + pad;
  return bufferViews.length - 1;
}

for (const name of PARTS) {
  const g = groups[name];
  if (g.idx.length === 0) continue;
  const pos = Float32Array.from(g.pos);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[i + k]);
      max[k] = Math.max(max[k], pos[i + k]);
    }
  }
  const idx = Uint32Array.from(g.idx);
  const posView = pushView(Buffer.from(pos.buffer), 34962);
  accessors.push({ bufferView: posView, componentType: 5126, count: pos.length / 3, type: "VEC3", min, max });
  const posAcc = accessors.length - 1;
  const idxView = pushView(Buffer.from(idx.buffer), 34963);
  accessors.push({ bufferView: idxView, componentType: 5125, count: idx.length, type: "SCALAR" });
  const idxAcc = accessors.length - 1;
  meshes.push({ name, primitives: [{ attributes: { POSITION: posAcc }, indices: idxAcc }] });
  nodes.push({ name, mesh: meshes.length - 1 });
  console.log(`${name.padEnd(7)} ${String(idx.length / 3).padStart(6)} triângulos`);
}

const binBuf = Buffer.concat(bin);
const json = {
  asset: { version: "2.0", generator: "alinaka gen-caminhao-glb" },
  scene: 0,
  scenes: [{ nodes: nodes.map((_, i) => i) }],
  nodes,
  meshes,
  accessors,
  bufferViews,
  buffers: [{ byteLength: binBuf.length }],
};
let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);

const header = Buffer.alloc(12);
const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
header.writeUInt32LE(0x46546c67, 0); // "glTF"
header.writeUInt32LE(2, 4);
header.writeUInt32LE(total, 8);
const chunk = (len: number, type: number) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(len, 0);
  b.writeUInt32LE(type, 4);
  return b;
};

const outUrl = new URL("../public/models/caminhao-6x2.glb", import.meta.url);
mkdirSync(new URL("./", outUrl), { recursive: true });
writeFileSync(outUrl, Buffer.concat([header, chunk(jsonBuf.length, 0x4e4f534a), jsonBuf, chunk(binBuf.length, 0x004e4942), binBuf]));
console.log(`ok — public/models/caminhao-6x2.glb (${(total / 1024).toFixed(0)} KB)`);
