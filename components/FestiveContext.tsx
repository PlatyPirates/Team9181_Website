"use client";
import { createContext, useContext, type ReactNode } from "react";

// Whether the member has the Christmas (winter) decorations on. Set once in the
// portal layout, so pieces inside pages (the home page's CardSnowCap) can follow it.
const FestiveCtx = createContext(false);

export function FestiveProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <FestiveCtx.Provider value={on}>{children}</FestiveCtx.Provider>;
}

export const useFestive = () => useContext(FestiveCtx);
