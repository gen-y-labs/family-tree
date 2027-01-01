import { normalizeEmail, type Relative } from "./schema";

export type Fields = Record<string, string>;

export type Merged<T extends Fields> = {
  values: T;
  // Fields both people changed, with the latest value, which the editor's value replaces.
  conflicts: Partial<Record<keyof T, string>>;
};

export function mergeLatest<T extends Fields>(opened: T, current: T, latest: T): Merged<T> {
  const values = { ...latest };
  const conflicts: Partial<Record<keyof T, string>> = {};
  for (const key of Object.keys(latest) as (keyof T)[]) {
    if (current[key] === opened[key]) continue;
    values[key] = current[key];
    if (latest[key] !== opened[key] && latest[key] !== current[key]) conflicts[key] = latest[key];
  }
  return { values, conflicts };
}

export function conflictNote(latestDisplay: string): string {
  return latestDisplay ? `Someone else changed this to: ${latestDisplay}.` : "Someone else cleared this.";
}

export function bothChangedMessage(count: number): string {
  if (count === 0) return "";
  if (count === 1) return "Someone else also changed 1 field. Check it, then press Save again.";
  return `Someone else also changed ${count} fields. Check them, then press Save again.`;
}

export type RelativeFields = { name: string; role: string; emails: string };

export function relativeFields(relative: Relative): RelativeFields {
  return { name: relative.name, role: relative.role, emails: relative.emails.join("\n") };
}

export function holdsAnyEmail(relative: Relative, emails: string[]): boolean {
  const wanted = new Set(emails.map(normalizeEmail));
  return relative.emails.some((e) => wanted.has(normalizeEmail(e)));
}

export type RelativeMerge =
  | { status: "new"; values: RelativeFields }
  | { status: "merged"; match: Relative; values: RelativeFields; conflicts: Partial<Record<keyof RelativeFields, string>> }
  | { status: "gone" };

// The match uses the emails the form opened with. More than one matching entry means the emails were
// split between relatives, so no entry is safe to merge into.
export function mergeRelative(
  openedEmails: string[] | null,
  opened: RelativeFields,
  current: RelativeFields,
  latest: Relative[],
): RelativeMerge {
  if (!openedEmails) return { status: "new", values: current };
  const matches = latest.filter((r) => holdsAnyEmail(r, openedEmails));
  if (matches.length !== 1) return { status: "gone" };
  return { status: "merged", match: matches[0], ...mergeLatest(opened, current, relativeFields(matches[0])) };
}
