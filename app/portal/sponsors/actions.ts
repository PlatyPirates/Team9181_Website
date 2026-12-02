"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getFundingContext } from "@/lib/funding-server";
import {
  ASSIGNEE_ROLES, CADENCES, CATEGORIES, DATE_TYPES, DECISIONS, DECISION_STATUS, DOC_TAGS, KINDS, METHODS, OBLIGATION_TYPES,
  PRIORITIES, ROUNDS, TOPICS, nextSeason, type FundingPerm,
} from "@/lib/funding";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number };

// ---------------------------------------------------------------- helpers

async function base() {
  const me = await requireMember("/portal/sponsors");
  const ctx = await getFundingContext(me);
  const sb = await createClient();
  return { me, ctx, sb };
}

async function need(perm: FundingPerm) {
  const b = await base();
  if (!b.ctx.can(perm)) throw new Error("You don't have permission to do that.");
  return b;
}

async function editor(itemId: string) {
  const b = await base();
  const { data } = await b.sb.rpc("funding_can_edit_item", { item: itemId });
  if (!data) throw new Error("You can't edit this record.");
  return b;
}

const UUID = /^[0-9a-f-]{36}$/i;
const str = (fd: FormData, k: string, max = 4000) => String(fd.get(k) ?? "").trim().slice(0, max);
const opt = (fd: FormData, k: string, max = 4000) => str(fd, k, max) || null;
const oneOf = <T extends string>(v: string, list: readonly { key: T }[], fallback: T | null = null): T | null =>
  list.some((x) => x.key === v) ? (v as T) : fallback;
const dateOrNull = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const monthOrNull = (v: string) => { const n = parseInt(v, 10); return n >= 1 && n <= 12 ? n : null; };
function moneyOrNull(v: string): number | null {
  const n = parseFloat(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}
const urlOrNull = (v: string) => (!v ? null : /^https?:\/\//i.test(v) ? v : `https://${v}`);

function fail(e: unknown, fallback = "Couldn't save."): ActionState {
  const msg = e instanceof Error ? e.message : fallback;
  return { error: msg.replace(/^.*?ERROR:\s*/, "") };
}

function refresh(itemId?: string) {
  revalidatePath("/portal/sponsors", "layout");
  revalidatePath("/portal/finances", "layout");
  if (itemId) revalidatePath(`/portal/sponsors/items/${itemId}`);
}

async function log(sb: Awaited<ReturnType<typeof createClient>>, itemId: string, body: string) {
  // Comments are the only kind people insert directly; used here for notes like "applied template".
  await sb.from("funding_activity").insert({ item_id: itemId, actor_id: (await sb.auth.getUser()).data.user?.id, kind: "comment", body });
}

// ---------------------------------------------------------------- access requests

export async function requestAccess(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await base();
    const level = str(fd, "level");
    if (!["read", "contributor", "item"].includes(level)) return { error: "Pick what you need." };
    const { data: open } = await sb.from("funding_access_requests").select("id").eq("user_id", me.id).eq("status", "pending");
    if (open?.length) return { error: "You already have a request waiting. A Lead will get to it." };
    const { error } = await sb.from("funding_access_requests").insert({ user_id: me.id, level, reason: opt(fd, "reason", 1000) });
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- create, roll over, archive

export async function createItem(_: ActionState, fd: FormData): Promise<ActionState> {
  let newId = "";
  try {
    const { me, ctx, sb } = await base();
    const canCreate = ctx.can("create");
    if (!canCreate && !ctx.can("suggest")) return { error: "You don't have permission to add opportunities." };
    const title = str(fd, "title", 200);
    const kind = oneOf(str(fd, "kind"), KINDS);
    if (!title) return { error: "Give it a title." };
    if (!kind) return { error: "Pick a kind." };

    let funderId = str(fd, "funder_id");
    const newFunder = str(fd, "new_funder", 200);
    if (funderId === "new" || (!funderId && newFunder)) {
      if (!newFunder) return { error: "Type the new funder's name." };
      const { data: existing } = await sb.from("funders").select("id").ilike("name", newFunder).maybeSingle();
      if (existing) funderId = existing.id as string;
      else {
        const id = crypto.randomUUID();
        const { error } = await sb.from("funders").insert({ id, name: newFunder, kind: str(fd, "funder_kind") || "company", created_by: me.id });
        if (error) return { error: error.message };
        funderId = id;
      }
    }
    if (!UUID.test(funderId)) return { error: "Pick a funder." };

    const season = /^\d{4}-\d{2}$/.test(str(fd, "season")) ? str(fd, "season") : ctx.currentSeason;
    const status = canCreate ? (ctx.statusMap.has(str(fd, "status")) && str(fd, "status") !== "suggested" ? str(fd, "status") : "prospect") : "suggested";
    const grp = ctx.statusMap.get(status)?.grp;
    // Backfilled records can start already decided (awarded, declined…).
    const decided = grp === "won" || grp === "closed";
    if (decided && !ctx.can("record_decision")) return { error: "Starting a record as awarded or closed needs the Record decision permission." };
    const decision = grp === "won" ? "awarded" : (Object.keys(DECISION_STATUS).find((d) => DECISION_STATUS[d] === status) ?? null);
    const past = season < ctx.currentSeason;
    newId = crypto.randomUUID();
    const { error } = await sb.from("funding_items").insert({
      id: newId,
      funder_id: funderId,
      kind,
      title,
      season,
      status,
      priority: oneOf(str(fd, "priority"), PRIORITIES, "medium"),
      apply_url: urlOrNull(str(fd, "apply_url", 500)),
      recurring: fd.get("recurring") === "on",
      ...(decided && decision ? { decision } : {}),
      created_by: me.id,
    });
    if (error) return { error: error.message };

    // Checklist from the kind's template. A past season's checklist is ticked off already.
    const { data: tpl } = await sb.from("funding_task_templates").select("label, sort").eq("kind", kind).order("sort");
    const doneAt = past && decided ? new Date().toISOString() : null;
    if (tpl?.length) await sb.from("funding_tasks").insert(tpl.map((t) => ({ item_id: newId, label: t.label, sort: t.sort, ...(doneAt ? { done_at: doneAt, done_by: me.id } : {}) })));
    const due = dateOrNull(str(fd, "due_on"));
    if (due) await sb.from("funding_dates").insert({ item_id: newId, type: "app_due", on_date: due, ...(past ? { done_at: new Date().toISOString(), done_by: me.id } : {}) });
    if (ctx.can("view_amounts")) {
      const asked = moneyOrNull(str(fd, "amount_requested"));
      const awarded = grp === "won" && ctx.can("record_decision") ? moneyOrNull(str(fd, "amount_awarded")) : null;
      if (asked != null || awarded != null) {
        await sb.from("funding_item_money").update({
          ...(asked != null ? { amount_requested: asked } : {}),
          ...(awarded != null ? { amount_awarded: awarded } : {}),
        }).eq("item_id", newId);
      }
    }
    refresh();
  } catch (e) {
    return fail(e);
  }
  redirect(`/portal/sponsors/items/${newId}`);
}

export async function rollOver(itemId: string): Promise<ActionState> {
  let newId = "";
  try {
    const { me, ctx, sb } = await base();
    if (!ctx.can("create")) return { error: "Rolling over needs the Create permission." };
    const { data: it } = await sb.from("funding_items").select("*").eq("id", itemId).maybeSingle();
    if (!it) return { error: "Record not found." };
    const season = nextSeason(it.season as string);
    const { data: dupe } = await sb.from("funding_items").select("id").eq("previous_id", itemId).maybeSingle();
    if (dupe) redirect(`/portal/sponsors/items/${dupe.id}`);
    newId = crypto.randomUUID();
    const { error } = await sb.from("funding_items").insert({
      id: newId, funder_id: it.funder_id, previous_id: itemId, kind: it.kind, title: it.title, season, status: "prospect",
      priority: it.priority, apply_url: it.apply_url, account_hint: it.account_hint, eligibility: it.eligibility,
      recurring: it.recurring, cadence: it.cadence, usual_open_month: it.usual_open_month, usual_due_month: it.usual_due_month,
      categories: it.categories, confidential: it.confidential, created_by: me.id,
    });
    if (error) return { error: error.message };
    const [{ data: tasks }, { data: resp }] = await Promise.all([
      sb.from("funding_tasks").select("label, sort").eq("item_id", itemId).order("sort"),
      sb.from("funding_responses").select("id, prompt, answer, limit_value, limit_unit, sort, topics").eq("item_id", itemId).order("sort"),
    ]);
    if (tasks?.length) await sb.from("funding_tasks").insert(tasks.map((t) => ({ item_id: newId, label: t.label, sort: t.sort })));
    if (resp?.length)
      await sb.from("funding_responses").insert(resp.map((r) => ({
        item_id: newId, prompt: r.prompt, answer: r.answer, limit_value: r.limit_value, limit_unit: r.limit_unit,
        sort: r.sort, topics: r.topics, stage: "draft", source_id: r.id, updated_by: me.id,
      })));
    if (ctx.can("view_amounts")) {
      const { data: m } = await sb.from("funding_item_money").select("amount_min, amount_max, amount_requested").eq("item_id", itemId).maybeSingle();
      if (m) await sb.from("funding_item_money").update(m).eq("item_id", newId);
    }
    refresh(itemId);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect
    return fail(e);
  }
  redirect(`/portal/sponsors/items/${newId}`);
}

export async function setArchived(itemId: string, archived: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("delete");
    const { error } = await sb.from("funding_items").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", itemId);
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- about + status

export async function saveAbout(itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { ctx, sb } = await editor(itemId);
    const title = str(fd, "title", 200);
    if (!title) return { error: "Give it a title." };
    const cats = fd.getAll("categories").map(String).filter((c) => CATEGORIES.includes(c));
    const patch: Record<string, unknown> = {
      title,
      kind: oneOf(str(fd, "kind"), KINDS, "grant"),
      season: /^\d{4}-\d{2}$/.test(str(fd, "season")) ? str(fd, "season") : undefined,
      priority: oneOf(str(fd, "priority"), PRIORITIES, "medium"),
      apply_url: urlOrNull(str(fd, "apply_url", 500)),
      account_hint: opt(fd, "account_hint", 300),
      eligibility: opt(fd, "eligibility"),
      recurring: fd.get("recurring") === "on",
      cadence: fd.get("recurring") === "on" ? oneOf(str(fd, "cadence"), CADENCES, "yearly") : null,
      usual_open_month: monthOrNull(str(fd, "usual_open_month")),
      usual_due_month: monthOrNull(str(fd, "usual_due_month")),
      categories: cats,
    };
    if (UUID.test(str(fd, "funder_id"))) patch.funder_id = str(fd, "funder_id");
    if (ctx.can("edit_any")) patch.confidential = fd.get("confidential") === "on";
    if (patch.season === undefined) delete patch.season;
    const { error } = await sb.from("funding_items").update(patch).eq("id", itemId);
    if (error) return { error: error.message };
    if (ctx.can("view_amounts") && fd.has("amount_requested")) {
      const { error: mErr } = await sb.from("funding_item_money").update({
        amount_min: moneyOrNull(str(fd, "amount_min")),
        amount_max: moneyOrNull(str(fd, "amount_max")),
        amount_requested: moneyOrNull(str(fd, "amount_requested")),
      }).eq("item_id", itemId);
      if (mErr) return { error: mErr.message };
    }
    refresh(itemId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function setStatus(itemId: string, status: string): Promise<ActionState> {
  try {
    const { ctx, sb } = await editor(itemId);
    if (!ctx.statusMap.has(status)) return { error: "Unknown status." };
    const { error } = await sb.from("funding_items").update({ status }).eq("id", itemId);
    if (error) return fail(new Error(error.message));
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function approveSuggestion(itemId: string): Promise<ActionState> {
  try {
    const { sb } = await need("approve");
    const { error } = await sb.from("funding_items").update({ status: "prospect" }).eq("id", itemId).eq("status", "suggested");
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function declineSuggestion(itemId: string): Promise<ActionState> {
  try {
    const { sb } = await need("approve");
    const { error } = await sb.from("funding_items").update({ status: "not_pursued" }).eq("id", itemId).eq("status", "suggested");
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- decision

export async function recordDecision(itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { ctx, sb } = await editor(itemId);
    if (!ctx.can("record_decision")) return { error: "Recording a decision needs the Record decision permission." };
    const decision = oneOf(str(fd, "decision"), DECISIONS);
    const { data: cur } = await sb.from("funding_items").select("status").eq("id", itemId).maybeSingle();
    const curGrp = ctx.statusMap.get(cur?.status as string)?.grp;
    const patch: Record<string, unknown> = {
      decision,
      decision_date: dateOrNull(str(fd, "decision_date")),
      funds_received_on: dateOrNull(str(fd, "funds_received_on")),
      period_start: dateOrNull(str(fd, "period_start")),
      period_end: dateOrNull(str(fd, "period_end")),
      spending_rules: opt(fd, "spending_rules"),
      reviewer_feedback: opt(fd, "reviewer_feedback"),
    };
    // Move the status along with the decision, unless it's already further on (e.g. Reporting due).
    if (decision) {
      const target = DECISION_STATUS[decision]!;
      const targetGrp = ctx.statusMap.get(target)?.grp;
      if (!(curGrp === "won" && targetGrp === "won") && cur?.status !== "completed") patch.status = target;
    }
    const { error } = await sb.from("funding_items").update(patch).eq("id", itemId);
    if (error) return fail(new Error(error.message));
    if (ctx.can("view_amounts")) {
      const { error: mErr } = await sb.from("funding_item_money").update({
        amount_awarded: moneyOrNull(str(fd, "amount_awarded")),
        inkind_value: moneyOrNull(str(fd, "inkind_value")),
        inkind_desc: opt(fd, "inkind_desc", 500),
        paid_to: opt(fd, "paid_to", 200),
      }).eq("item_id", itemId);
      if (mErr) return fail(new Error(mErr.message));
    }
    refresh(itemId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- team + checklist

export async function addAssignee(itemId: string, fd: FormData): Promise<void> {
  const { me, sb } = await base();
  const userId = str(fd, "user_id");
  const role = oneOf(str(fd, "role"), ASSIGNEE_ROLES, "writer");
  if (!UUID.test(userId)) return;
  await sb.from("funding_assignees").upsert({ item_id: itemId, user_id: userId, role, added_by: me.id }, { onConflict: "item_id,user_id" });
  if (role === "owner") await sb.from("funding_items").update({ owner_id: userId }).eq("id", itemId);
  refresh(itemId);
}

export async function removeAssignee(itemId: string, userId: string): Promise<ActionState> {
  try {
    const { sb } = await base();
    const { error } = await sb.from("funding_assignees").delete().eq("item_id", itemId).eq("user_id", userId);
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function addTask(itemId: string, fd: FormData): Promise<void> {
  const { sb } = await editor(itemId);
  const label = str(fd, "label", 300);
  if (!label) return;
  const { data: last } = await sb.from("funding_tasks").select("sort").eq("item_id", itemId).order("sort", { ascending: false }).limit(1);
  const assignee = str(fd, "assignee_id");
  await sb.from("funding_tasks").insert({
    item_id: itemId, label, sort: ((last?.[0]?.sort as number) ?? 0) + 10,
    assignee_id: UUID.test(assignee) ? assignee : null, due_on: dateOrNull(str(fd, "due_on")),
  });
  refresh(itemId);
}

export async function updateTask(itemId: string, taskId: string, fd: FormData): Promise<void> {
  const { sb } = await editor(itemId);
  const label = str(fd, "label", 300);
  const assignee = str(fd, "assignee_id");
  await sb.from("funding_tasks").update({
    ...(label ? { label } : {}),
    assignee_id: UUID.test(assignee) ? assignee : null,
    due_on: dateOrNull(str(fd, "due_on")),
  }).eq("id", taskId).eq("item_id", itemId);
  refresh(itemId);
}

export async function toggleTask(itemId: string, taskId: string, done: boolean): Promise<ActionState> {
  try {
    const { me, sb } = await base();
    const { error } = await sb.from("funding_tasks")
      .update(done ? { done_at: new Date().toISOString(), done_by: me.id } : { done_at: null, done_by: null })
      .eq("id", taskId).eq("item_id", itemId);
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTask(itemId: string, taskId: string): Promise<void> {
  const { sb } = await editor(itemId);
  await sb.from("funding_tasks").delete().eq("id", taskId).eq("item_id", itemId);
  refresh(itemId);
}

export async function setProgressOverride(itemId: string, fd: FormData): Promise<void> {
  const { sb } = await editor(itemId);
  const manual = fd.get("manual") === "on";
  const n = parseInt(str(fd, "pct"), 10);
  await sb.from("funding_items").update({ progress_override: manual && n >= 0 && n <= 100 ? n : null }).eq("id", itemId);
  refresh(itemId);
}

// ---------------------------------------------------------------- dates

export async function addDate(itemId: string, fd: FormData): Promise<void> {
  const { sb } = await editor(itemId);
  const on = dateOrNull(str(fd, "on_date"));
  const type = oneOf(str(fd, "type"), DATE_TYPES, "custom");
  if (!on) return;
  const t = str(fd, "at_time");
  await sb.from("funding_dates").insert({
    item_id: itemId, type, label: opt(fd, "label", 200), on_date: on,
    at_time: /^\d{2}:\d{2}$/.test(t) ? t : null, approx: fd.get("approx") === "on",
  });
  refresh(itemId);
}

export async function toggleDate(itemId: string, dateId: string, done: boolean): Promise<void> {
  const { me, sb } = await editor(itemId);
  await sb.from("funding_dates").update(done ? { done_at: new Date().toISOString(), done_by: me.id } : { done_at: null, done_by: null })
    .eq("id", dateId).eq("item_id", itemId);
  refresh(itemId);
}

export async function deleteDate(itemId: string, dateId: string): Promise<void> {
  const { sb } = await editor(itemId);
  await sb.from("funding_dates").delete().eq("id", dateId).eq("item_id", itemId);
  refresh(itemId);
}

// ---------------------------------------------------------------- questions and answers

export async function saveResponse(itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await editor(itemId);
    const id = str(fd, "id");
    const prompt = str(fd, "prompt", 2000);
    if (!prompt) return { error: "Copy the question from the form." };
    const lim = parseInt(str(fd, "limit_value").replace(/,/g, ""), 10);
    const unit = ["chars", "words", "none"].includes(str(fd, "limit_unit")) ? str(fd, "limit_unit") : "none";
    const row = {
      prompt,
      answer: String(fd.get("answer") ?? "").slice(0, 50000),
      limit_value: unit !== "none" && lim > 0 ? lim : null,
      limit_unit: unit,
      stage: ["draft", "review", "final"].includes(str(fd, "stage")) ? str(fd, "stage") : "draft",
      in_bank: fd.get("in_bank") === "on",
      topics: fd.getAll("topics").map(String).filter((t) => TOPICS.includes(t)),
      updated_by: me.id,
      updated_at: new Date().toISOString(),
    };
    if (UUID.test(id)) {
      const { error } = await sb.from("funding_responses").update(row).eq("id", id).eq("item_id", itemId);
      if (error) return { error: error.message };
    } else {
      const { data: last } = await sb.from("funding_responses").select("sort").eq("item_id", itemId).order("sort", { ascending: false }).limit(1);
      const src = str(fd, "source_id");
      const { error } = await sb.from("funding_responses").insert({
        ...row, item_id: itemId, sort: ((last?.[0]?.sort as number) ?? 0) + 10, source_id: UUID.test(src) ? src : null,
      });
      if (error) return { error: error.message };
    }
    refresh(itemId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteResponse(itemId: string, id: string): Promise<void> {
  const { sb } = await editor(itemId);
  await sb.from("funding_responses").delete().eq("id", id).eq("item_id", itemId);
  refresh(itemId);
}

export async function moveResponse(itemId: string, id: string, dir: -1 | 1): Promise<void> {
  const { sb } = await editor(itemId);
  const { data } = await sb.from("funding_responses").select("id, sort").eq("item_id", itemId).order("sort").order("updated_at");
  const list = (data ?? []) as { id: string; sort: number }[];
  const i = list.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  await Promise.all(list.map((r, k) => sb.from("funding_responses").update({ sort: (k + 1) * 10 }).eq("id", r.id)));
  refresh(itemId);
}

/** Paste a block of "Q: … A: …" text; each pair becomes a question row. */
export async function pasteResponses(itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await editor(itemId);
    const text = String(fd.get("text") ?? "").replace(/\r\n/g, "\n").slice(0, 100000);
    const parts = text.split(/^\s*(?:Q\d*[.:)]|Question\s*\d*[.:)])\s*/im).map((s) => s.trim()).filter(Boolean);
    const pairs = parts.map((p) => {
      const [q, ...rest] = p.split(/^\s*(?:A\d*[.:)]|Answer\s*\d*[.:)])\s*/im);
      return { prompt: (q ?? "").trim().slice(0, 2000), answer: rest.join("\n").trim() };
    }).filter((p) => p.prompt);
    if (!pairs.length) return { error: "Couldn't find any questions. Start each question with \"Q:\" and each answer with \"A:\"." };
    const { data: last } = await sb.from("funding_responses").select("sort").eq("item_id", itemId).order("sort", { ascending: false }).limit(1);
    const start = ((last?.[0]?.sort as number) ?? 0) + 10;
    // Backfilling answers that were already sent: mark them final and put them in the Answer Library.
    const final = fd.get("final") === "on";
    const { error } = await sb.from("funding_responses").insert(
      pairs.map((p, k) => ({
        item_id: itemId, prompt: p.prompt, answer: p.answer, sort: start + k * 10, updated_by: me.id,
        ...(final ? { stage: "final", in_bank: true } : {}),
      })),
    );
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function reuseAnswer(itemId: string, sourceId: string): Promise<ActionState> {
  try {
    const { me, sb } = await editor(itemId);
    const { data: src } = await sb.from("funding_responses").select("prompt, answer, limit_value, limit_unit, topics").eq("id", sourceId).maybeSingle();
    if (!src) return { error: "That answer isn't available." };
    const { data: last } = await sb.from("funding_responses").select("sort").eq("item_id", itemId).order("sort", { ascending: false }).limit(1);
    const { error } = await sb.from("funding_responses").insert({
      ...src, item_id: itemId, sort: ((last?.[0]?.sort as number) ?? 0) + 10, source_id: sourceId, stage: "draft", in_bank: false, updated_by: me.id,
    });
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- files

export async function registerDocument(itemId: string, doc: {
  path: string; title: string; mime: string; size: number; tag: string; replacesId?: string | null;
}): Promise<ActionState> {
  try {
    const { me, sb } = await editor(itemId);
    if (!doc.path.startsWith(`items/${itemId}/`) || doc.path.includes("..")) return { error: "Upload failed. Try again." };
    let version = 1;
    if (doc.replacesId && UUID.test(doc.replacesId)) {
      const { data: prev } = await sb.from("funding_documents").select("version").eq("id", doc.replacesId).maybeSingle();
      version = ((prev?.version as number) ?? 0) + 1;
    }
    const { error } = await sb.from("funding_documents").insert({
      item_id: itemId, tag: oneOf(doc.tag, DOC_TAGS, "draft"), title: doc.title.slice(0, 200) || "File",
      storage_path: doc.path, mime: doc.mime.slice(0, 120), size_bytes: Math.max(0, Math.round(doc.size)),
      version, replaces_id: doc.replacesId && UUID.test(doc.replacesId) ? doc.replacesId : null, uploaded_by: me.id,
    });
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function addLink(itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await editor(itemId);
    const url = urlOrNull(str(fd, "url", 1000));
    if (!url) return { error: "Paste the link." };
    const { error } = await sb.from("funding_documents").insert({
      item_id: itemId, tag: oneOf(str(fd, "tag"), DOC_TAGS, "supporting"), title: str(fd, "title", 200) || url,
      link_url: url, uploaded_by: me.id,
    });
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function retagDocument(itemId: string, docId: string, tag: string): Promise<void> {
  const { sb } = await editor(itemId);
  await sb.from("funding_documents").update({ tag: oneOf(tag, DOC_TAGS, "other") }).eq("id", docId).eq("item_id", itemId);
  refresh(itemId);
}

export async function removeDocument(itemId: string, docId: string): Promise<ActionState> {
  try {
    const { sb } = await need("delete");
    const { error } = await sb.from("funding_documents").update({ deleted_at: new Date().toISOString() }).eq("id", docId).eq("item_id", itemId);
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- submissions

export async function recordSubmission(itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, ctx, sb } = await editor(itemId);
    const when = str(fd, "submitted_at");
    const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when) ? new Date(`${when}:00${centralOffset(when)}`).toISOString() : null;
    if (!at) return { error: "When was it submitted?" };
    const by = str(fd, "submitted_by");
    let answers: unknown[] = [];
    if (fd.get("snapshot") === "on") {
      const { data } = await sb.from("funding_responses").select("prompt, answer, limit_value, limit_unit").eq("item_id", itemId).order("sort");
      answers = data ?? [];
    }
    const id = crypto.randomUUID();
    const { error } = await sb.from("funding_submissions").insert({
      id, item_id: itemId, round: oneOf(str(fd, "round"), ROUNDS, "full"), submitted_at: at,
      submitted_by: UUID.test(by) ? by : me.id, method: oneOf(str(fd, "method"), METHODS, "online"),
      reference: opt(fd, "reference", 200), answers, recorded_by: me.id,
      notes: str(fd, "notes") ? [{ by: me.id, at: new Date().toISOString(), text: str(fd, "notes", 2000) }] : [],
    });
    if (error) return { error: error.message };
    // Ticked files: copy as "Submitted" rows linked to this submission.
    const docIds = fd.getAll("doc").map(String).filter((d) => UUID.test(d));
    if (docIds.length) {
      const { data: docs } = await sb.from("funding_documents").select("title, storage_path, link_url, mime, size_bytes, version").in("id", docIds).eq("item_id", itemId);
      if (docs?.length)
        await sb.from("funding_documents").insert(docs.map((d) => ({ ...d, item_id: itemId, submission_id: id, tag: "submitted", uploaded_by: me.id })));
    }
    // Move to Submitted when it's still before that step.
    const { data: cur } = await sb.from("funding_items").select("status").eq("id", itemId).maybeSingle();
    const st = ctx.statusMap.get(cur?.status as string);
    if (st && st.step < 5 && st.key !== "suggested") await sb.from("funding_items").update({ status: "submitted" }).eq("id", itemId);
    refresh(itemId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

/** "-06:00" or "-05:00" for a wall time in Central. */
function centralOffset(local: string): string {
  const guess = new Date(`${local}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", timeZoneName: "shortOffset" }).formatToParts(guess);
  const tz = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT-6";
  const m = tz.match(/GMT([+-])(\d+)/);
  return m ? `${m[1]}${m[2]!.padStart(2, "0")}:00` : "-06:00";
}

export async function addSubmissionNote(itemId: string, subId: string, fd: FormData): Promise<void> {
  const { sb } = await editor(itemId);
  const text = str(fd, "text", 2000);
  if (!text) return;
  await sb.rpc("funding_add_submission_note", { sub: subId, body: text });
  refresh(itemId);
}

// ---------------------------------------------------------------- obligations

export async function addObligation(itemId: string, fd: FormData): Promise<void> {
  const { sb } = await editor(itemId);
  const type = oneOf(str(fd, "type"), OBLIGATION_TYPES, "custom");
  const owner = str(fd, "owner_id");
  await sb.from("funding_obligations").insert({
    item_id: itemId, type, label: opt(fd, "label", 200), due_on: dateOrNull(str(fd, "due_on")), owner_id: UUID.test(owner) ? owner : null,
  });
  refresh(itemId);
}

export async function toggleObligation(itemId: string, id: string, done: boolean, proofUrl?: string): Promise<ActionState> {
  try {
    const { me, sb } = await base();
    const { error } = await sb.from("funding_obligations")
      .update(done ? { done_on: new Date().toISOString().slice(0, 10), done_by: me.id, ...(proofUrl ? { proof_url: urlOrNull(proofUrl) } : {}) } : { done_on: null, done_by: null })
      .eq("id", id).eq("item_id", itemId);
    if (error) return { error: error.message };
    refresh(itemId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteObligation(itemId: string, id: string): Promise<void> {
  const { sb } = await editor(itemId);
  await sb.from("funding_obligations").delete().eq("id", id).eq("item_id", itemId);
  refresh(itemId);
}

// ---------------------------------------------------------------- retro

export async function saveRetro(itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await editor(itemId);
    const hours = parseInt(str(fd, "hours_spent"), 10);
    const worth = parseInt(str(fd, "worth_it"), 10);
    const rel = ["warm", "neutral", "cold"].includes(str(fd, "relationship")) ? str(fd, "relationship") : null;
    const { error } = await sb.from("funding_retros").upsert({
      item_id: itemId,
      went_well: opt(fd, "went_well"),
      change_next: opt(fd, "change_next"),
      tips_next_year: opt(fd, "tips_next_year"),
      hours_spent: hours >= 0 ? hours : null,
      worth_it: worth >= 1 && worth <= 5 ? worth : null,
      reapply: ["yes", "maybe", "no"].includes(str(fd, "reapply")) ? str(fd, "reapply") : null,
      relationship: rel,
      written_by: me.id,
      updated_at: new Date().toISOString(),
    });
    if (error) return { error: error.message };
    if (rel) {
      const { data: it } = await sb.from("funding_items").select("funder_id").eq("id", itemId).maybeSingle();
      // Best effort: only works for people allowed to edit the funder.
      if (it) await sb.from("funders").update({ relationship: rel }).eq("id", it.funder_id);
    }
    refresh(itemId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- comments

export async function addComment(itemId: string, fd: FormData): Promise<void> {
  const { me, ctx, sb } = await base();
  if (!ctx.can("comment")) return;
  const body = str(fd, "body", 4000);
  if (!body) return;
  await sb.from("funding_activity").insert({ item_id: itemId, actor_id: me.id, kind: "comment", body });
  refresh(itemId);
}

export async function deleteComment(itemId: string, id: number): Promise<void> {
  const { sb } = await base();
  await sb.from("funding_activity").delete().eq("id", id).eq("kind", "comment");
  refresh(itemId);
}

export async function applyTemplate(itemId: string): Promise<void> {
  const { sb } = await editor(itemId);
  const { data: it } = await sb.from("funding_items").select("kind").eq("id", itemId).maybeSingle();
  const { data: tpl } = await sb.from("funding_task_templates").select("label, sort").eq("kind", it?.kind ?? "grant").order("sort");
  const { data: have } = await sb.from("funding_tasks").select("label").eq("item_id", itemId);
  const existing = new Set((have ?? []).map((t) => (t.label as string).toLowerCase()));
  const add = (tpl ?? []).filter((t) => !existing.has((t.label as string).toLowerCase()));
  if (add.length) {
    await sb.from("funding_tasks").insert(add.map((t) => ({ item_id: itemId, label: t.label, sort: t.sort })));
    await log(sb, itemId, `Added ${add.length} checklist step${add.length === 1 ? "" : "s"} from the template.`);
  }
  refresh(itemId);
}

// ---------------------------------------------------------------- saved views

export async function saveView(name: string, query: string, shared: boolean): Promise<ActionState> {
  try {
    const { me, ctx, sb } = await need("view");
    const n = name.trim().slice(0, 60);
    if (!n) return { error: "Name the view." };
    const { error } = await sb.from("funding_saved_views").insert({ owner_id: me.id, name: n, query: query.slice(0, 2000), shared: shared && ctx.can("settings") });
    if (error) return { error: error.message };
    revalidatePath("/portal/sponsors/items");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteView(id: string): Promise<void> {
  const { sb } = await base();
  await sb.from("funding_saved_views").delete().eq("id", id);
  revalidatePath("/portal/sponsors/items");
}
