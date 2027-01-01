import { describe, expect, it } from "vitest";
import { bothChangedMessage, conflictNote, mergeLatest, mergeRelative, relativeFields } from "@/lib/merge";

describe("mergeLatest (criterion 23)", () => {
  const opened = { givenName: "Ada", birthPlace: "Leeds", birthDate: "1932-03", deathPlace: "York" };

  it("keeps fields the editor changed and fills the rest from the latest data", () => {
    const current = { ...opened, givenName: "Adeline" };
    const latest = { ...opened, birthPlace: "Hull" };
    expect(mergeLatest(opened, current, latest)).toEqual({
      values: { ...opened, givenName: "Adeline", birthPlace: "Hull" },
      conflicts: {},
    });
  });

  it("leaves unchanged fields as the latest data", () => {
    expect(mergeLatest(opened, opened, opened)).toEqual({ values: opened, conflicts: {} });
  });

  it("keeps the editor's value where both changed a field and reports the latest one", () => {
    const current = { ...opened, birthPlace: "Bradford" };
    const latest = { ...opened, birthPlace: "Hull" };
    expect(mergeLatest(opened, current, latest)).toEqual({
      values: { ...opened, birthPlace: "Bradford" },
      conflicts: { birthPlace: "Hull" },
    });
  });

  it("keeps the editor's whole date when both changed it, never a mix", () => {
    const current = { ...opened, birthDate: "1933-03" };
    const latest = { ...opened, birthDate: "1932-04-02" };
    const merged = mergeLatest(opened, current, latest);
    expect(merged.values.birthDate).toBe("1933-03");
    expect(merged.conflicts).toEqual({ birthDate: "1932-04-02" });
  });

  it("reports a field the other person cleared", () => {
    const current = { ...opened, deathPlace: "Scarborough" };
    const latest = { ...opened, deathPlace: "" };
    const merged = mergeLatest(opened, current, latest);
    expect(merged.conflicts).toEqual({ deathPlace: "" });
    expect(conflictNote(merged.conflicts.deathPlace!)).toBe("Someone else cleared this.");
    expect(conflictNote("Leeds")).toBe("Someone else changed this to: Leeds.");
  });

  it("the latest data becomes the new starting point", () => {
    const current = { ...opened, givenName: "Adeline" };
    const latest = { ...opened, birthPlace: "Hull" };
    const merged = mergeLatest(opened, current, latest);
    expect(mergeLatest(latest, merged.values, latest).conflicts).toEqual({});
  });

  it("counts both-changed fields in the status message", () => {
    expect(bothChangedMessage(0)).toBe("");
    expect(bothChangedMessage(1)).toBe("Someone else also changed 1 field. Check it, then press Save again.");
    expect(bothChangedMessage(2)).toBe("Someone else also changed 2 fields. Check them, then press Save again.");
  });
});

describe("admin merge after Load latest (criterion 23)", () => {
  const ada = { name: "Ada", role: "admin" as const, emails: ["ada@a.example", "ada@b.example"] };
  const ben = { name: "Ben", role: "member" as const, emails: ["ben@example.com"] };
  const opened = relativeFields(ada);

  it("matches the entry holding any email the form opened with, even after an email changed", () => {
    const moved = { ...ada, emails: ["ada@a.example", "ada@new.example"] };
    const current = { ...opened, role: "member" };
    const result = mergeRelative(ada.emails, opened, current, [moved, ben]);
    expect(result).toEqual({
      status: "merged",
      match: moved,
      values: { name: "Ada", role: "member", emails: "ada@a.example\nada@new.example" },
      conflicts: {},
    });
  });

  it("matches ignoring case", () => {
    expect(mergeRelative(["ADA@a.example"], opened, opened, [ada, ben]).status).toBe("merged");
  });

  it("finds no match when the relative was removed", () => {
    expect(mergeRelative(ada.emails, opened, opened, [ben])).toEqual({ status: "gone" });
  });

  it("treats more than one matching entry as no match", () => {
    const latest = [{ ...ada, emails: ["ada@a.example"] }, { ...ben, emails: ["ben@example.com", "ada@b.example"] }];
    expect(mergeRelative(ada.emails, opened, { ...opened, role: "member" }, latest)).toEqual({ status: "gone" });
  });

  it("a stale add keeps everything typed", () => {
    const blank = { name: "", role: "member", emails: "" };
    const typed = { name: "Cleo", role: "admin", emails: "cleo@example.com" };
    expect(mergeRelative(null, blank, typed, [ada, { ...ben, name: "Cleo" }])).toEqual({ status: "new", values: typed });
  });
});
