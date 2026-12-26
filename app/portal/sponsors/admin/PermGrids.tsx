"use client";
// The shared permission grid, with this app's role columns and save actions.
import type { ComponentProps } from "react";
import * as Grid from "@/components/portal/PermGrids";
import { ROLE_KEYS } from "@/lib/funding";
import { setOverride, setRoleDefault } from "./actions";

export type { OverrideRow, PermDef, PersonRow } from "@/components/portal/PermGrids";

export const RoleGrid = (p: Omit<ComponentProps<typeof Grid.RoleGrid>, "roles" | "save">) => <Grid.RoleGrid {...p} roles={ROLE_KEYS} save={setRoleDefault} />;
export const PeopleGrid = (p: Omit<ComponentProps<typeof Grid.PeopleGrid>, "save">) => <Grid.PeopleGrid {...p} save={setOverride} />;
