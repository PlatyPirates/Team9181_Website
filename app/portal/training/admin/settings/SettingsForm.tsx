"use client";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { saveSettings } from "../../actions";
import { Field, inputCls } from "../../_components/ui";

export default function SettingsForm({ uploadMb }: { uploadMb: number }) {
  return (
    <ActionForm action={saveSettings} className="grid gap-3 sm:grid-cols-2">
      <Field label="Largest upload (MB)" hint="Per image or file in a module, 1 to 50 MB. Put videos on YouTube (Unlisted) and use the Video block.">
        <input name="upload_mb" type="number" min={1} max={50} defaultValue={uploadMb} required className={inputCls} />
      </Field>
    </ActionForm>
  );
}
