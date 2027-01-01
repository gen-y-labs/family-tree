import { describe, expect, it } from "vitest";
import { CARD_GAP, CARD_HEIGHT, CARD_WIDTH, layoutTree, type Layout, type Line } from "@/lib/layout";
import type { Tree } from "@/lib/schema";

const people = (...ids: string[]) => ids.map((id) => ({ id, givenName: id, familyName: "X", living: true }));
const pc = (parentId: string, childId: string) => ({ parentId, childId });

const card = (layout: Layout, id: string) => layout.cards.get(id)!;
const centreX = (layout: Layout, id: string) => card(layout, id).x + CARD_WIDTH / 2;
const linesTo = (layout: Layout, childId: string) => layout.lines.filter((l) => l.childId === childId);
// A line runs down from its parents, along its bar at bendY, then down into its child.
function segments(line: Line) {
  return [
    { level: false, at: line.from.x, from: line.from.y, to: line.bendY },
    { level: true, at: line.bendY, from: line.from.x, to: line.to.x },
    { level: false, at: line.to.x, from: line.bendY, to: line.to.y },
  ].map(({ level, at, from, to }) => ({ level, at, start: Math.min(from, to), end: Math.max(from, to) }));
}

// Lines to the same child may meet. Any other two parent sets' lines that run along each other would
// read as one line from the wrong parents.
function sharedSegments(layout: Layout): string[] {
  const setOf = (line: Line) => [...line.parentIds].sort().join("+");
  return layout.lines.flatMap((a, i) =>
    layout.lines
      .slice(i + 1)
      .filter((b) => setOf(a) !== setOf(b) && a.childId !== b.childId)
      .filter((b) =>
        segments(a).some((s) =>
          segments(b).some((t) => s.level === t.level && s.at === t.at && s.start <= t.end && t.start <= s.end),
        ),
      )
      .map((b) => `${setOf(a)} to ${a.childId} and ${setOf(b)} to ${b.childId}`),
  );
}

// mulberry32, so every run checks the same trees.
function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Three generations. Each person gets up to two partners and up to three children, half of them with
// only that parent. The links are shuffled because the order they were added in changes the layout.
function randomTree(random: () => number): Tree {
  const tree: Tree = { people: [], parentChild: [], partners: [] };
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  const addPerson = () => {
    const id = `p${tree.people.length}`;
    tree.people.push(...people(id));
    return id;
  };
  let generation = [addPerson()];
  for (let depth = 0; depth < 3; depth++) {
    const children: string[] = [];
    for (const person of generation) {
      const partners = Array.from({ length: upTo(2) }, addPerson);
      partners.forEach((b) => tree.partners.push({ a: person, b }));
      for (let n = upTo(3); n > 0; n--) {
        const child = addPerson();
        tree.parentChild.push(pc(person, child));
        if (partners.length && random() < 0.5) tree.parentChild.push(pc(partners[upTo(partners.length - 1)], child));
        children.push(child);
      }
    }
    generation = children.slice(0, 4);
  }
  for (const list of [tree.people, tree.parentChild, tree.partners] as unknown[][]) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = upTo(i);
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  return tree;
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

  it("never lets two parent sets share a line, whatever order the children were added in (criterion 17)", () => {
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
      {
        people: people("p0", "p1", "p2", "p3", "p4", "p5", "p6"),
        parentChild: [pc("p0", "p3"), pc("p1", "p4"), pc("p0", "p5")],
        partners: [{ a: "p0", b: "p1" }, { a: "p0", b: "p2" }, { a: "p3", b: "p6" }],
      },
    ];
    for (const tree of trees) {
      const layout = layoutTree(tree);
      expect(sharedSegments(layout)).toEqual([]);
      for (const line of layout.lines) {
        expect(line.bendY).toBeLessThan(line.to.y);
        expect(line.bendY).toBeGreaterThan(Math.max(...line.parentIds.map((id) => card(layout, id).y)) + CARD_HEIGHT);
      }
    }
  });

  it("never lets two parent sets share a line in 400 random trees (criterion 17)", () => {
    const random = seededRandom(1);
    for (let i = 0; i < 400; i++) {
      const tree = randomTree(random);
      const layout = layoutTree(tree);
      expect(sharedSegments(layout), JSON.stringify(tree)).toEqual([]);
      for (const line of layout.lines) expect(Math.abs(line.to.x - centreX(layout, line.childId))).toBeLessThan(CARD_WIDTH / 2);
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
