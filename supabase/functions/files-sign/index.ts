// Signs short-lived NAS links for the browser. See docs/NAS-STORAGE-MIGRATION.md.
//   { op: "select", bucket, paths }                    -> { urls: { [path]: url } }  (1 hour)
//   { op: "insert", bucket, path, contentType, size }  -> { url }                    (5 minutes)
// Secrets: S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "npm:@aws-sdk/client-s3@3";
import { getSignedUrl } from "npm:@aws-sdk/s3-request-presigner@3";
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (name: string): string => {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`${name} is not set`);
  return v;
};

const s3 = new S3Client({
  endpoint: env("S3_ENDPOINT"),
  region: env("S3_REGION"),
  credentials: { accessKeyId: env("S3_ACCESS_KEY"), secretAccessKey: env("S3_SECRET_KEY") },
  forcePathStyle: true,
  // Otherwise the SDK signs the checksum of an empty body into upload links and every PUT fails.
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});
const Bucket = env("S3_BUCKET");

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: cors });

const goodPath = (p: unknown): p is string =>
  typeof p === "string" && p.length <= 900 && p.split("/").every((s) => s !== "" && s !== "." && s !== "..");

async function exists(Key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket, Key }));
    return true;
  } catch (e) {
    if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return false;
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  const auth = req.headers.get("Authorization");
  if (!auth) return reply(401, { error: "Sign in first." });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: "Bad request." });
  }
  const { op, bucket, contentType, size } = body ?? {};
  const paths = op === "insert" ? [body.path] : body?.paths;
  if ((op !== "select" && op !== "insert") || typeof bucket !== "string" ||
      !Array.isArray(paths) || !paths.length || paths.length > 500 || !paths.every(goodPath)) {
    return reply(400, { error: "Bad request." });
  }

  try {
    // Runs as the caller: the database verifies the token and applies that member's permissions.
    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await sb.rpc("file_allowed", { p_bucket: bucket, p_names: paths, p_op: op });
    if (error) {
      console.error("file_allowed", error.message);
      return reply(403, { error: "You don't have access to these files." });
    }
    const allowed = data as string[];

    if (op === "select") {
      const urls = await Promise.all(allowed.map(async (p) =>
        [p, await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: `${bucket}/${p}` }), { expiresIn: 3600 })]));
      return reply(200, { urls: Object.fromEntries(urls) });
    }

    if (!allowed.length) return reply(403, { error: "You can't add files here." });
    if (typeof contentType !== "string" || !contentType || typeof size !== "number" || !Number.isInteger(size) || size < 0) {
      return reply(400, { error: "Bad request." });
    }
    const { data: rule } = await sb.from("file_rules").select("max_bytes, mime_types").eq("bucket", bucket).maybeSingle();
    if (!rule) return reply(400, { error: "Unknown bucket." });
    if (size > rule.max_bytes) return reply(413, { error: `That file is too big. The limit is ${Math.round(rule.max_bytes / 1048576)} MB.` });
    if (rule.mime_types.length && !rule.mime_types.includes(contentType.split(";")[0].trim().toLowerCase())) {
      return reply(415, { error: "That file type isn't allowed here." });
    }

    const Key = `${bucket}/${allowed[0]}`;
    // A PUT replaces whatever is there, and adding a file doesn't imply the right to replace one.
    if (await exists(Key)) return reply(409, { error: "A file with that name already exists." });
    const url = await getSignedUrl(
      s3,
      new PutObjectCommand({ Bucket, Key, ContentType: contentType, ContentLength: size }),
      { expiresIn: 300, signableHeaders: new Set(["host", "content-type", "content-length"]) },
    );
    return reply(200, { url });
  } catch (e) {
    console.error(e);
    return reply(503, { error: "File storage is offline right now, try again later." });
  }
});
