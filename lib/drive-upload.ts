/** Sends a file from the browser straight to Google Drive, to the address startUpload() gave. Returns the new file's id. */
export function putFile(url: string, file: File, onPct?: (n: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct?.(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) {
        try { resolve((JSON.parse(x.responseText) as { id: string }).id); } catch { reject(new Error("Google didn't say where the file went.")); }
      } else reject(new Error(`Upload failed (${x.status}).`));
    };
    x.onerror = () => reject(new Error("The connection dropped. Try again."));
    x.send(file);
  });
}
