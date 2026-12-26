"use client";
import Link from "next/link";
import { docHref, type DocFull } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { labelsOf } from "./DocPage";
import { PageEditor } from "./PageEditor";
import { Page, useLoad } from "./shell";
import { errorBox, muted } from "./ui";

export function EditDoc({ code }: { code: string }) {
  const { data: d, err, busy } = useLoad(`edit:${code}`, () => rpc<DocFull | null>("doc_get", { p_code: code }));
  if (err || !d) return <Page title={busy ? undefined : "Not here"}>{err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>{busy ? "Loading…" : "This page was removed, or it isn't shared with you."}</p>}</Page>;
  if (d.kind !== "page" || !d.can.edit) return <Page title={d.title}><p className={muted}>You can&apos;t edit this page. <Link href={docHref(d.code)}>Read it</Link></p></Page>;
  return <PageEditor key={d.version} doc={d} start={{ id: d.id, base: d.version ?? 0, title: d.title, summary: d.summary ?? "", body: d.body ?? { type: "doc", content: [{ type: "paragraph" }] }, labels: labelsOf(d) }} />;
}
