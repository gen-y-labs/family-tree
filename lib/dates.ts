export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export type DateParts = { year: string; month: string; day: string };

export type DateError = { ok: false; field: keyof DateParts; message: string };

export type PartsResult = { ok: true; value: string | undefined } | DateError;

const STORED = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidStoredDate(text: string): boolean {
  const match = STORED.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  if (year < 1) return false;
  if (match[2] === undefined) return true;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return false;
  if (match[3] === undefined) return true;
  const day = Number(match[3]);
  return day >= 1 && day <= daysInMonth(year, month);
}

export function formatDate(text: string): string {
  const [year, month, day] = text.split("-");
  if (!month) return year;
  const monthName = MONTHS[Number(month) - 1];
  if (!day) return `${monthName} ${year}`;
  return `${Number(day)} ${monthName} ${year}`;
}

export function yearOf(text: string | undefined): string | undefined {
  return text?.slice(0, 4);
}

export function partsFromStored(text: string | undefined): DateParts {
  if (!text) return { year: "", month: "", day: "" };
  const [year, month, day] = text.split("-");
  return {
    year,
    month: month ? String(Number(month)) : "",
    day: day ? String(Number(day)) : "",
  };
}

export function storedFromParts(parts: DateParts): PartsResult {
  const year = parts.year.trim();
  const month = parts.month.trim();
  const day = parts.day.trim();
  if (!year && !month && !day) return { ok: true, value: undefined };
  if (!year) return { ok: false, field: "year", message: "Enter a year." };
  if (!/^\d{4}$/.test(year) || Number(year) < 1) {
    return { ok: false, field: "year", message: "Enter the year as 4 digits, for example 1932." };
  }
  if (!month && day) return { ok: false, field: "day", message: "Pick a month before adding a day." };
  if (!month) return { ok: true, value: year };
  const monthText = month.padStart(2, "0");
  if (!day) return { ok: true, value: `${year}-${monthText}` };
  if (!/^\d{1,2}$/.test(day)) return { ok: false, field: "day", message: "Enter the day as a number." };
  const value = `${year}-${monthText}-${day.padStart(2, "0")}`;
  if (!isValidStoredDate(value)) {
    return { ok: false, field: "day", message: "That day does not exist in this month." };
  }
  return { ok: true, value };
}

export function lifeYears(person: { birthDate?: string; deathDate?: string; living: boolean }): string {
  const born = yearOf(person.birthDate);
  const died = yearOf(person.deathDate);
  if (born && died) return `${born} to ${died}`;
  if (died) return `Died ${died}`;
  if (born) return person.living ? `Born ${born}` : `Born ${born}, deceased`;
  return person.living ? "" : "Deceased";
}
