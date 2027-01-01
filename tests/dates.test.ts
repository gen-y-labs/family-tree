import { describe, expect, it } from "vitest";
import { formatDate, isValidStoredDate, partsFromStored, storedFromParts } from "@/lib/dates";
import { validateTree } from "@/lib/schema";

describe("partial dates (criterion 15)", () => {
  it.each([
    [{ year: "1932", month: "", day: "" }, "1932", "1932"],
    [{ year: "1932", month: "3", day: "" }, "1932-03", "March 1932"],
    [{ year: "1932", month: "3", day: "5" }, "1932-03-05", "5 March 1932"],
  ])("saves %o as %s and shows it as %s", (parts, stored, shown) => {
    const result = storedFromParts(parts);
    expect(result).toEqual({ ok: true, value: stored });
    const tree = {
      people: [{ id: "p1", givenName: "Ada", familyName: "Example", birthDate: stored, living: true }],
      parentChild: [],
      partners: [],
    };
    expect(validateTree(tree).ok).toBe(true);
    expect(formatDate(stored)).toBe(shown);
    expect(partsFromStored(stored)).toEqual(parts);
  });

  it("never turns a year into a full date", () => {
    expect(storedFromParts({ year: "1932", month: "", day: "" })).toEqual({ ok: true, value: "1932" });
  });

  it("leaves an empty date out", () => {
    expect(storedFromParts({ year: "", month: "", day: "" })).toEqual({ ok: true, value: undefined });
  });

  it("asks for a month before a day", () => {
    expect(storedFromParts({ year: "1932", month: "", day: "4" })).toEqual({
      ok: false,
      field: "day",
      message: "Pick a month before adding a day.",
    });
  });

  it("refuses dates that do not exist", () => {
    expect(storedFromParts({ year: "1931", month: "2", day: "29" }).ok).toBe(false);
    expect(storedFromParts({ year: "1932", month: "2", day: "29" }).ok).toBe(true);
    expect(isValidStoredDate("1932-13")).toBe(false);
    expect(isValidStoredDate("1932-04-31")).toBe(false);
    expect(isValidStoredDate("32")).toBe(false);
    expect(storedFromParts({ year: "32", month: "", day: "" }).ok).toBe(false);
  });
});
