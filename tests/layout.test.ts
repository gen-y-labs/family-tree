import { describe, expect, it } from "vitest";
import { CARD_GAP, CARD_HEIGHT, CARD_WIDTH, layoutTree, type Layout } from "@/lib/layout";
import type { Tree } from "@/lib/schema";

const people = (...ids: string[]) => ids.map((id) => ({ id, givenName: id, familyName: "X", living: true }));
const pc = (parentId: string, childId: string) => ({ parentId, childId });

const card = (layout: Layout, id: string) => layout.cards.get(id)!;
const centreX = (layout: Layout, id: string) => card(layout, id).x + CARD_WIDTH / 2;
const linesTo = (layout: Layout, childId: string) => layout.lines.filter((l) => l.childId === childId);
// A line's bar is its level part, at bendY, from where it leaves its parents to above its child.
function sharedBars(layout: Layout): string[] {
  const bars = layout.lines.map((l) => ({
    set: [...l.parentIds].sort().join("+"),
    y: l.bendY,
    start: Math.min(l.from.x, l.to.x),
    end: Math.max(l.from.x, l.to.x),
  }));
  return bars.flatMap((a, i) =>
    bars
      .slice(i + 1)
      .filter((b) => b.set !== a.set && b.y === a.y && b.start <= a.end && a.start <= b.end)
      .map((b) => `${a.set} and ${b.set}`),
  );
}

const adjacent = (layout: Layout, a: string, b: string) =>
  card(layout, a).y === card(layout, b).y && Math.abs(card(layout, a).x - card(layout, b).x) === CARD_WIDTH + CARD_GAP;

describe("layoutTree", () => {
  it("places a child below its parent (criterion 16)", () => {
    const layout = layoutTree({ people: people("ada", "ben"), parentChild: [pc("ada", "ben")], partners: [] });
    expect(card(layout, "ben").y).toBeGreaterThan(card(layout, "ada").y + CARD_HEIGHT);
    expect(linesTo(layout, "ben")).toEqual([
      {
        childId: "ben",
        parentIds: ["ada"],
        from: { x: centreX(layout, "ada"), y: card(layout, "ada").y + CARD_HEIGHT },
        to: { x: centreX(layout, "ben"), y: card(layout, "ben").y },
        bendY: expect.any(Number),
      },
    ]);
  });

  it("puts partners side by side with shared children linked to both (criterion 17)", () => {
    const tree: Tree = {
      people: people("a", "b", "c", "d"),
      parentChild: [pc("a", "c"), pc("b", "c"), pc("a", "d"), pc("b", "d")],
      partners: [{ a: "a", b: "b" }],
    };
    const layout = layoutTree(tree);
    expect(adjacent(layout, "a", "b")).toBe(true);
    for (const child of ["c", "d"]) {
      const lines = linesTo(layout, child);
      expect(lines).toHaveLength(1);
      expect(lines[0].parentIds.sort()).toEqual(["a", "b"]);
      expect(lines[0].from.x).toBe((centreX(layout, "a") + centreX(layout, "b")) / 2);
      expect(card(layout, child).y).toBeGreaterThan(card(layout, "a").y);
    }
  });

  it("starts each child's line between its own parents when a person has two partners", () => {
    const tree: Tree = {
      people: people("p", "first", "second", "kid1", "kid2"),
      parentChild: [pc("p", "kid1"), pc("first", "kid1"), pc("p", "kid2"), pc("second", "kid2")],
      partners: [{ a: "p", b: "first" }, { a: "p", b: "second" }],
    };
    const layout = layoutTree(tree);
    expect(card(layout, "first").x).toBeGreaterThan(card(layout, "p").x);
    expect(card(layout, "second").x).toBeLessThan(card(layout, "p").x);
    expect(linesTo(layout, "kid1").map((l) => l.from.x)).toEqual([(centreX(layout, "p") + centreX(layout, "first")) / 2]);
    expect(linesTo(layout, "kid2").map((l) => l.from.x)).toEqual([(centreX(layout, "p") + centreX(layout, "second")) / 2]);
  });

  it("alternates three partners and draws the third partner's child from each parent's card", () => {
    const tree: Tree = {
      people: people("p", "first", "second", "third", "kid"),
      parentChild: [pc("p", "kid"), pc("third", "kid")],
      partners: [{ a: "p", b: "first" }, { a: "second", b: "p" }, { a: "p", b: "third" }],
    };
    const layout = layoutTree(tree);
    const xs = ["second", "p", "first", "third"].map((id) => card(layout, id).x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    const lines = linesTo(layout, "kid");
    expect(lines.map((l) => l.parentIds)).toEqual([["p"], ["third"]]);
    expect(lines.map((l) => l.from.x)).toEqual([centreX(layout, "p"), centreX(layout, "third")]);
    expect(lines.some((l) => l.from.x === centreX(layout, "first"))).toBe(false);
  });

  it("draws a line from each parent's card when the parents have no partner link", () => {
    const tree: Tree = { people: people("a", "b", "kid"), parentChild: [pc("a", "kid"), pc("b", "kid")], partners: [] };
    const layout = layoutTree(tree);
    expect(linesTo(layout, "kid").map((l) => l.from)).toEqual([
      { x: centreX(layout, "a"), y: card(layout, "a").y + CARD_HEIGHT },
      { x: centreX(layout, "b"), y: card(layout, "b").y + CARD_HEIGHT },
    ]);
  });

  it("never lets two parent sets share a bar, whatever order the children were added in (criterion 17)", () => {
    const twoPartners = (kids: [string, string][]): Tree => ({
      people: people("sam", "first", "second", ...kids.map(([kid]) => kid)),
      parentChild: kids.flatMap(([kid, other]) => [pc("sam", kid), pc(other, kid)]),
      partners: [{ a: "sam", b: "first" }, { a: "sam", b: "second" }],
    });
    const trees: Tree[] = [
      twoPartners([["ofSecond", "second"], ["ofFirst", "first"]]),
      twoPartners([["ofFirst", "first"], ["ofSecond", "second"]]),
      {
        people: people("sam", "first", "second", "third", "k1", "k2", "k3"),
        parentChild: [pc("sam", "k3"), pc("third", "k3"), pc("sam", "k2"), pc("second", "k2"), pc("sam", "k1"), pc("first", "k1")],
        partners: [{ a: "sam", b: "first" }, { a: "sam", b: "second" }, { a: "sam", b: "third" }],
      },
      {
        people: people("a", "b", "c", "k1", "k2", "k3"),
        parentChild: [pc("a", "k1"), pc("c", "k1"), pc("a", "k2"), pc("b", "k2"), pc("b", "k3"), pc("c", "k3")],
        partners: [],
      },
    ];
    for (const tree of trees) {
      const layout = layoutTree(tree);
      expect(sharedBars(layout)).toEqual([]);
      for (const line of layout.lines) {
        expect(line.bendY).toBeLessThan(line.to.y);
        expect(line.bendY).toBeGreaterThan(Math.max(...line.parentIds.map((id) => card(layout, id).y)) + CARD_HEIGHT);
      }
    }
  });

  it("keeps a chain of partners in chain order", () => {
    const tree: Tree = {
      people: people("a", "b", "c", "d"),
      parentChild: [],
      partners: [{ a: "a", b: "b" }, { a: "b", b: "c" }, { a: "c", b: "d" }],
    };
    const layout = layoutTree(tree);
    expect(adjacent(layout, "a", "b") && adjacent(layout, "b", "c") && adjacent(layout, "c", "d")).toBe(true);
  });

  it("lays out only the visible people", () => {
    const tree: Tree = { people: people("a", "b"), parentChild: [pc("a", "b")], partners: [] };
    const layout = layoutTree(tree, new Set(["a"]));
    expect([...layout.cards.keys()]).toEqual(["a"]);
    expect(layout.lines).toEqual([]);
  });

  it("lays out a 300-person tree quickly", () => {
    const ids = Array.from({ length: 300 }, (_, i) => `p${i}`);
    const tree: Tree = {
      people: people(...ids),
      parentChild: ids.slice(2).map((id, i) => pc(ids[Math.floor(i / 2)], id)),
      partners: [],
    };
    const start = performance.now();
    layoutTree(tree);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
