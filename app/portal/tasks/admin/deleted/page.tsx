import type { Metadata } from "next";
import DeletedBoards from "../../_components/DeletedBoards";

export const metadata: Metadata = { title: "Deleted boards · Tasks" };

export default function Page() {
  return <DeletedBoards />;
}
