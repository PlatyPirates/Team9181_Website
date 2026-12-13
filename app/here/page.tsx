import { redirect } from "next/navigation";

// "team9181.org/here" typed by hand: the code entry page lives in the portal.
export default function Here() {
  redirect("/portal/here");
}
