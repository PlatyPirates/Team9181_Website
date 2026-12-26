import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { savePayoutPrefs } from "../actions";
import { Field, inputCls } from "./ui";

/** How someone gets paid back. On the Purchases home page and in the Settings app. */
export default function PayoutForm({ method = "zelle", handle = "" }: { method?: string; handle?: string }) {
  return (
    <ActionForm action={savePayoutPrefs} className="mt-3 grid gap-3 sm:grid-cols-2">
      <Field label="Method">
        <select name="method" defaultValue={method} className={inputCls}>
          <option value="zelle">Zelle</option><option value="venmo">Venmo</option><option value="check">Check</option>
        </select>
      </Field>
      <Field label="Zelle phone/email, Venmo @, or mailing name">
        <input name="handle" defaultValue={handle} maxLength={200} className={inputCls} />
      </Field>
    </ActionForm>
  );
}
