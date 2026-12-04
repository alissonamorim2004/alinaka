import { Camera, ImagePlus, Loader2, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { referencePhotosEnabled, uploadReferencePhoto } from "../lib/api";
import { resizeImage } from "../lib/files";

export const MAX_REFERENCE_PHOTOS = 3;

interface Photo {
  id: string;
  file: File;
  preview: string;
  path?: string;
  failed?: boolean;
}

/**
 * Fotos de referência (caminhão, pet). Cada foto é reduzida no navegador (2000px, JPEG 0.85)
 * e enviada assim que escolhida; o pai recebe só os caminhos já enviados.
 * Sem backend (modo local), mostra só o aviso para mandar pelo WhatsApp.
 */
export default function ReferencePhotos({
  onChange,
  onBusyChange,
  resetKey,
}: {
  onChange: (paths: string[]) => void;
  onBusyChange: (busy: boolean) => void;
  /** Muda quando o produto muda, para limpar as fotos. */
  resetKey: string;
}) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const previews = useRef<string[]>([]);
  previews.current = photos.map((p) => p.preview);

  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => {
    setPhotos((ps) => {
      ps.forEach((p) => URL.revokeObjectURL(p.preview));
      return [];
    });
    setError(null);
  }, [resetKey]);

  const busy = photos.some((p) => !p.path && !p.failed);
  useEffect(() => {
    onChange(photos.filter((p) => p.path).map((p) => p.path!));
    onBusyChange(busy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, busy]);

  if (!referencePhotosEnabled) {
    return (
      <div className="flex gap-3 rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
        <Camera className="shrink-0 text-amber-600" size={20} />
        <p>Depois de finalizar, mande as fotos de referência no WhatsApp com o número do pedido.</p>
      </div>
    );
  }

  async function upload(photo: Photo) {
    try {
      const blob = await resizeImage(photo.file, 2000, 0.85);
      const path = await uploadReferencePhoto(blob);
      setPhotos((ps) => ps.map((p) => (p.id === photo.id ? { ...p, path, failed: false } : p)));
    } catch {
      setPhotos((ps) => ps.map((p) => (p.id === photo.id ? { ...p, failed: true } : p)));
      setError("Uma foto não foi enviada. Toque nela para tentar de novo.");
    }
  }

  function add(list: FileList | null) {
    if (!list) return;
    setError(null);
    const files = Array.from(list).filter((f) => ["image/jpeg", "image/png", "image/webp"].includes(f.type));
    if (files.length < list.length) setError("Envie fotos em JPG, PNG ou WebP.");
    const room = MAX_REFERENCE_PHOTOS - photos.length;
    if (files.length > room) setError(`Até ${MAX_REFERENCE_PHOTOS} fotos por peça.`);
    const added = files.slice(0, room).map((file) => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) }));
    setPhotos((ps) => [...ps, ...added]);
    added.forEach(upload);
  }

  function retry(photo: Photo) {
    setError(null);
    setPhotos((ps) => ps.map((p) => (p.id === photo.id ? { ...p, failed: false } : p)));
    upload(photo);
  }

  function remove(id: string) {
    setPhotos((ps) => {
      const p = ps.find((x) => x.id === id);
      if (p) URL.revokeObjectURL(p.preview);
      return ps.filter((x) => x.id !== id);
    });
  }

  return (
    <div>
      <p className="label">Fotos de referência</p>
      <p className="-mt-1 mb-2 text-xs text-ink/55">Envie fotos de frente, de lado e de cima. Quanto mais nítida, mais parecida fica a peça.</p>
      <div className="flex flex-wrap gap-2">
        {photos.map((p) => (
          <div key={p.id} className="relative h-20 w-20 overflow-hidden rounded-lg bg-cream ring-1 ring-ink/10">
            <img src={p.preview} alt="Foto de referência" className={`h-full w-full object-cover ${p.path ? "" : "opacity-50"}`} />
            {!p.path && !p.failed && (
              <span className="absolute inset-0 flex items-center justify-center" aria-label="Enviando">
                <Loader2 className="animate-spin text-ink/70" size={22} />
              </span>
            )}
            {p.failed && (
              <button type="button" onClick={() => retry(p)} className="absolute inset-0 flex flex-col items-center justify-center bg-brand/70 text-[11px] font-bold text-white">
                <RotateCcw size={18} /> Tentar de novo
              </button>
            )}
            <button
              type="button"
              onClick={() => remove(p.id)}
              className="absolute right-1 top-1 rounded-full bg-black/70 p-0.5 text-white hover:bg-brand"
              aria-label="Remover foto"
            >
              <X size={14} />
            </button>
          </div>
        ))}
        {photos.length < MAX_REFERENCE_PHOTOS && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-ink/20 text-[11px] font-bold text-ink/50 transition hover:border-brand hover:text-brand"
          >
            <ImagePlus size={20} /> Adicionar
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      {error && <p className="mt-2 text-xs font-bold text-brand">{error}</p>}
      {busy && <p className="mt-2 text-xs text-ink/55">Enviando fotos…</p>}
    </div>
  );
}
