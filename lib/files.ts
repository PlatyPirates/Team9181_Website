import "server-only";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { SupabaseClient } from "@supabase/supabase-js";

// Server-side file storage. Uses Supabase Storage until S3_ENABLED=1, then the S3 server on
// the NAS (docs/NAS-STORAGE-MIGRATION.md). Object keys are `{bucket}/{path}`.
//
// Pass the client the page already uses: access is checked as that user either way (Storage
// RLS, or file_allowed() for S3). Only the service-role client skips the checks.

type SB = SupabaseClient;
type Op = "select" | "insert" | "delete";
export type FileError = { message: string } | null;

export const s3Enabled = () => process.env.S3_ENABLED === "1";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`S3_ENABLED is 1 but ${name} is missing.`);
  return v;
}

let cached: S3Client | null = null;
function s3(): S3Client {
  cached ??= new S3Client({
    endpoint: env("S3_ENDPOINT"),
    region: env("S3_REGION"),
    credentials: { accessKeyId: env("S3_ACCESS_KEY"), secretAccessKey: env("S3_SECRET_KEY") },
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return cached;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function allowed(sb: SB, bucket: string, paths: string[], op: Op): Promise<string[]> {
  const { data, error } = await sb.rpc("file_allowed", { p_bucket: bucket, p_names: paths, p_op: op });
  if (error) throw new Error(error.message);
  return (data ?? []) as string[];
}

/** Signed view links by path. Files the user may not read are left out. */
export async function signedUrls(sb: SB, bucket: string, paths: (string | null | undefined)[], seconds = 3600): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter((p): p is string => !!p)));
  if (!unique.length) return {};
  if (!s3Enabled()) {
    const { data } = await sb.storage.from(bucket).createSignedUrls(unique, seconds);
    return Object.fromEntries((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path as string, d.signedUrl as string]));
  }
  const Bucket = env("S3_BUCKET");
  const ok = await allowed(sb, bucket, unique, "select");
  return Object.fromEntries(await Promise.all(ok.map(async (p) =>
    [p, await getSignedUrl(s3(), new GetObjectCommand({ Bucket, Key: `${bucket}/${p}` }), { expiresIn: seconds })] as const)));
}

export async function signedUrl(sb: SB, bucket: string, path: string, seconds = 3600): Promise<string | null> {
  return (await signedUrls(sb, bucket, [path], seconds))[path] ?? null;
}

/** Deletes the files the user may delete; like Supabase, the rest are skipped without an error. */
export async function remove(sb: SB, bucket: string, paths: string[]): Promise<{ error: FileError }> {
  if (!paths.length) return { error: null };
  if (!s3Enabled()) {
    const { error } = await sb.storage.from(bucket).remove(paths);
    return { error };
  }
  try {
    const ok = await allowed(sb, bucket, paths, "delete");
    for (let i = 0; i < ok.length; i += 1000) {
      const res = await s3().send(new DeleteObjectsCommand({
        Bucket: env("S3_BUCKET"),
        Delete: { Objects: ok.slice(i, i + 1000).map((p) => ({ Key: `${bucket}/${p}` })), Quiet: true },
      }));
      if (res.Errors?.length) return { error: { message: res.Errors[0].Message ?? "Couldn't delete the file." } };
    }
    return { error: null };
  } catch (e) {
    return { error: { message: message(e) } };
  }
}

/** File names directly inside a folder (no trailing slash) that the user may read. */
export async function list(sb: SB, bucket: string, folder: string): Promise<string[]> {
  if (!s3Enabled()) {
    const { data, error } = await sb.storage.from(bucket).list(folder, { limit: 1000 });
    if (error) throw new Error(error.message);
    return (data ?? []).map((f) => f.name);
  }
  const Prefix = `${bucket}/${folder}/`;
  const paths: string[] = [];
  let token: string | undefined;
  do {
    const res = await s3().send(new ListObjectsV2Command({ Bucket: env("S3_BUCKET"), Prefix, Delimiter: "/", ContinuationToken: token }));
    for (const o of res.Contents ?? []) if (o.Key && o.Key !== Prefix) paths.push(o.Key.slice(bucket.length + 1));
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  if (!paths.length) return [];
  return (await allowed(sb, bucket, paths, "select")).map((p) => p.slice(folder.length + 1));
}

/** Server-side write. Browser uploads go through lib/files-client.ts instead. */
export async function put(sb: SB, bucket: string, path: string, body: Uint8Array | string, contentType: string): Promise<{ error: FileError }> {
  if (!s3Enabled()) {
    const { error } = await sb.storage.from(bucket).upload(path, body, { contentType });
    return { error };
  }
  try {
    if (!(await allowed(sb, bucket, [path], "insert")).length) return { error: { message: "You can't add files here." } };
    await s3().send(new PutObjectCommand({ Bucket: env("S3_BUCKET"), Key: `${bucket}/${path}`, Body: body, ContentType: contentType }));
    return { error: null };
  } catch (e) {
    return { error: { message: message(e) } };
  }
}
