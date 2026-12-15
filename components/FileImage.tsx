"use client";
import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";

type Props = Omit<ComponentPropsWithoutRef<"img">, "src" | "alt"> & { src: string; alt: string };

/** An <img> for stored files that shows a placeholder when the file can't be loaded. */
export default function FileImage({ src, alt, className = "", onError, ...rest }: Props) {
  const ref = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // A server-rendered image can fail before React attaches onError.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete) img.decode().catch(() => setFailed(src));
  }, [src]);

  if (failed === src) {
    return (
      <span
        role="img"
        aria-label={`${alt || "Image"} (file storage is offline)`}
        className={`inline-flex items-center justify-center overflow-hidden border border-dashed border-[color:var(--p-border-strong)] p-2 text-center text-xs text-[color:var(--p-text-muted)] ${className}`}
      >
        File storage is offline
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...rest}
      ref={ref}
      src={src}
      alt={alt}
      className={className}
      onError={(e) => { setFailed(src); onError?.(e); }}
    />
  );
}
