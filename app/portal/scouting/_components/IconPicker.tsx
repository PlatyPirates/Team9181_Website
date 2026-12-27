"use client";
import { useEffect, useState } from "react";
import Picker, { type IconSize } from "@/components/portal/IconPicker";
import { errMsg, rpc } from "@/lib/inventory-client";
import { iconUrl, type ScoutIcon } from "@/lib/scouting-icon";
import { iconChanged } from "../tablets/actions";

const SIZES: IconSize[] = [{ name: "icon-180", size: 180 }, { name: "icon-192", size: 192 }, { name: "icon-512", size: 512 }, { name: "maskable-512", size: 512, safe: true }];

/** Which picture a phone or tablet shows for the scouting app. On Tablets, and with the other icons in Settings. */
export function ScoutIconForm({ onSaved }: { onSaved?: (i: ScoutIcon) => void }) {
  const [now, setNow] = useState<ScoutIcon | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    rpc<ScoutIcon | null>("sct_icon_now").then((i) => { if (live) setNow(i); }, (e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, []);
  return (
    <Picker title="Scouting app" intro="The picture on the Home Screen when a phone or tablet installs the scouting app."
      now={now} shown={now ? { apple: iconUrl(now, "icon-192"), android: iconUrl(now, "maskable-512") } : { apple: "/scout-192.png?v=2", android: "/scout-maskable.png?v=2" }}
      sizes={SIZES} savedText="✓ Saved. New installs use this icon"
      blocked={err && "The icon setting needs migration 0076. Until it's run, everyone gets the standard icon."}
      onSave={async (i) => {
        const version = await rpc<number>("sct_icon_save", { p_choice: i.choice, p_background: i.background, p_files: i.files });
        await iconChanged();
        const saved = { version, choice: i.choice, background: i.background };
        setNow(saved); onSaved?.(saved);
      }}>
      A device that already has the app: Android can take a day or more to change the icon, and an iPad or iPhone keeps the old one until the app is removed and added again. <b>Send every entry before removing it</b>, because that can erase what&apos;s still on the device. A team tablet then needs a new code.
    </Picker>
  );
}
