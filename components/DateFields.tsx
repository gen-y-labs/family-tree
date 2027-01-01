"use client";

import { MONTHS, type DateParts } from "@/lib/dates";

type Props = {
  id: string;
  legend: string;
  value: DateParts;
  onChange: (value: DateParts) => void;
  error?: string;
  note?: string;
};

export default function DateFields({ id, legend, value, onChange, error, note }: Props) {
  const describedBy = [error && `${id}-error`, note && `${id}-note`].filter(Boolean).join(" ") || undefined;
  const set = (part: keyof DateParts) => (event: { target: { value: string } }) =>
    onChange({ ...value, [part]: event.target.value });

  return (
    <fieldset className="date-fields">
      <legend>{legend}</legend>
      <div className="date-row">
        <label>
          Year
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            autoComplete="off"
            value={value.year}
            onChange={set("year")}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={describedBy}
          />
        </label>
        <label>
          Month
          <select value={value.month} onChange={set("month")} aria-describedby={describedBy}>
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
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={2}
            autoComplete="off"
            value={value.day}
            onChange={set("day")}
            aria-describedby={describedBy}
          />
        </label>
      </div>
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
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
