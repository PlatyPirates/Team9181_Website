// Reads photos away from the page, so it stays usable meanwhile. Started by index.ts.
import * as ort from "onnxruntime-web/wasm";
import { readPhoto, toLines, type Models } from "./ocr";

ort.env.wasm.numThreads = 1; // more need page-wide security headers that would break other parts of the portal
ort.env.wasm.wasmPaths = { wasm: new URL("onnxruntime-web/ort-wasm-simd-threaded.wasm", import.meta.url).href };

const open = async (url: URL) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.pathname}: ${res.status}`);
  return ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ["wasm"] });
};

let models: Promise<Models> | null = null;
const load = () => (models ??= Promise.all([
  open(new URL("./models/find-text.ort", import.meta.url)),
  open(new URL("./models/read-text.onnx", import.meta.url)),
]).then(([find, read]) => ({ find, read, tensor: (d: Float32Array, dims: number[]) => new ort.Tensor("float32", d, dims) })));

let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<{ id: number; photo: ImageBitmap }>) => {
  const { id, photo } = e.data;
  queue = queue.then(async () => {
    try {
      self.postMessage({ id, lines: toLines(await readPhoto(await load(), photo)) });
    } catch (err) {
      models = null; // a dropped connection shouldn't stick
      self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    } finally {
      photo.close();
    }
  });
};
