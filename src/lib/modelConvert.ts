/**
 * Converte o arquivo 3D enviado no painel (.3mf, .stl ou .glb) em um .glb leve para a loja.
 * Roda no navegador do admin; só é carregado pelo painel.
 *
 * - 3MF: lê o formato do Bambu Studio (peças em 3D/Objects/*.model, cor pelo filamento de cada peça
 *   em Metadata/model_settings.config + project_settings.config) e o 3MF padrão (basematerials).
 *   Pintura multicolor feita com o pincel (paint_color) não é lida: a peça fica com a cor do filamento dela.
 * - STL: peça única, sem cor.
 * - Peças da mesma cor são unidas; a malha é simplificada (meshoptimizer) até `targetTriangles`.
 * - Se o resultado tiver uma cor só, a peça se chama "cor" e o visualizador pinta com a cor escolhida pelo cliente.
 */
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

interface Part {
  name: string;
  color: string;
  positions: Float32Array;
  indices: Uint32Array;
}

export interface ConvertResult {
  blob: Blob;
  triangles: number;
  originalTriangles: number;
  colors: string[];
  /** Medidas do modelo em mm (largura, altura, profundidade). */
  size: [number, number, number];
}

export const ACCEPTED_MODEL_EXT = [".3mf", ".stl", ".glb"];
const DEFAULT_COLOR = "#d9d4cc";

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function convertModel(
  file: File,
  targetTriangles = 100_000,
  onStatus: (s: string) => void = () => {},
): Promise<ConvertResult> {
  const ext = file.name.toLowerCase().split(".").pop();
  const buf = await file.arrayBuffer();
  onStatus("Lendo o arquivo…");
  await tick();

  let parts: Part[];
  if (ext === "3mf") parts = parse3mf(new Uint8Array(buf));
  else if (ext === "stl") parts = parseStl(buf);
  else if (ext === "glb") parts = await parseGlb(buf);
  else throw new Error("Formato não suportado. Use .3mf, .stl ou .glb.");

  if (ext !== "glb") parts.forEach((p) => zUpToYUp(p.positions));
  if (ext !== "glb") parts = mergeByColor(parts);
  if (!parts.length) throw new Error("Nenhuma malha encontrada no arquivo.");

  const originalTriangles = parts.reduce((s, p) => s + p.indices.length / 3, 0);
  if (originalTriangles > targetTriangles) {
    onStatus(`Simplificando ${fmt(originalTriangles)} triângulos…`);
    await tick();
    await MeshoptSimplifier.ready;
    const ratio = targetTriangles / originalTriangles;
    parts = parts.map((p) => {
      const target = Math.max(3, Math.floor((p.indices.length * ratio) / 3) * 3);
      const [idx] = MeshoptSimplifier.simplify(p.indices, p.positions, 3, target, 0.02);
      return compact({ ...p, indices: idx });
    });
  }

  onStatus("Gerando o arquivo para a loja…");
  await tick();
  const scene = new THREE.Scene();
  const box = new THREE.Box3();
  for (const p of parts) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(p.positions, 3));
    const vertexCount = p.positions.length / 3;
    geo.setIndex(new THREE.BufferAttribute(vertexCount < 65536 ? Uint16Array.from(p.indices) : p.indices, 1));
    geo.computeBoundingBox();
    box.union(geo.boundingBox!);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.55, metalness: 0 }));
    mesh.name = p.name;
    scene.add(mesh);
  }
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
  scene.traverse((o) => o instanceof THREE.Mesh && (o.geometry.dispose(), o.material.dispose()));

  const s = box.getSize(new THREE.Vector3());
  return {
    blob: new Blob([glb], { type: "model/gltf-binary" }),
    triangles: parts.reduce((t, p) => t + p.indices.length / 3, 0),
    originalTriangles,
    colors: [...new Set(parts.map((p) => p.color))],
    size: [s.x, s.y, s.z],
  };
}

export const fmt = (n: number) => Math.round(n).toLocaleString("pt-BR");

/* ------------------------------------------------------------------ */
/* Utilidades de malha                                                */
/* ------------------------------------------------------------------ */

/** OpenSCAD / fatiadores usam Z para cima; glTF usa Y: (x, y, z) -> (x, z, -y). */
function zUpToYUp(pos: Float32Array) {
  for (let i = 0; i < pos.length; i += 3) {
    const y = pos[i + 1];
    pos[i + 1] = pos[i + 2];
    pos[i + 2] = -y;
  }
}

/** Remove vértices que não são mais usados depois da simplificação. */
function compact(p: Part): Part {
  const remap = new Int32Array(p.positions.length / 3).fill(-1);
  const out: number[] = [];
  const idx = new Uint32Array(p.indices.length);
  for (let i = 0; i < p.indices.length; i++) {
    const v = p.indices[i];
    if (remap[v] < 0) {
      remap[v] = out.length / 3;
      out.push(p.positions[v * 3], p.positions[v * 3 + 1], p.positions[v * 3 + 2]);
    }
    idx[i] = remap[v];
  }
  return { ...p, positions: Float32Array.from(out), indices: idx };
}

function mergeByColor(parts: Part[]): Part[] {
  const groups = new Map<string, Part[]>();
  for (const p of parts) groups.set(p.color, [...(groups.get(p.color) ?? []), p]);
  const merged = [...groups.entries()].map(([color, ps], i): Part => {
    const vTotal = ps.reduce((s, p) => s + p.positions.length, 0);
    const iTotal = ps.reduce((s, p) => s + p.indices.length, 0);
    const positions = new Float32Array(vTotal);
    const indices = new Uint32Array(iTotal);
    let vo = 0, io = 0;
    for (const p of ps) {
      positions.set(p.positions, vo);
      for (let k = 0; k < p.indices.length; k++) indices[io + k] = p.indices[k] + vo / 3;
      vo += p.positions.length;
      io += p.indices.length;
    }
    return { name: `cor-${i + 1}`, color, positions, indices };
  });
  if (merged.length === 1) merged[0].name = "cor";
  return merged;
}

function geometryToPart(geo: THREE.BufferGeometry, name: string, color: string): Part {
  const clean = new THREE.BufferGeometry();
  clean.setAttribute("position", geo.getAttribute("position"));
  if (geo.index) clean.setIndex(geo.index);
  const welded = clean.index ? clean : mergeVertices(clean, 1e-4);
  const positions = Float32Array.from(welded.getAttribute("position").array as ArrayLike<number>);
  const indices = Uint32Array.from(welded.index!.array as ArrayLike<number>);
  return { name, color, positions, indices };
}

/* ------------------------------------------------------------------ */
/* STL e GLB                                                          */
/* ------------------------------------------------------------------ */

function parseStl(buf: ArrayBuffer): Part[] {
  const geo = new STLLoader().parse(buf);
  return [geometryToPart(geo, "cor", DEFAULT_COLOR)];
}

async function parseGlb(buf: ArrayBuffer): Promise<Part[]> {
  const gltf = await new GLTFLoader().parseAsync(buf, "");
  gltf.scene.updateMatrixWorld(true);
  const parts: Part[] = [];
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const color = mat && "color" in mat && mat.color instanceof THREE.Color ? `#${mat.color.getHexString()}` : DEFAULT_COLOR;
    parts.push(geometryToPart(geo, o.name || `peca-${parts.length + 1}`, color));
  });
  return parts;
}

/* ------------------------------------------------------------------ */
/* 3MF                                                                */
/* ------------------------------------------------------------------ */

interface Component {
  path?: string;
  objectId: string;
  transform: THREE.Matrix4;
}
interface Obj {
  id: string;
  pid?: string;
  pindex?: number;
  vertices?: Float32Array;
  triangles?: Uint32Array;
  components: Component[];
}
interface ModelDoc {
  objects: Map<string, Obj>;
  materials: Map<string, string[]>;
  build: { objectId: string; transform: THREE.Matrix4 }[];
}

const attr = (tag: string, name: string): string | undefined => {
  const i = tag.search(new RegExp(`(^|\\s)(\\w+:)?${name}="`));
  if (i < 0) return undefined;
  const start = tag.indexOf('"', i) + 1;
  return tag.slice(start, tag.indexOf('"', start));
};

/** Matriz 3MF "m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32" (vetor-linha) -> Matrix4. */
function matrix(t?: string): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  if (!t) return m;
  const v = t.trim().split(/\s+/).map(Number);
  if (v.length !== 12) return m;
  return m.set(v[0], v[3], v[6], v[9], v[1], v[4], v[7], v[10], v[2], v[5], v[8], v[11], 0, 0, 0, 1);
}

function parseModelDoc(xml: string): ModelDoc {
  const objects = new Map<string, Obj>();
  const materials = new Map<string, string[]>();

  for (const m of xml.matchAll(/<(?:\w+:)?basematerials\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?basematerials>/g)) {
    const id = attr(m[1], "id");
    if (!id) continue;
    materials.set(id, [...m[2].matchAll(/<(?:\w+:)?base\b([^>]*)\/?>/g)].map((b) => (attr(b[1], "displaycolor") ?? DEFAULT_COLOR).slice(0, 7)));
  }

  const vx = /\bx="([^"]*)"/, vy = /\by="([^"]*)"/, vz = /\bz="([^"]*)"/;
  const t1 = /\bv1="([^"]*)"/, t2 = /\bv2="([^"]*)"/, t3 = /\bv3="([^"]*)"/;
  for (const m of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
    const id = attr(m[1], "id");
    if (!id) continue;
    const body = m[2];
    const obj: Obj = { id, pid: attr(m[1], "pid"), pindex: Number(attr(m[1], "pindex") ?? 0), components: [] };

    const vStart = body.indexOf("<vertices");
    if (vStart >= 0) {
      const vBlock = body.slice(vStart, body.indexOf("</vertices>", vStart));
      const verts: number[] = [];
      for (const v of vBlock.matchAll(/<vertex\b([^>]*)\/>/g)) {
        verts.push(Number(vx.exec(v[1])?.[1]), Number(vy.exec(v[1])?.[1]), Number(vz.exec(v[1])?.[1]));
      }
      const tStart = body.indexOf("<triangles");
      const tBlock = tStart >= 0 ? body.slice(tStart, body.indexOf("</triangles>", tStart)) : "";
      const tris: number[] = [];
      for (const t of tBlock.matchAll(/<triangle\b([^>]*)\/>/g)) {
        tris.push(Number(t1.exec(t[1])?.[1]), Number(t2.exec(t[1])?.[1]), Number(t3.exec(t[1])?.[1]));
      }
      obj.vertices = Float32Array.from(verts);
      obj.triangles = Uint32Array.from(tris);
    }
    for (const c of body.matchAll(/<component\b([^>]*)\/>/g)) {
      obj.components.push({ path: attr(c[1], "path"), objectId: attr(c[1], "objectid") ?? "", transform: matrix(attr(c[1], "transform")) });
    }
    objects.set(id, obj);
  }

  const build = [...xml.matchAll(/<item\b([^>]*)\/>/g)].map((i) => ({
    objectId: attr(i[1], "objectid") ?? "",
    transform: matrix(attr(i[1], "transform")),
  }));
  return { objects, materials, build };
}

/** Bambu Studio: filamento (extrusora) de cada objeto/peça e a cor de cada filamento. */
function bambuColors(files: Record<string, Uint8Array>, dec: TextDecoder) {
  const settings = files["Metadata/model_settings.config"];
  const project = files["Metadata/project_settings.config"];
  const extruders = new Map<string, { own?: number; parts: Map<string, number> }>();
  let filamentColors: string[] = [];
  if (project) {
    try {
      filamentColors = JSON.parse(dec.decode(project)).filament_colour ?? [];
    } catch {
      /* sem cores do projeto */
    }
  }
  if (settings) {
    const xml = dec.decode(settings);
    for (const o of xml.matchAll(/<object\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/object>/g)) {
      const head = o[2].split("<part")[0];
      const own = Number(/key="extruder"\s+value="(\d+)"/.exec(head)?.[1]) || undefined;
      const parts = new Map<string, number>();
      for (const p of o[2].matchAll(/<part\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/part>/g)) {
        const e = Number(/key="extruder"\s+value="(\d+)"/.exec(p[2])?.[1]);
        if (e) parts.set(p[1], e);
      }
      extruders.set(o[1], { own, parts });
    }
  }
  return { extruders, filamentColors };
}

function parse3mf(data: Uint8Array): Part[] {
  const files = unzipSync(data);
  const dec = new TextDecoder();
  const find = (path: string) => {
    const k = path.replace(/^\//, "");
    if (files[k]) return k;
    return Object.keys(files).find((f) => f.toLowerCase() === k.toLowerCase());
  };

  const rels = files["_rels/.rels"] ? dec.decode(files["_rels/.rels"]) : "";
  const rootTarget = /Target="([^"]+\.model)"/i.exec(rels)?.[1] ?? "/3D/3dmodel.model";
  const rootPath = find(rootTarget) ?? Object.keys(files).find((f) => f.endsWith(".model"));
  if (!rootPath) throw new Error("Arquivo 3MF sem modelo.");

  const docs = new Map<string, ModelDoc>();
  const doc = (path: string) => {
    let d = docs.get(path);
    if (!d) {
      d = parseModelDoc(dec.decode(files[path]));
      docs.set(path, d);
    }
    return d;
  };
  const root = doc(rootPath);
  const { extruders, filamentColors } = bambuColors(files, dec);
  const filament = (e?: number) => (e && filamentColors[e - 1] ? filamentColors[e - 1].slice(0, 7) : undefined);

  const parts: Part[] = [];
  const visit = (path: string, objectId: string, m: THREE.Matrix4, rootId: string, partId?: string) => {
    const d = doc(path);
    const obj = d.objects.get(objectId);
    if (!obj) return;
    if (obj.vertices && obj.triangles && obj.triangles.length) {
      const ex = extruders.get(rootId);
      const color =
        filament(partId ? ex?.parts.get(partId) : undefined) ??
        filament(ex?.own) ??
        (obj.pid ? d.materials.get(obj.pid)?.[obj.pindex ?? 0] : undefined) ??
        DEFAULT_COLOR;
      const pos = obj.vertices.slice();
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.length; i += 3) {
        v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(m);
        pos[i] = v.x;
        pos[i + 1] = v.y;
        pos[i + 2] = v.z;
      }
      parts.push({ name: `obj-${objectId}`, color, positions: pos, indices: obj.triangles });
    }
    for (const c of obj.components) {
      const cPath = c.path ? find(c.path) ?? path : path;
      visit(cPath, c.objectId, new THREE.Matrix4().multiplyMatrices(m, c.transform), rootId, c.objectId);
    }
  };

  for (const item of root.build) visit(rootPath, item.objectId, item.transform, item.objectId);
  return parts;
}
