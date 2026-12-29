"use client";
import { useEffect, useState } from "react";

/** Is a file being dragged, not text or a link? */
export const hasFiles = (d: DataTransfer | null) => !!d?.types.includes("Files");

/** True while files are dragged over the page. A near miss does nothing, instead of the browser opening the file and losing the form. */
export function useFileDrag(): boolean {
  const [drag, setDrag] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => { clearTimeout(timer); setDrag(false); };
    const over = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      setDrag(true);
      clearTimeout(timer);
      timer = setTimeout(end, 700); // dragover keeps repeating, so silence means the drag left or was cancelled
      if (e.defaultPrevented) return; // a drop spot took it
      e.preventDefault();
      e.dataTransfer!.dropEffect = "none";
    };
    const drop = (e: DragEvent) => { if (hasFiles(e.dataTransfer)) e.preventDefault(); end(); };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) end(); };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("dragleave", leave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragleave", leave);
    };
  }, []);
  return drag;
}
