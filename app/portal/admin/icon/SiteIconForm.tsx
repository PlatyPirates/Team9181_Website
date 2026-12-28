"use client";
import { useState } from "react";
import IconPicker from "@/components/portal/IconPicker";
import { ScoutIconForm } from "@/app/portal/scouting/_components/IconPicker";
import { sb } from "@/lib/inventory-client";
import { iconUrl, type ScoutIcon } from "@/lib/scouting-icon";
import { APP_ICON_SIZES, appIconUrl, ICON_APPS, TAB_ICON_SIZES, tabIconUrl, type SiteIcons } from "@/lib/site-icon";
import { siteIconChanged } from "./actions";

const SCOUT = "scouting";

/** Every icon the site has: pick an app, then its picture. */
export default function AppIcons({ saved, scouting }: { saved: SiteIcons; scouting: ScoutIcon | null }) {
  const [icons, setIcons] = useState(saved);
  const [scout, setScout] = useState(scouting);
  const [open, setOpen] = useState<string>(ICON_APPS[0].key);
  const app = ICON_APPS.find((a) => a.key === open);
  const list = [
    ...ICON_APPS.map((a) => ({ key: a.key as string, label: a.label, src: a.key === "tab" ? tabIconUrl(icons) : appIconUrl(a.key, icons, "icon-192") })),
    { key: SCOUT, label: "Scouting app", src: scout ? iconUrl(scout, "icon-192") : "/scout-192.png?v=2" },
  ];
  return (
    <>
      <div role="group" aria-label="App" className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {list.map((a) => (
          <button key={a.key} type="button" aria-pressed={open === a.key} onClick={() => setOpen(a.key)}
            className={`portal-surface flex min-w-0 items-center gap-2.5 rounded-xl border-2 bg-[color:var(--p-surface)] p-2 text-left text-sm font-semibold text-[color:var(--p-text)] ${open === a.key ? "border-[color:var(--p-accent)]" : "border-[color:var(--p-border)]"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- served as is */}
            <img src={a.src} alt="" className="size-10 shrink-0 rounded-[22%]" /><span className="min-w-0 break-words">{a.label}</span>
          </button>
        ))}
      </div>
      {!app ? <ScoutIconForm onSaved={setScout} /> : (
        <IconPicker key={app.key} title={app.label} intro={app.intro} now={icons[app.key] ?? null} standard={app} tab={app.key === "tab"}
          shown={app.key === "tab" ? { apple: tabIconUrl(icons), android: tabIconUrl(icons) } : { apple: appIconUrl(app.key, icons, "icon-192"), android: appIconUrl(app.key, icons, "maskable-512") }}
          sizes={app.key === "tab" ? [...TAB_ICON_SIZES] : [...APP_ICON_SIZES]}
          savedText={app.key === "tab" ? "✓ Saved. Tabs show it after a refresh" : "✓ Saved. New shortcuts and installs use this icon"}
          onSave={async ({ choice, background, files }) => {
            const { data, error } = await sb().rpc("app_icon_save", { p_app: app.key, p_choice: choice, p_background: background, p_files: files });
            if (error) throw new Error(error.code === "PGRST202" ? "This setting needs migration 0101. Until it's run, everyone gets the standard icons." : error.code === "23514" ? "This icon needs migration 0107. Until it's run, everyone gets the standard one." : error.message);
            setIcons((o) => ({ ...o, [app.key]: { version: data as number, choice, background } }));
            await siteIconChanged();
          }}>
          {app.key === "tab" ? "A browser can hold on to the old picture for a while, mostly in bookmarks." : <>Devices that already have a shortcut keep the old icon. Remove the shortcut and add it again to get the new one. An installed Android app changes by itself, but it can take a day or more.{!["site", "calendar"].includes(app.key) && " On an iPad, removing the icon also removes its pairing, so it needs a new code."}</>}
        </IconPicker>
      )}
    </>
  );
}
