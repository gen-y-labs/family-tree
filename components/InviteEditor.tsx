"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { bothChangedMessage, conflictNote, mergeRelative, relativeFields, type RelativeFields } from "@/lib/merge";
import { SAVED, sendSave } from "@/lib/save";
import { normalizeEmail, validateInvites, type Invites, type Relative, type Role } from "@/lib/schema";
import ConfirmDialog from "./ConfirmDialog";

const STALE_INVITES =
  "Not saved yet. The invite list changed since you opened it. Load the latest, then save again. Your typing is kept.";

type Editing = {
  // null while adding a new relative; otherwise the emails the form opened with, used to find the entry again.
  openedEmails: string[] | null;
  opened: RelativeFields;
  values: RelativeFields;
  notes: Partial<Record<keyof RelativeFields, string>>;
  gone: string;
};

type Confirm = { message: string; confirmLabel: string; onConfirm: () => void };

type Props = { initialInvites: Invites; initialBaseSha: string; myEmail: string };

const BLANK: RelativeFields = { name: "", role: "member", emails: "" };

function emailList(fields: RelativeFields): string[] {
  return fields.emails.split("\n");
}

function sameRelative(relative: Relative, emails: string[]): boolean {
  const wanted = new Set(emails.map(normalizeEmail));
  return relative.emails.some((e) => wanted.has(normalizeEmail(e)));
}

export default function InviteEditor({ initialInvites, initialBaseSha, myEmail }: Props) {
  const [invites, setInvites] = useState(initialInvites);
  const [baseSha, setBaseSha] = useState(initialBaseSha);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [status, setStatus] = useState("");
  const [alert, setAlert] = useState("");
  const [stale, setStale] = useState<{ data: Invites; baseSha: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const savingRef = useRef(false);
  const formKey = editing ? (editing.openedEmails?.join(",") ?? "new") : "";

  useEffect(() => {
    if (formKey) document.getElementById("relative-form-heading")?.focus();
  }, [formKey]);

  async function commit(next: Invites, afterSave: () => void) {
    if (savingRef.current) return;
    const checked = validateInvites(next);
    if (!checked.ok) {
      setStatus("");
      setAlert(checked.message);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setAlert("");
    setStale(null);
    setStatus("Saving...");
    const outcome = await sendSave("invites", baseSha, checked.data);
    savingRef.current = false;
    setSaving(false);
    if (outcome.kind === "saved") {
      setInvites(checked.data);
      setBaseSha(outcome.baseSha);
      setStatus(SAVED);
      afterSave();
      return;
    }
    setStatus("");
    if (outcome.kind === "stale") {
      setStale({ data: outcome.data, baseSha: outcome.baseSha });
      setAlert(STALE_INVITES);
    } else {
      setAlert(outcome.message);
    }
  }

  function loadLatest() {
    if (!stale) return;
    setInvites(stale.data);
    setBaseSha(stale.baseSha);
    setStale(null);
    setAlert("");
    setStatus("");
    if (!editing) return;
    const merged = mergeRelative(editing.openedEmails, editing.opened, editing.values, stale.data.relatives);
    if (merged.status === "new") return;
    if (merged.status === "gone") {
      setEditing({
        ...editing,
        gone: `${editing.opened.name} was changed or removed by someone else. Your changes were not saved. Check the list before adding them again.`,
      });
      return;
    }
    const conflicts = Object.entries(merged.conflicts) as [keyof RelativeFields, string][];
    setEditing({
      openedEmails: merged.match.emails,
      opened: relativeFields(merged.match),
      values: merged.values,
      notes: Object.fromEntries(conflicts.map(([field, value]) => [field, conflictNote(value.split("\n").join(", "))])),
      gone: "",
    });
    setStatus(bothChangedMessage(conflicts.length));
  }

  function rowOf(emails: string[] | null): number {
    return emails ? invites.relatives.findIndex((r) => sameRelative(r, emails)) : -1;
  }

  function closeForm(row: number) {
    setEditing(null);
    requestAnimationFrame(() => document.getElementById(row >= 0 ? `edit-relative-${row}` : "add-relative")?.focus());
  }

  function startEdit(relative: Relative) {
    setStatus("");
    setAlert("");
    const fields = relativeFields(relative);
    setEditing({ openedEmails: relative.emails, opened: fields, values: fields, notes: {}, gone: "" });
  }

  function startAdd() {
    setStatus("");
    setAlert("");
    setEditing({ openedEmails: null, opened: BLANK, values: { ...BLANK, emails: "" }, notes: {}, gone: "" });
  }

  function saveForm(form: Editing) {
    const relative: Relative = {
      name: form.values.name.trim(),
      role: form.values.role as Role,
      emails: emailList(form.values).map(normalizeEmail).filter(Boolean),
    };
    const next: Invites = form.openedEmails
      ? { relatives: invites.relatives.map((r) => (sameRelative(r, form.openedEmails!) ? relative : r)) }
      : { relatives: [...invites.relatives, relative] };
    const row = rowOf(form.openedEmails);
    commit(next, () => closeForm(row));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const wasMe = editing.openedEmails?.some((e) => normalizeEmail(e) === normalizeEmail(myEmail));
    if (wasMe && editing.opened.role === "admin" && editing.values.role === "member") {
      const form = editing;
      setConfirm({
        message: "Make yourself a member? You will lose access to this page.",
        confirmLabel: "Make me a member",
        onConfirm: () => {
          setConfirm(null);
          saveForm(form);
        },
      });
      return;
    }
    saveForm(editing);
  }

  function confirmRemove(relative: Relative) {
    setConfirm({
      message: `Remove ${relative.name} from the family list? They will lose access after the site updates.`,
      confirmLabel: "Remove",
      onConfirm: () => {
        setConfirm(null);
        commit({ relatives: invites.relatives.filter((r) => r !== relative) }, () => {});
      },
    });
  }

  const setField = (key: keyof RelativeFields, value: string) =>
    setEditing((e) => (e ? { ...e, values: { ...e.values, [key]: value } } : e));
  const setEmail = (index: number, value: string) => {
    if (!editing) return;
    const list = emailList(editing.values);
    list[index] = value;
    setField("emails", list.join("\n"));
  };
  const removeEmail = (index: number) => {
    if (!editing) return;
    setField("emails", emailList(editing.values).filter((_, i) => i !== index).join("\n"));
  };

  return (
    <main className="admin">
      <header className="admin-top">
        <Link href="/">Back to tree</Link>
        <h1>Invite list</h1>
      </header>
      <p>Relatives on this list can sign in with any of their emails. Changes apply after the site updates.</p>

      <div className="messages">
        <p role="status">{status}</p>
        <div role="alert">
          {alert && <p>{alert}</p>}
          {stale && (
            <button type="button" className="primary" onClick={loadLatest}>
              Load latest
            </button>
          )}
        </div>
      </div>

      <table className="relatives-table">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Role</th>
            <th scope="col">Emails</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {invites.relatives.map((relative, row) => (
            <tr key={relative.emails.join(",")}>
              <td data-label="Name">{relative.name}</td>
              <td data-label="Role">{relative.role === "admin" ? "Admin" : "Member"}</td>
              <td data-label="Emails">{relative.emails.join(", ")}</td>
              <td className="row-actions">
                <button
                  type="button"
                  id={`edit-relative-${row}`}
                  onClick={() => startEdit(relative)}
                  aria-label={`Edit ${relative.name}`}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={saving}
                  onClick={() => confirmRemove(relative)}
                  aria-label={`Remove ${relative.name}`}
                >
                  {saving ? "Saving..." : "Remove"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {!editing && (
        <button type="button" id="add-relative" className="primary" onClick={startAdd}>
          Add relative
        </button>
      )}

      {editing && (
        <form className="relative-form" onSubmit={submit} noValidate>
          <h2 id="relative-form-heading" tabIndex={-1}>
            {editing.openedEmails ? `Edit ${editing.opened.name}` : "Add relative"}
          </h2>
          {editing.gone && (
            <p className="form-gone" role="alert">
              {editing.gone}
            </p>
          )}

          <label htmlFor="relative-name">Name</label>
          <input
            id="relative-name"
            autoComplete="off"
            autoCapitalize="words"
            value={editing.values.name}
            onChange={(e) => setField("name", e.target.value)}
            aria-describedby={editing.notes.name ? "relative-name-note" : undefined}
          />
          {editing.notes.name && <p id="relative-name-note" className="field-note">{editing.notes.name}</p>}

          <label htmlFor="relative-role">Role</label>
          <select
            id="relative-role"
            value={editing.values.role}
            onChange={(e) => setField("role", e.target.value)}
            aria-describedby={editing.notes.role ? "relative-role-note" : undefined}
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
          {editing.notes.role && <p id="relative-role-note" className="field-note">{editing.notes.role}</p>}

          <fieldset aria-describedby={editing.notes.emails ? "relative-emails-note" : undefined}>
            <legend>Emails</legend>
            {emailList(editing.values).map((email, index) => (
              <div className="email-row" key={index}>
                <label htmlFor={`relative-email-${index}`}>{`Email ${index + 1}`}</label>
                <input
                  id={`relative-email-${index}`}
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(index, e.target.value)}
                />
                {index > 0 && (
                  <button type="button" onClick={() => removeEmail(index)} aria-label={`Remove email ${index + 1}`}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setField("emails", `${editing.values.emails}\n`)}>
              Add another email
            </button>
            {editing.notes.emails && <p id="relative-emails-note" className="field-note">{editing.notes.emails}</p>}
          </fieldset>

          <div className="actions">
            <button type="submit" className="primary" disabled={saving || Boolean(editing.gone)}>
              {saving ? "Saving..." : "Save"}
            </button>
            <button type="button" onClick={() => closeForm(rowOf(editing.openedEmails))}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {confirm && (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </main>
  );
}
