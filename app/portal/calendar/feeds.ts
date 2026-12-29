"use client";
// Where the calendar gets what it shows. The portal page asks every time; the Calendar app keeps a copy (app/calendar-app/store.ts).
import type { GridEvent } from "@/lib/calendar/types";
import { createClient } from "@/utils/supabase/client";

export interface TrainingDue { id: string; title: string; date: string; url: string; overdue: boolean }
export interface TaskDue { id: string; number: number; title: string; due_on: string }
export interface PayDue { id: string; title: string; due_on: string; url: string; overdue: boolean }
export interface Feeds {
  events: (start: string, end: string) => Promise<GridEvent[]>;
  /** The member's own training due dates (Training app) and task due dates (Tasks app). From and to are days. */
  training: (from: string, to: string) => Promise<TrainingDue[]>;
  tasks: (from: string, to: string) => Promise<TaskDue[]>;
  /** Payments, renewals and expiry dates from Finances and Team Credentials, for people who can see them there (0110). */
  pays: (from: string, to: string) => Promise<PayDue[]>;
}

export const live: Feeds = {
  events: async (start, end) => {
    const r = await fetch(`/api/calendar/events?${new URLSearchParams({ start, end })}`, { cache: "no-store" });
    const json = await r.json();
    if (!r.ok) throw new Error(json.error || "Couldn't load events.");
    return json.events as GridEvent[];
  },
  training: async (start, end) => {
    const r = await fetch(`/api/training/due?${new URLSearchParams({ start, end })}`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as { items?: TrainingDue[] }).items ?? [] : [];
  },
  tasks: async (p_from, p_to) => ((await createClient().rpc("tsk_due", { p_from, p_to })).data ?? []) as TaskDue[],
  pays: async (p_from, p_to) => ((await createClient().rpc("fin_due", { p_from, p_to })).data ?? []) as PayDue[],
};
