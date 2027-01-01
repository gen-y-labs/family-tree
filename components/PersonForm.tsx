"use client";

import { useEffect, useImperativeHandle, useState, type FormEvent, type Ref } from "react";
import { formatDate, partsFromStored, storedFromParts, type DateError, type DateParts } from "@/lib/dates";
import { bothChangedMessage, conflictNote, mergeLatest } from "@/lib/merge";
import { fullName, type Person, type Tree } from "@/lib/schema";
import { findPerson } from "@/lib/tree";
import DateFields from "./DateFields";

export type NewPerson = Omit<Person, "id">;
export type FormHandle = { mergeLatest: (latest: Tree) => string };

type Values = {
  givenName: string;
  familyName: string;
  birth: DateParts;
  birthPlace: string;
  death: DateParts;
  deathPlace: string;
  living: boolean;
};
type Field = "givenName" | "familyName" | "birthDate" | "birthPlace" | "deathDate" | "deathPlace" | "living";
type Fields = Record<Field, string>;

function valuesOf(person?: Person): Values {
  return {
    givenName: person?.givenName ?? "",
    familyName: person?.familyName ?? "",
    birth: partsFromStored(person?.birthDate),
    birthPlace: person?.birthPlace ?? "",
    death: partsFromStored(person?.deathDate),
    deathPlace: person?.deathPlace ?? "",
    living: person?.living ?? true,
  };
}

// A date is one field: its stored text, or the raw parts while they are not yet a valid date.
function dateField(parts: DateParts): string {
  const result = storedFromParts(parts);
  return result.ok ? (result.value ?? "") : `${parts.year}|${parts.month}|${parts.day}`;
}

function dateParts(field: string): DateParts {
  if (!field.includes("|")) return partsFromStored(field || undefined);
  const [year, month, day] = field.split("|");
  return { year, month, day };
}

function fieldsOf(values: Values): Fields {
  return {
    givenName: values.givenName,
    familyName: values.familyName,
    birthDate: dateField(values.birth),
    birthPlace: values.birthPlace,
    deathDate: values.living ? "" : dateField(values.death),
    deathPlace: values.living ? "" : values.deathPlace,
    living: values.living ? "living" : "deceased",
  };
}

function valuesFromFields(fields: Fields): Values {
  return {
    givenName: fields.givenName,
    familyName: fields.familyName,
    birth: dateParts(fields.birthDate),
    birthPlace: fields.birthPlace,
    death: dateParts(fields.deathDate),
    deathPlace: fields.deathPlace,
    living: fields.living === "living",
  };
}

function shown(field: Field, value: string): string {
  if (field === "living") return value === "living" ? "Living" : "Deceased";
  if (field === "birthDate" || field === "deathDate") return value && !value.includes("|") ? formatDate(value) : "";
  return value;
}

type Props = {
  ref?: Ref<FormHandle>;
  person?: Person;
  heading: string;
  sentence?: (typedName: string) => string;
  saving: boolean;
  onSave: (person: NewPerson) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

export default function PersonForm({ ref, person, heading, sentence, saving, onSave, onCancel, onDirtyChange }: Props) {
  const [opened, setOpened] = useState(() => valuesOf(person));
  const [values, setValues] = useState(opened);
  const [notes, setNotes] = useState<Partial<Record<Field, string>>>({});
  const [errors, setErrors] = useState<{ givenName?: string; familyName?: string; birth?: DateError; death?: DateError }>({});
  const [gone, setGone] = useState("");

  const dirty = JSON.stringify(fieldsOf(values)) !== JSON.stringify(fieldsOf(opened));
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  useImperativeHandle(ref, () => ({
    mergeLatest(latest: Tree) {
      if (!person) return "";
      const latestPerson = findPerson(latest, person.id);
      if (!latestPerson) {
        setGone(`${fullName(person)} was deleted by someone else. Your changes were not saved.`);
        return "";
      }
      const latestValues = valuesOf(latestPerson);
      const merged = mergeLatest(fieldsOf(opened), fieldsOf(values), fieldsOf(latestValues));
      setOpened(latestValues);
      setValues(valuesFromFields(merged.values));
      const conflicts = Object.entries(merged.conflicts) as [Field, string][];
      setNotes(Object.fromEntries(conflicts.map(([field, value]) => [field, conflictNote(shown(field, value))])));
      return bothChangedMessage(conflicts.length);
    },
  }));

  const set = <K extends keyof Values>(key: K) => (value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const birth = storedFromParts(values.birth);
    const death = values.living ? ({ ok: true, value: undefined } as const) : storedFromParts(values.death);
    const found = {
      givenName: values.givenName.trim() ? undefined : "Enter a given name.",
      familyName: values.familyName.trim() ? undefined : "Enter a family name.",
      birth: birth.ok ? undefined : birth,
      death: death.ok ? undefined : death,
    };
    setErrors(found);
    if (found.givenName || found.familyName || !birth.ok || !death.ok) {
      const first = [
        found.givenName && "given-name",
        found.familyName && "family-name",
        !birth.ok && `birth-date-${birth.field}`,
        !death.ok && `death-date-${death.field}`,
      ].find(Boolean);
      requestAnimationFrame(() => document.getElementById(first as string)?.focus());
      return;
    }
    const birthPlace = values.birthPlace.trim();
    const deathPlace = values.living ? "" : values.deathPlace.trim();
    onSave({
      givenName: values.givenName.trim(),
      familyName: values.familyName.trim(),
      ...(birth.value && { birthDate: birth.value }),
      ...(birthPlace && { birthPlace }),
      ...(death.value && { deathDate: death.value }),
      ...(deathPlace && { deathPlace }),
      living: values.living,
    });
  }

  const describe = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;
  // The death fields are hidden while Living is picked, so their notes show under the choice.
  const deathDateNote = values.living && notes.deathDate;
  const deathPlaceNote = values.living && notes.deathPlace;
  const typedName = `${values.givenName} ${values.familyName}`.trim() || "The new person";

  return (
    <form className="person-form" onSubmit={submit} noValidate>
      <h2 id="sheet-heading" tabIndex={-1}>
        {heading}
      </h2>
      {sentence && <p className="sentence">{sentence(typedName)}</p>}
      {gone && (
        <p className="form-gone" role="alert">
          {gone}
        </p>
      )}

      <label htmlFor="given-name">Given name</label>
      <input
        id="given-name"
        autoComplete="off"
        autoCapitalize="words"
        value={values.givenName}
        onChange={(e) => set("givenName")(e.target.value)}
        aria-invalid={Boolean(errors.givenName) || undefined}
        aria-describedby={describe(errors.givenName && "given-name-error", notes.givenName && "given-name-note")}
      />
      {errors.givenName && <p id="given-name-error" className="field-error">{errors.givenName}</p>}
      {notes.givenName && <p id="given-name-note" className="field-note">{notes.givenName}</p>}

      <label htmlFor="family-name">Family name</label>
      <input
        id="family-name"
        autoComplete="off"
        autoCapitalize="words"
        value={values.familyName}
        onChange={(e) => set("familyName")(e.target.value)}
        aria-invalid={Boolean(errors.familyName) || undefined}
        aria-describedby={describe(errors.familyName && "family-name-error", notes.familyName && "family-name-note")}
      />
      {errors.familyName && <p id="family-name-error" className="field-error">{errors.familyName}</p>}
      {notes.familyName && <p id="family-name-note" className="field-note">{notes.familyName}</p>}

      <DateFields
        id="birth-date"
        legend="Birth date"
        value={values.birth}
        onChange={set("birth")}
        error={errors.birth}
        note={notes.birthDate}
      />

      <label htmlFor="birth-place">Birth place</label>
      <input
        id="birth-place"
        autoComplete="off"
        value={values.birthPlace}
        onChange={(e) => set("birthPlace")(e.target.value)}
        aria-describedby={describe(notes.birthPlace && "birth-place-note")}
      />
      {notes.birthPlace && <p id="birth-place-note" className="field-note">{notes.birthPlace}</p>}

      <fieldset
        className="living"
        aria-describedby={describe(
          notes.living && "living-note",
          deathDateNote && "living-death-date-note",
          deathPlaceNote && "living-death-place-note",
        )}
      >
        <legend>Living or deceased</legend>
        <label>
          <input type="radio" name="living" checked={values.living} onChange={() => set("living")(true)} />
          Living
        </label>
        <label>
          <input type="radio" name="living" checked={!values.living} onChange={() => set("living")(false)} />
          Deceased
        </label>
        {notes.living && <p id="living-note" className="field-note">{notes.living}</p>}
        {deathDateNote && <p id="living-death-date-note" className="field-note">{`Death date: ${deathDateNote}`}</p>}
        {deathPlaceNote && <p id="living-death-place-note" className="field-note">{`Death place: ${deathPlaceNote}`}</p>}
      </fieldset>

      {!values.living && (
        <>
          <DateFields
            id="death-date"
            legend="Death date"
            value={values.death}
            onChange={set("death")}
            error={errors.death}
            note={notes.deathDate}
          />
          <label htmlFor="death-place">Death place</label>
          <input
            id="death-place"
            autoComplete="off"
            value={values.deathPlace}
            onChange={(e) => set("deathPlace")(e.target.value)}
            aria-describedby={describe(notes.deathPlace && "death-place-note")}
          />
          {notes.deathPlace && <p id="death-place-note" className="field-note">{notes.deathPlace}</p>}
        </>
      )}

      <div className="actions">
        <button type="submit" className="primary" disabled={saving || Boolean(gone)}>
          {saving ? "Saving..." : "Save"}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
