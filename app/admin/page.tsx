import { notFound } from "next/navigation";
import InviteEditor from "@/components/InviteEditor";
import { requireRelative } from "@/lib/auth";
import { readInvites } from "@/lib/data";
import { withFirstAdmin } from "@/lib/invites";

export default async function AdminPage() {
  const { email, relative } = await requireRelative();
  if (relative.role !== "admin") notFound();
  const { invites, baseSha } = readInvites();
  return <InviteEditor initialInvites={withFirstAdmin(invites)} initialBaseSha={baseSha} myEmail={email} />;
}
