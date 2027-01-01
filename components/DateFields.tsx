"use client";

import { MONTHS, type DateError, type DateParts } from "@/lib/dates";

type Props = {
  id: string;
  legend: string;
  value: DateParts;
  onChange: (value: DateParts) => void;
  error?: DateError;
  note?: string;
};

export default function DateFields({ id, legend, value, onChange, error, note }: Props) {
  const describedBy = [error && `${id}-error`, note && `${id}-note`].filter(Boolean).join(" ") || undefined;
  const set = (part: keyof DateParts) => (event: { target: { value: string } }) =>
    onChange({ ...value, [part]: event.target.value });
  const invalid = (part: keyof DateParts) => error?.field === part || undefined;

  return (
    <fieldset className="date-fields">
      <legend>{legend}</legend>
      <div className="date-row">
        <label>
          Year
          <input
            id={`${id}-year`}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            autoComplete="off"
            value={value.year}
            onChange={set("year")}
            aria-invalid={invalid("year")}
            aria-describedby={describedBy}
          />
        </label>
        <label>
          Month
          <select
            id={`${id}-month`}
            value={value.month}
            onChange={set("month")}
            aria-invalid={invalid("month")}
            aria-describedby={describedBy}
          >
            <option value="">No month</option>
            {MONTHS.map((month, i) => (
              <option key={month} value={String(i + 1)}>
                {month}
              </option>
            ))}
          </select>
        </label>
        <label>
          Day
          <input
            id={`${id}-day`}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={2}
            autoComplete="off"
            value={value.day}
            onChange={set("day")}
            aria-invalid={invalid("day")}
            aria-describedby={describedBy}
          />
        </label>
      </div>
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error.message}
        </p>
      )}
      {note && (
        <p id={`${id}-note`} className="field-note">
          {note}
        </p>
      )}
    </fieldset>
  );
}
