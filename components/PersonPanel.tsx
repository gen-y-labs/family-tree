"use client";

import { useEffect, useState, type Ref } from "react";
import { formatDate } from "@/lib/dates";
import { fullName, type Person, type Tree } from "@/lib/schema";
import { childIds, findPerson, linkSentence, parentIds, partnerIds, type Relation } from "@/lib/tree";
import PersonForm, { type FormHandle, type NewPerson } from "./PersonForm";
import SearchBox from "./SearchBox";

type DetailsProps = {
  tree: Tree;
  person: Person;
  saving: boolean;
  onSelect: (id: string) => void;
  onEdit: () => void;
  onFocus: () => void;
  onAdd: (relation: Relation) => void;
  onDelete: () => void;
  onUnlink: (relation: Relation, otherId: string) => void;
};

function dateAndPlace(date?: string, place?: string): string {
  return [date && formatDate(date), place].filter(Boolean).join(", ") || "Not recorded";
}

export default function PersonPanel({ tree, person, saving, onSelect, onEdit, onFocus, onAdd, onDelete, onUnlink }: DetailsProps) {
  const name = fullName(person);
  const groups: { title: string; relation: Relation; ids: string[] }[] = [
    { title: "Parents", relation: "parent", ids: parentIds(tree, person.id) },
    { title: "Partners", relation: "partner", ids: partnerIds(tree, person.id) },
    { title: "Children", relation: "child", ids: childIds(tree, person.id) },
  ];

  return (
    <div className="details">
      <h2 id="sheet-heading" tabIndex={-1}>
        {name}
      </h2>
      <dl>
        <dt>Given name</dt>
        <dd>{person.givenName}</dd>
        <dt>Family name</dt>
        <dd>{person.familyName}</dd>
        <dt>Born</dt>
        <dd>{dateAndPlace(person.birthDate, person.birthPlace)}</dd>
        <dt>Status</dt>
        <dd>{person.living ? "Living" : "Deceased"}</dd>
        {!person.living && (
          <>
            <dt>Died</dt>
            <dd>{dateAndPlace(person.deathDate, person.deathPlace)}</dd>
          </>
        )}
      </dl>

      {groups.map(({ title, relation, ids }) => (
        <section key={relation} aria-label={title}>
          <h3>{title}</h3>
          {ids.length === 0 ? (
            <p>None recorded.</p>
          ) : (
            <ul className="relatives">
              {ids.map((id) => {
                const other = findPerson(tree, id)!;
                return (
                  <li key={id}>
                    <button type="button" className="relative-link" onClick={() => onSelect(id)}>
                      {fullName(other)}
                    </button>
                    <button
                      type="button"
                      className="unlink"
                      disabled={saving}
                      aria-label={`Remove the link: ${linkSentence(name, relation, fullName(other))}`}
                      onClick={() => onUnlink(relation, id)}
                    >
                      {saving ? "Saving..." : "Remove link"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}

      <div className="actions">
        <button type="button" className="primary" onClick={onEdit}>
          Edit
        </button>
        <button type="button" onClick={onFocus}>
          Focus
        </button>
        <button type="button" onClick={() => onAdd("parent")}>
          Add parent
        </button>
        <button type="button" onClick={() => onAdd("partner")}>
          Add partner
        </button>
        <button type="button" onClick={() => onAdd("child")}>
          Add child
        </button>
        <button type="button" className="danger" disabled={saving} onClick={onDelete}>
          {saving ? "Saving..." : "Delete"}
        </button>
      </div>
    </div>
  );
}

type AddProps = {
  formRef: Ref<FormHandle>;
  tree: Tree;
  person: Person;
  relation: Relation;
  saving: boolean;
  onLinkExisting: (otherId: string) => void;
  onAddNew: (other: NewPerson) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

const TITLES: Record<Relation, string> = { parent: "Add parent", partner: "Add partner", child: "Add child" };

export function AddRelative({ formRef, tree, person, relation, saving, onLinkExisting, onAddNew, onCancel, onDirtyChange }: AddProps) {
  const [mode, setMode] = useState<"choose" | "existing" | "new">("choose");
  const [picked, setPicked] = useState<Person | null>(null);
  const name = fullName(person);

  // Each step removes the button that was pressed, so focus moves to the new step.
  useEffect(() => {
    document.getElementById(mode === "existing" && !picked ? "relative-search" : "sheet-heading")?.focus();
  }, [mode, picked]);

  if (mode === "new") {
    return (
      <PersonForm
        ref={formRef}
        heading={`${TITLES[relation]}: a new person`}
        sentence={(typed) => `${linkSentence(name, relation, typed)}.`}
        saving={saving}
        onSave={onAddNew}
        onCancel={onCancel}
        onDirtyChange={onDirtyChange}
      />
    );
  }

  return (
    <div className="add-relative">
      <h2 id="sheet-heading" tabIndex={-1}>
        {TITLES[relation]} for {name}
      </h2>
      {mode === "choose" && (
        <div className="actions stacked">
          <button type="button" onClick={() => setMode("existing")}>
            Someone already in the tree
          </button>
          <button type="button" onClick={() => setMode("new")}>
            A new person
          </button>
        </div>
      )}
      {mode === "existing" && !picked && (
        <SearchBox id="relative-search" label="Find them by name" tree={tree} exclude={person.id} onPick={setPicked} />
      )}
      {mode === "existing" && picked && (
        <>
          <p className="sentence">{linkSentence(name, relation, fullName(picked))}.</p>
          <div className="actions">
            <button type="button" className="primary" disabled={saving} onClick={() => onLinkExisting(picked.id)}>
              {saving ? "Saving..." : "Save"}
            </button>
            <button type="button" onClick={() => setPicked(null)}>
              Pick someone else
            </button>
          </div>
        </>
      )}
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
