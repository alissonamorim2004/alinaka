/**
 * Arquivos de produto (fotos e modelos 3D).
 * No modo local ficam no IndexedDB do navegador e são referenciados como "local-file:<id>";
 * api.ts troca essas referências por URLs blob: antes de entregar os produtos às páginas.
 */

const DB_NAME = "alinaka-local";
const STORE = "files";
export const LOCAL_FILE_PREFIX = "local-file:";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putLocalFile(blob: Blob): Promise<string> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return LOCAL_FILE_PREFIX + id;
}

const urlCache = new Map<string, string>();

/** Converte "local-file:<id>" em uma URL blob: (cacheada na sessão). Outras URLs passam direto. */
export async function resolveLocalUrl(ref: string | undefined): Promise<string | undefined> {
  if (!ref || !ref.startsWith(LOCAL_FILE_PREFIX)) return ref;
  const cached = urlCache.get(ref);
  if (cached) return cached;
  const db = await openDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(ref.slice(LOCAL_FILE_PREFIX.length));
    req.onsuccess = () => resolve(req.result as Blob | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!blob) return undefined;
  const url = URL.createObjectURL(blob);
  urlCache.set(ref, url);
  return url;
}

/**
 * Reduz a foto para no máximo `max` px no lado maior e salva em JPEG.
 * Foto de celular (4–8 MB) vira ~200–400 KB, sem perda visível na loja.
 */
export async function resizeImage(file: File, max = 1600, quality = 0.86): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível processar a imagem.");
  ctx.fillStyle = "#faf7f4"; // fundo para PNG transparente
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao gerar a imagem."))), "image/jpeg", quality),
  );
}
