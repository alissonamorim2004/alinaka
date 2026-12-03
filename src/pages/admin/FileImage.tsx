import { useEffect, useState, type ReactNode } from "react";
import { fileUrl } from "../../lib/api";

/** Hook: URL exibível de um arquivo salvo (no modo local, "local-file:" vira blob:). */
export function useFileUrl(src?: string) {
  const [url, setUrl] = useState<string | undefined>(src?.startsWith("local-file:") ? undefined : src);
  useEffect(() => {
    let alive = true;
    fileUrl(src).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [src]);
  return url;
}

export function FileImage({ src, alt, fallback, className = "" }: { src?: string; alt: string; fallback?: ReactNode; className?: string }) {
  const url = useFileUrl(src);
  if (!url) return <>{fallback ?? null}</>;
  return <img src={url} alt={alt} className={`h-full w-full object-cover ${className}`} />;
}
