import type { Metadata } from "next";
import { requireCreds, seesHistory } from "./access";
import Creds from "./_components/Creds";

export const metadata: Metadata = { title: "Team Credentials" };

export default async function CredentialsPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const m = await requireCreds("/portal/credentials");
  const { open } = await searchParams;
  return <Creds key={open} start={typeof open === "string" ? open : null} lead={m.role === "lead"} history={m.role === "lead" && await seesHistory()} />;
}
