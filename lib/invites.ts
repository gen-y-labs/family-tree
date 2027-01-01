import "server-only";
import { readInvites } from "./data";
import { normalizeEmail, type Invites, type Relative } from "./schema";

// While the list is empty, FIRST_ADMIN_EMAIL is its only admin, so the owner can make the first save.
export function withFirstAdmin(invites: Invites): Invites {
  const firstAdmin = process.env.FIRST_ADMIN_EMAIL;
  if (invites.relatives.length || !firstAdmin) return invites;
  const email = normalizeEmail(firstAdmin);
  return { relatives: [{ name: email, role: "admin", emails: [email] }] };
}

export function findRelativeIn(invites: Invites, email: string): Relative | undefined {
  const wanted = normalizeEmail(email);
  return withFirstAdmin(invites).relatives.find((r) => r.emails.some((e) => normalizeEmail(e) === wanted));
}

export function findRelative(email: string): Relative | undefined {
  return findRelativeIn(readInvites().invites, email);
}
