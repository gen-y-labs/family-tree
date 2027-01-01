import { describe, expect, it } from "vitest";
import { validateInvites, validateTree, type Tree } from "@/lib/schema";

const person = (id: string, extra = {}) => ({ id, givenName: id.toUpperCase(), familyName: "Example", living: true, ...extra });

function tree(parentChild: [string, string][], ids = ["a", "b", "c", "d", "e"]): Tree {
  return {
    people: ids.map((id) => person(id)),
    parentChild: parentChild.map(([parentId, childId]) => ({ parentId, childId })),
    partners: [],
  };
}

describe("validateTree", () => {
  it("accepts a valid tree", () => {
    expect(validateTree(tree([["a", "b"], ["b", "c"]])).ok).toBe(true);
  });

  describe("refuses a person as their own ancestor (criterion 20)", () => {
    it("self as own parent", () => {
      expect(validateTree(tree([["a", "a"]]))).toEqual({ ok: false, message: "This would make A Example their own ancestor." });
    });
    it("2-step loop", () => {
      const result = validateTree(tree([["a", "b"], ["b", "a"]]));
      expect(result.ok).toBe(false);
      expect(!result.ok && result.message).toMatch(/their own ancestor/);
    });
    it("long loop", () => {
      const result = validateTree(tree([["a", "b"], ["b", "c"], ["c", "d"], ["d", "e"], ["e", "a"]]));
      expect(!result.ok && result.message).toMatch(/their own ancestor/);
    });
  });

  it("refuses unknown fields, missing people, duplicate and self links, and a living person with death details", () => {
    expect(validateTree({ ...tree([]), extra: 1 }).ok).toBe(false);
    expect(validateTree({ ...tree([]), people: [person("a", { nickname: "x" })] }).ok).toBe(false);
    expect(validateTree(tree([["a", "zz"]])).ok).toBe(false);
    expect(validateTree(tree([["a", "b"], ["a", "b"]])).ok).toBe(false);
    expect(validateTree({ ...tree([]), partners: [{ a: "a", b: "b" }, { a: "b", b: "a" }] }).ok).toBe(false);
    expect(validateTree({ ...tree([]), partners: [{ a: "a", b: "a" }] }).ok).toBe(false);
    expect(validateTree({ ...tree([]), people: [person("a", { deathDate: "2001" })] })).toEqual({
      ok: false,
      message: "A Example is marked as living but has death details.",
    });
    expect(validateTree({ ...tree([]), people: [person("a", { birthDate: "1932-02-30" })] }).ok).toBe(false);
  });
});

describe("validateInvites (criterion 11)", () => {
  const ada = { name: "Ada", role: "admin" as const, emails: ["ada@example.com"] };
  const ben = { name: "Ben", role: "member" as const, emails: ["ben@example.com"] };

  it("accepts a list with an admin", () => {
    expect(validateInvites({ relatives: [ada, ben] }).ok).toBe(true);
  });

  it("refuses removing the last admin", () => {
    expect(validateInvites({ relatives: [ben] })).toEqual({ ok: false, message: "The family needs at least one admin." });
  });

  it("refuses demoting the last admin", () => {
    expect(validateInvites({ relatives: [{ ...ada, role: "member" }, ben] })).toEqual({
      ok: false,
      message: "The family needs at least one admin.",
    });
  });

  it("refuses an email listed twice, ignoring case and spaces", () => {
    const result = validateInvites({ relatives: [ada, { ...ben, emails: ["ben@example.com", "ADA@example.com"] }] });
    expect(result.ok).toBe(false);
  });

  it("refuses a relative with no email or a bad role", () => {
    expect(validateInvites({ relatives: [ada, { ...ben, emails: [] }] }).ok).toBe(false);
    expect(validateInvites({ relatives: [{ ...ada, role: "owner" }] }).ok).toBe(false);
  });
});
