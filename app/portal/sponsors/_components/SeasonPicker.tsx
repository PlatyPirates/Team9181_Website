"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { inputBase } from "./ui";
import { seasonLabel } from "@/lib/funding";

export default function SeasonPicker({ seasons, value, allowAll }: { seasons: string[]; value: string; allowAll?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  return (
    <select
      aria-label="Season"
      className={inputBase}
      value={value}
      onChange={(e) => {
        const p = new URLSearchParams(params.toString());
        p.set("season", e.target.value);
        router.push(`${path}?${p.toString()}`);
      }}
    >
      {allowAll && <option value="all">All seasons</option>}
      {seasons.map((s) => (
        <option key={s} value={s}>{seasonLabel(s)} season</option>
      ))}
    </select>
  );
}
