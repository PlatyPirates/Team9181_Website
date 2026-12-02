import { redirect } from "next/navigation";

// Expense and reimbursement requests moved to the Purchases app.
export default function Requests() {
  redirect("/portal/purchases");
}
