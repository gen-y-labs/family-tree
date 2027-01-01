import { describe, expect, it } from "vitest";
import type { Tree } from "@/lib/schema";
import { addLink, deletePerson, focusSet, hiddenByCollapse, linkCount, removeLink, searchPeople } from "@/lib/tree";

const person = (id: string, givenName = id.toUpperCase(), familyName = "Example") => ({ id, givenName, familyName, living: true });

// grandma + grandpa -> mum; mum + dad -> kid1, kid2; kid1 + inlaw -> grandkid; aunt is grandma's other child
const family: Tree = {
  people: ["grandma", "grandpa", "mum", "dad", "aunt", "kid1", "kid2", "inlaw", "grandkid"].map((id) => person(id)),
  parentChild: [
    { parentId: "grandma", childId: "mum" },
    { parentId: "grandpa", childId: "mum" },
    { parentId: "grandma", childId: "aunt" },
    { parentId: "mum", childId: "kid1" },
    { parentId: "dad", childId: "kid1" },
    { parentId: "mum", childId: "kid2" },
    { parentId: "kid1", childId: "grandkid" },
    { parentId: "inlaw", childId: "grandkid" },
  ],
  partners: [
    { a: "grandma", b: "grandpa" },
    { a: "mum", b: "dad" },
    { a: "kid1", b: "inlaw" },
  ],
};

describe("delete a person (criterion 18)", () => {
  it("removes the person and their links, and no one else", () => {
    const after = deletePerson(family, "mum");
    expect(after.people.map((p) => p.id)).toEqual(family.people.map((p) => p.id).filter((id) => id !== "mum"));
    expect(after.parentChild.some((l) => l.parentId === "mum" || l.childId === "mum")).toBe(false);
    expect(after.partners.some((l) => l.a === "mum" || l.b === "mum")).toBe(false);
    expect(after.parentChild).toHaveLength(family.parentChild.length - 4);
    expect(linkCount(family, "mum")).toBe(5);
  });
});

describe("links", () => {
  it("adds and removes each kind of link", () => {
    const base: Tree = { people: [person("a"), person("b")], parentChild: [], partners: [] };
    expect(addLink(base, "a", "parent", "b").parentChild).toEqual([{ parentId: "b", childId: "a" }]);
    expect(addLink(base, "a", "child", "b").parentChild).toEqual([{ parentId: "a", childId: "b" }]);
    const partnered = addLink(base, "a", "partner", "b");
    expect(partnered.partners).toEqual([{ a: "a", b: "b" }]);
    expect(removeLink(partnered, "b", "partner", "a").partners).toEqual([]);
    expect(removeLink(addLink(base, "a", "child", "b"), "b", "parent", "a").parentChild).toEqual([]);
  });
});

describe("focus (criterion 27)", () => {
  it("shows the person's ancestors and descendants only", () => {
    expect([...focusSet(family, "kid1")].sort()).toEqual(["dad", "grandkid", "grandma", "grandpa", "kid1", "mum"]);
    expect([...focusSet(family, "grandpa")].sort()).toEqual(["grandkid", "grandpa", "kid1", "kid2", "mum"]);
  });

  it("collapsing a branch hides its descendants and the partners who married in", () => {
    expect([...hiddenByCollapse(family, ["mum"])].sort()).toEqual(["grandkid", "inlaw", "kid1", "kid2"]);
    expect([...hiddenByCollapse(family, [])]).toEqual([]);
  });
});

describe("search (criterion 26)", () => {
  const tree: Tree = {
    people: [person("a", "Zoë", "Brontë"), person("b", "Zoe", "Smith"), person("c", "Ada", "Lovelace")],
    parentChild: [],
    partners: [],
  };

  it("matches part of a name, ignoring case and accents", () => {
    expect(searchPeople(tree, "zoe").map((p) => p.id)).toEqual(["a", "b"]);
    expect(searchPeople(tree, "BRONTE").map((p) => p.id)).toEqual(["a"]);
    expect(searchPeople(tree, "ove").map((p) => p.id)).toEqual(["c"]);
    expect(searchPeople(tree, "nobody")).toEqual([]);
    expect(searchPeople(tree, "  ")).toEqual([]);
  });
});
