"use client";
// Each app's own permission grid, with that app's roles and save actions.
import type { ComponentProps, ComponentType } from "react";
import type { PermApp } from "@/lib/settings";
import type * as Grid from "@/components/portal/PermGrids";
import * as sponsors from "@/app/portal/sponsors/admin/PermGrids";
import * as inventory from "@/app/portal/inventory/admin/PermGrids";
import * as attendance from "@/app/portal/attendance/admin/PermGrids";
import * as events from "@/app/portal/events/admin/PermGrids";
import * as scouting from "@/app/portal/scouting/access/PermGrids";
import * as documentation from "@/app/portal/documentation/access/PermGrids";
import * as training from "@/app/portal/training/admin/PermGrids";
import * as tasks from "@/app/portal/tasks/admin/PermGrids";
import * as checklists from "@/app/portal/checklists/admin/PermGrids";
import * as purchases from "@/app/portal/purchases/admin/PermGrids";
import * as dashboard from "@/app/portal/dashboard/PermGrids";
import * as finances from "@/app/portal/finances/admin/PermGrids";

export type GridApp = Exclude<PermApp, "calendar">;
type RoleProps = Omit<ComponentProps<typeof Grid.RoleGrid>, "roles" | "save">;
type PeopleProps = Omit<ComponentProps<typeof Grid.PeopleGrid>, "save">;
const APPS: Record<GridApp, { RoleGrid: ComponentType<RoleProps>; PeopleGrid: ComponentType<PeopleProps> }> = {
  sponsors, inventory, attendance, events, scouting, documentation, training, tasks, checklists, purchases, finances, dashboard,
};

export function AppRoleGrid({ app, ...p }: { app: GridApp } & RoleProps) { const G = APPS[app].RoleGrid; return <G key={app} {...p} />; }
export function AppPeopleGrid({ app, ...p }: { app: GridApp } & PeopleProps) { const G = APPS[app].PeopleGrid; return <G key={app} {...p} />; }
