import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember, type Member } from "@/lib/auth";
import {
  FUNDER_COLS, ITEM_COLS, MONEY_COLS, nextDue, progressOf, seasonFor,
  type ActivityRow, type AssigneeRow, type ContactRow, type DateRow, type DocumentRow, type FunderRow, type FundingPerm,
  type FundingStatus, type ItemRow, type MoneyRow, type ObligationRow, type ResponseRow, type RetroRow, type StatusGroup,
  type SubmissionRow, type TaskRow,
} from "@/lib/funding";

export type SB = Awaited<ReturnType<typeof createClient>>;

export interface FundingSettings { season_start_month: number; season_goal: number | null }

export interface FundingContext {
  me: Member;
  perms: Set<FundingPerm>;
  can: (p: FundingPerm) => boolean;
  settings: FundingSettings;
  statuses: FundingStatus[];
  statusMap: Map<string, FundingStatus>;
  currentSeason: string;
}

export const getFundingContext = cache(async (me: Member): Promise<FundingContext> => {
  const sb = await createClient();
  const [{ data: perms }, { data: settings }, { data: statuses }] = await Promise.all([
    sb.rpc("funding_my_perms"),
    sb.from("funding_settings").select("season_start_month, season_goal").maybeSingle(),
    sb.from("funding_statuses").select("key, label, grp, step, color, sort, is_preset").order("sort"),
  ]);
  const set = new Set<FundingPerm>(((perms as string[] | null) ?? []) as FundingPerm[]);
  const st: FundingSettings = {
    season_start_month: settings?.season_start_month ?? 8,
    season_goal: settings?.season_goal != null ? Number(settings.season_goal) : null,
  };
  const list = (statuses ?? []) as FundingStatus[];
  return {
    me,
    perms: set,
    can: (p) => set.has(p),
    settings: st,
    statuses: list,
    statusMap: new Map(list.map((s) => [s.key, s])),
    currentSeason: seasonFor(new Date(), st.season_start_month),
  };
});

/** Signed-in member + funding context. Without `perm`, sends them to the app's landing (which shows the request form). */
export async function requireFunding(path: string, perm?: FundingPerm) {
  const me = await requireMember(path);
  const ctx = await getFundingContext(me);
  if (perm && !ctx.can(perm)) redirect("/portal/sponsors");
  return ctx;
}

export async function peopleNames(sb: SB, ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const { data } = await sb.from("profiles").select("id, full_name, username").in("id", unique);
  return Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.full_name as string) || (p.username as string)]));
}

export interface MemberOption { id: string; name: string; role: string }
export async function activeMembers(sb: SB): Promise<MemberOption[]> {
  const { data } = await sb.from("profiles").select("id, full_name, username, role").eq("status", "active").order("full_name");
  return (data ?? []).map((p) => ({ id: p.id as string, name: (p.full_name as string) || (p.username as string), role: p.role as string }));
}

/** Signed links for files the viewer may read (the storage policy checks access). */
export async function signPaths(sb: SB, paths: (string | null | undefined)[], seconds = 600): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const { data } = await sb.storage.from("funding").createSignedUrls(unique, seconds);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}

// ---------------------------------------------------------------- list

export interface ListItem {
  id: string;
  title: string;
  kind: ItemRow["kind"];
  season: string;
  status: string;
  statusLabel: string;
  statusColor: string;
  grp: StatusGroup;
  priority: string;
  recurring: boolean;
  cadence: string | null;
  confidential: boolean;
  categories: string[];
  funder: { id: string; name: string; logo: string | null; siteTier: string | null; showOnSite: boolean };
  next: { date: string; type: string; label: string | null; approx: boolean } | null;
  progress: { pct: number; done: number; total: number; manual: boolean };
  assignees: { id: string; name: string; role: string }[];
  owner: string | null;
  asked: number | null;
  awarded: number | null;
  inkindValue: number | null;
  decision: string | null;
  fundsReceived: string | null;
  updatedAt: string;
  createdBy: string | null;
}

export async function loadList(ctx: FundingContext, opts: { season?: string | "all"; includeArchived?: boolean } = {}): Promise<ListItem[]> {
  const sb = await createClient();
  let q = sb.from("funding_items").select(ITEM_COLS).order("updated_at", { ascending: false }).limit(1000);
  if (!opts.includeArchived) q = q.is("archived_at", null);
  if (opts.season && opts.season !== "all") q = q.eq("season", opts.season);
  const { data: itemData } = await q;
  const items = (itemData ?? []) as ItemRow[];
  if (!items.length) return [];
  const ids = items.map((i) => i.id);
  const funderIds = Array.from(new Set(items.map((i) => i.funder_id)));

  const [funders, assignees, tasks, dates, money] = await Promise.all([
    sb.from("funders").select("id, name, logo_path, site_tier, show_on_site").in("id", funderIds),
    sb.from("funding_assignees").select("item_id, user_id, role").in("item_id", ids),
    sb.from("funding_tasks").select("item_id, done_at").in("item_id", ids),
    sb.from("funding_dates").select("item_id, type, label, on_date, approx, done_at").in("item_id", ids),
    ctx.can("view_amounts") ? sb.from("funding_item_money").select(MONEY_COLS).in("item_id", ids) : Promise.resolve({ data: [] }),
  ]);
  const as = (assignees.data ?? []) as AssigneeRow[];
  const names = await peopleNames(sb, as.map((a) => a.user_id));
  const signed = await signPaths(sb, (funders.data ?? []).map((f) => f.logo_path as string | null));
  const funderMap = new Map((funders.data ?? []).map((f) => [f.id as string, f]));
  const moneyMap = new Map(((money.data ?? []) as MoneyRow[]).map((m) => [m.item_id, m]));
  const by = <T extends { item_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.item_id, [...(m.get(r.item_id) ?? []), r]);
    return m;
  };
  const tasksBy = by((tasks.data ?? []) as { item_id: string; done_at: string | null }[]);
  const datesBy = by((dates.data ?? []) as (Pick<DateRow, "item_id" | "type" | "label" | "on_date" | "approx" | "done_at">)[]);
  const asBy = by(as);
  const ROLE_ORDER: Record<string, number> = { owner: 0, writer: 1, submitter: 2, data: 3, reviewer: 4 };

  return items.map((i) => {
    const st = ctx.statusMap.get(i.status);
    const f = funderMap.get(i.funder_id);
    const m = moneyMap.get(i.id);
    const nd = nextDue(datesBy.get(i.id) ?? []);
    return {
      id: i.id,
      title: i.title,
      kind: i.kind,
      season: i.season,
      status: i.status,
      statusLabel: st?.label ?? i.status,
      statusColor: st?.color ?? "#64748b",
      grp: st?.grp ?? "pipeline",
      priority: i.priority,
      recurring: i.recurring,
      cadence: i.cadence,
      confidential: i.confidential,
      categories: i.categories ?? [],
      funder: {
        id: i.funder_id,
        name: (f?.name as string) ?? "Unknown funder",
        logo: f?.logo_path ? signed[f.logo_path as string] ?? null : null,
        siteTier: (f?.site_tier as string) ?? null,
        showOnSite: Boolean(f?.show_on_site),
      },
      next: nd ? { date: nd.on_date, type: nd.type, label: nd.label, approx: nd.approx } : null,
      progress: progressOf(tasksBy.get(i.id) ?? [], i.progress_override),
      assignees: (asBy.get(i.id) ?? [])
        .sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9))
        .map((a) => ({ id: a.user_id, name: names[a.user_id] ?? "Member", role: a.role })),
      owner: i.owner_id,
      asked: m?.amount_requested != null ? Number(m.amount_requested) : null,
      awarded: m?.amount_awarded != null ? Number(m.amount_awarded) : null,
      inkindValue: m?.inkind_value != null ? Number(m.inkind_value) : null,
      decision: i.decision,
      fundsReceived: i.funds_received_on,
      updatedAt: i.updated_at,
      createdBy: i.created_by,
    };
  });
}

export async function seasonsInUse(ctx: FundingContext): Promise<string[]> {
  const sb = await createClient();
  const { data } = await sb.from("funding_items").select("season").limit(2000);
  const set = new Set<string>((data ?? []).map((r) => r.season as string));
  set.add(ctx.currentSeason);
  return Array.from(set).sort().reverse();
}

// ---------------------------------------------------------------- one item

export interface LoadedItem {
  item: ItemRow;
  funder: FunderRow;
  logoUrl: string | null;
  money: MoneyRow | null;
  assignees: AssigneeRow[];
  tasks: TaskRow[];
  dates: DateRow[];
  responses: ResponseRow[];
  submissions: SubmissionRow[];
  documents: DocumentRow[];
  docUrls: Record<string, string>;
  obligations: ObligationRow[];
  retro: RetroRow | null;
  activity: ActivityRow[];
  previous: { id: string; season: string; status: string; tips: string | null; decision: string | null } | null;
  names: Record<string, string>;
  canEdit: boolean;
  isOwner: boolean;
  isAssigned: boolean;
}

export async function loadItem(ctx: FundingContext, id: string): Promise<LoadedItem | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createClient();
  const { data: itemData } = await sb.from("funding_items").select(ITEM_COLS).eq("id", id).maybeSingle();
  if (!itemData) return null;
  const item = itemData as ItemRow;
  const [funder, money, assignees, tasks, dates, responses, submissions, documents, obligations, retro, activity, canEdit, previous] =
    await Promise.all([
      sb.from("funders").select(FUNDER_COLS).eq("id", item.funder_id).maybeSingle(),
      ctx.can("view_amounts") ? sb.from("funding_item_money").select(MONEY_COLS).eq("item_id", id).maybeSingle() : Promise.resolve({ data: null }),
      sb.from("funding_assignees").select("item_id, user_id, role").eq("item_id", id),
      sb.from("funding_tasks").select("*").eq("item_id", id).order("sort").order("label"),
      sb.from("funding_dates").select("*").eq("item_id", id).order("on_date"),
      sb.from("funding_responses").select("*").eq("item_id", id).order("sort").order("updated_at"),
      sb.from("funding_submissions").select("*").eq("item_id", id).order("submitted_at", { ascending: false }),
      sb.from("funding_documents").select("*").eq("item_id", id).is("deleted_at", null).order("uploaded_at", { ascending: false }),
      sb.from("funding_obligations").select("*").eq("item_id", id).order("due_on", { nullsFirst: false }),
      sb.from("funding_retros").select("*").eq("item_id", id).maybeSingle(),
      sb.from("funding_activity").select("*").eq("item_id", id).order("at", { ascending: false }).limit(200),
      sb.rpc("funding_can_edit_item", { item: id }),
      item.previous_id
        ? sb.from("funding_items").select("id, season, status, decision").eq("id", item.previous_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
  let prev: LoadedItem["previous"] = null;
  if (previous.data) {
    const { data: r } = await sb.from("funding_retros").select("tips_next_year").eq("item_id", previous.data.id).maybeSingle();
    prev = {
      id: previous.data.id as string,
      season: previous.data.season as string,
      status: previous.data.status as string,
      decision: (previous.data.decision as string) ?? null,
      tips: (r?.tips_next_year as string) ?? null,
    };
  }
  const as = (assignees.data ?? []) as AssigneeRow[];
  const subs = (submissions.data ?? []) as SubmissionRow[];
  const acts = (activity.data ?? []) as ActivityRow[];
  const docs = (documents.data ?? []) as DocumentRow[];
  const tks = (tasks.data ?? []) as TaskRow[];
  const obs = (obligations.data ?? []) as ObligationRow[];
  const ids: (string | null)[] = [
    ...as.map((a) => a.user_id),
    ...tks.map((t) => t.assignee_id),
    ...subs.flatMap((s) => [s.submitted_by, s.recorded_by, ...s.notes.map((n) => n.by)]),
    ...acts.map((a) => a.actor_id),
    ...acts.map((a) => (a.detail?.user_id as string) ?? null),
    ...docs.map((d) => d.uploaded_by),
    ...obs.map((o) => o.owner_id),
    item.owner_id,
    (funder.data?.owner_id as string) ?? null,
    (retro.data?.written_by as string) ?? null,
  ];
  const [names, docUrls, logo] = await Promise.all([
    peopleNames(sb, ids),
    signPaths(sb, docs.map((d) => d.storage_path)),
    signPaths(sb, [(funder.data?.logo_path as string) ?? null]),
  ]);
  return {
    item,
    funder: funder.data as FunderRow,
    logoUrl: funder.data?.logo_path ? logo[funder.data.logo_path as string] ?? null : null,
    money: (money.data as MoneyRow) ?? null,
    assignees: as,
    tasks: tks,
    dates: (dates.data ?? []) as DateRow[],
    responses: (responses.data ?? []) as ResponseRow[],
    submissions: subs,
    documents: docs,
    docUrls,
    obligations: obs,
    retro: (retro.data as RetroRow) ?? null,
    activity: acts,
    previous: prev,
    names,
    canEdit: Boolean(canEdit.data),
    isOwner: item.owner_id === ctx.me.id || as.some((a) => a.user_id === ctx.me.id && a.role === "owner"),
    isAssigned: as.some((a) => a.user_id === ctx.me.id),
  };
}

export async function loadFunder(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createClient();
  const { data } = await sb.from("funders").select(FUNDER_COLS).eq("id", id).maybeSingle();
  if (!data) return null;
  const [contacts, priv] = await Promise.all([
    sb.from("funder_contacts").select("*").eq("funder_id", id).order("is_primary", { ascending: false }).order("sort"),
    sb.from("funder_private").select("notes").eq("funder_id", id).maybeSingle(),
  ]);
  const logo = await signPaths(sb, [(data.logo_path as string) ?? null]);
  return {
    funder: data as FunderRow,
    contacts: (contacts.data ?? []) as ContactRow[],
    privateNotes: (priv.data?.notes as string) ?? null,
    logoUrl: data.logo_path ? logo[data.logo_path as string] ?? null : null,
  };
}

export async function pendingCounts(ctx: FundingContext): Promise<{ suggestions: number; requests: number; listings: number }> {
  if (!ctx.can("approve")) return { suggestions: 0, requests: 0, listings: 0 };
  const sb = await createClient();
  const [s, r, l] = await Promise.all([
    sb.from("funding_items").select("id", { count: "exact", head: true }).eq("status", "suggested").is("archived_at", null),
    sb.from("funding_access_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    sb.from("gift_sponsors").select("user_id", { count: "exact", head: true }).eq("status", "asked"),
  ]);
  return { suggestions: s.count ?? 0, requests: r.count ?? 0, listings: l.count ?? 0 };
}
