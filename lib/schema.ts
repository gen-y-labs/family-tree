import { z } from "zod";
import { isValidStoredDate } from "./dates";

const dateText = z.string().refine(isValidStoredDate, "Dates must be a real date, written as YYYY, YYYY-MM, or YYYY-MM-DD.");
const place = z.string().trim().min(1, "Leave a place empty instead of using spaces.");

const personSchema = z.strictObject({
  id: z.string().min(1),
  givenName: z.string().trim().min(1, "Enter a given name."),
  familyName: z.string().trim().min(1, "Enter a family name."),
  birthDate: dateText.optional(),
  birthPlace: place.optional(),
  deathDate: dateText.optional(),
  deathPlace: place.optional(),
  living: z.boolean(),
});

const treeSchema = z.strictObject({
  people: z.array(personSchema),
  parentChild: z.array(z.strictObject({ parentId: z.string(), childId: z.string() })),
  partners: z.array(z.strictObject({ a: z.string(), b: z.string() })),
});

const invitesSchema = z.strictObject({
  relatives: z.array(
    z.strictObject({
      name: z.string().trim().min(1, "Enter a name."),
      role: z.enum(["admin", "member"], "Role must be admin or member."),
      emails: z.array(z.email("Enter a valid email address.")).min(1, "Add at least one email."),
    }),
  ),
});

export type Person = z.infer<typeof personSchema>;
export type Tree = z.infer<typeof treeSchema>;
export type Invites = z.infer<typeof invitesSchema>;
export type Relative = Invites["relatives"][number];
export type Role = Relative["role"];

export type Checked<T> = { ok: true; data: T } | { ok: false; message: string };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function fullName(person: Pick<Person, "givenName" | "familyName">): string {
  return `${person.givenName} ${person.familyName}`;
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "The data is not in the expected format.";
}

function findLoop(tree: Tree): string | undefined {
  const children = new Map<string, string[]>();
  for (const { parentId, childId } of tree.parentChild) {
    children.set(parentId, [...(children.get(parentId) ?? []), childId]);
  }
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string): string | undefined => {
    if (state.get(id) === "visiting") return id;
    if (state.get(id) === "done") return undefined;
    state.set(id, "visiting");
    for (const child of children.get(id) ?? []) {
      const found = visit(child);
      if (found) return found;
    }
    state.set(id, "done");
    return undefined;
  };
  for (const person of tree.people) {
    const found = visit(person.id);
    if (found) return found;
  }
  return undefined;
}

export function validateTree(input: unknown): Checked<Tree> {
  const parsed = treeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const tree = parsed.data;

  const byId = new Map<string, Person>();
  for (const person of tree.people) {
    if (byId.has(person.id)) return { ok: false, message: "Two people have the same ID." };
    byId.set(person.id, person);
    if (person.living && (person.deathDate || person.deathPlace)) {
      return { ok: false, message: `${fullName(person)} is marked as living but has death details.` };
    }
  }

  const seen = new Set<string>();
  const links = [
    ...tree.parentChild.map((l) => ({
      from: l.parentId,
      to: l.childId,
      key: `pc:${l.parentId}:${l.childId}`,
      partner: false,
    })),
    ...tree.partners.map((l) => ({ from: l.a, to: l.b, key: `p:${[l.a, l.b].sort().join(":")}`, partner: true })),
  ];
  for (const link of links) {
    if (!byId.has(link.from) || !byId.has(link.to)) {
      return { ok: false, message: "A link points to someone who is not in the tree." };
    }
    if (link.partner && link.from === link.to) {
      return { ok: false, message: "A person cannot be their own partner." };
    }
    if (seen.has(link.key)) return { ok: false, message: "That link already exists." };
    seen.add(link.key);
  }

  const loopId = findLoop(tree);
  if (loopId) {
    return { ok: false, message: `This would make ${fullName(byId.get(loopId)!)} their own ancestor.` };
  }
  return { ok: true, data: tree };
}

export function validateInvites(input: unknown): Checked<Invites> {
  const parsed = invitesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const invites = parsed.data;

  const seen = new Set<string>();
  for (const relative of invites.relatives) {
    for (const email of relative.emails) {
      const key = normalizeEmail(email);
      if (seen.has(key)) return { ok: false, message: `${key} is on the list more than once.` };
      seen.add(key);
    }
  }
  if (!invites.relatives.some((r) => r.role === "admin")) {
    return { ok: false, message: "The family needs at least one admin." };
  }
  return { ok: true, data: invites };
}
