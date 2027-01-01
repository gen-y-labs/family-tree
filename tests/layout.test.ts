import { describe, expect, it } from "vitest";
import { CARD_GAP, CARD_HEIGHT, CARD_WIDTH, layoutTree, type Layout, type Line } from "@/lib/layout";
import type { Tree } from "@/lib/schema";

const people = (...ids: string[]) => ids.map((id) => ({ id, givenName: id, familyName: "X", living: true }));
const pc = (parentId: string, childId: string) => ({ parentId, childId });

const card = (layout: Layout, id: string) => layout.cards.get(id)!;
const centreX = (layout: Layout, id: string) => card(layout, id).x + CARD_WIDTH / 2;
const linesTo = (layout: Layout, childId: string) => layout.lines.filter((l) => l.childId === childId);
// A line runs down from its parents, along its bar at bendY, then down into its child. A line from parents
// more than one row up first runs along a bar at via.y and down at via.x.
function segments(line: Line) {
  const corners = [
    line.from,
    ...(line.via ? [{ x: line.from.x, y: line.via.y }, line.via, { x: line.via.x, y: line.bendY }] : [{ x: line.from.x, y: line.bendY }]),
    { x: line.to.x, y: line.bendY },
    line.to,
  ];
  return corners.slice(1).map((end, i) => {
    const start = corners[i];
    const level = start.y === end.y;
    const [a, b] = level ? [start.x, end.x] : [start.y, end.y];
    return { level, at: level ? start.y : start.x, start: Math.min(a, b), end: Math.max(a, b) };
  });
}
type Segment = ReturnType<typeof segments>[number];

// Two segments meet when they run along each other, or when one ends on the other. A plain crossing is fine.
function meet(s: Segment, t: Segment): boolean {
  if (s.level === t.level) return s.at === t.at && s.start <= t.end && t.start <= s.end;
  const endsOn = (u: Segment, v: Segment) => (u.start === v.at || u.end === v.at) && v.start <= u.at && u.at <= v.end;
  return endsOn(s, t) || endsOn(t, s);
}

// Lines to the same child may meet. Any other two parent sets' lines that meet would read as one line from
// the wrong parents. Segments are compared over their whole length, however many rows a line spans.
function sharedSegments(layout: Layout): string[] {
  const setOf = (line: Line) => [...line.parentIds].sort().join("+");
  return layout.lines.flatMap((a, i) =>
    layout.lines
      .slice(i + 1)
      .filter((b) => setOf(a) !== setOf(b) && a.childId !== b.childId)
      .filter((b) => segments(a).some((s) => segments(b).some((t) => meet(s, t))))
      .map((b) => `${setOf(a)} to ${a.childId} and ${setOf(b)} to ${b.childId}`),
  );
}

function crossedCards(layout: Layout): string[] {
  return layout.lines.flatMap((line) =>
    [...layout.cards].flatMap(([id, { x, y }]) =>
      segments(line).some(({ level, at, start, end }) =>
        level
          ? y < at && at < y + CARD_HEIGHT && start < x + CARD_WIDTH && x < end
          : x < at && at < x + CARD_WIDTH && start < y + CARD_HEIGHT && y < end,
      )
        ? [`${line.parentIds.join("+")} to ${line.childId} crosses ${id}`]
        : [],
    ),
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

// Two families of three generations. Each person gets up to two partners and up to three children, half of
// them with only that parent. Then up to three people of one family have children with people of the other,
// often of another generation, like Dad's brother with Mum's niece. They become partners only when neither has
// a partner or a child yet. Otherwise partners could put a parent and child in one box, or a couple below their
// own child. The links are shuffled because the order they were added in changes the layout.
function randomTree(random: () => number): Tree {
  const tree: Tree = { people: [], parentChild: [], partners: [] };
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  const pick = <T,>(list: T[]) => list[upTo(list.length - 1)];
  const addPerson = () => {
    const id = `p${tree.people.length}`;
    tree.people.push(...people(id));
    return id;
  };
  const addFamily = () => {
    const members: string[] = [];
    let generation = [addPerson()];
    for (let depth = 0; depth < 3; depth++) {
      const children: string[] = [];
      for (const person of generation) {
        const partners = Array.from({ length: upTo(2) }, addPerson);
        partners.forEach((b) => tree.partners.push({ a: person, b }));
        members.push(person, ...partners);
        for (let n = upTo(3); n > 0; n--) {
          const child = addPerson();
          tree.parentChild.push(pc(person, child));
          if (partners.length && random() < 0.5) tree.parentChild.push(pc(partners[upTo(partners.length - 1)], child));
          children.push(child);
        }
      }
      generation = children.slice(0, 4);
    }
    return [...members, ...generation];
  };
  const [first, second] = [addFamily(), addFamily()];
  for (let n = upTo(3); n > 0; n--) {
    const [a, b] = [pick(first), pick(second)];
    const alone = (id: string) =>
      tree.partners.every((l) => l.a !== id && l.b !== id) && tree.parentChild.every((l) => l.parentId !== id);
    if (alone(a) && alone(b) && random() < 0.7) tree.partners.push({ a, b });
    for (let kids = upTo(2); kids > 0; kids--) {
      const child = addPerson();
      tree.parentChild.push(pc(a, child), pc(b, child));
    }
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

  it("keeps each child's lines to its own parents when a couple spans generations (criterion 17)", () => {
    const links = (text: string) => text.split(" ").map((link) => link.split(/[>=]/));
    const family = (ids: string, parents: string, partners: string): Tree => ({
      people: people(...ids.split(" ")),
      parentChild: links(parents).map(([parent, child]) => pc(parent, child)),
      partners: links(partners).map(([a, b]) => ({ a, b })),
    });
    // Dad's brother Bro partners Mum's niece. Mum sits two rows under her parents PB and MB, with her
    // sister's couple in the row between. This add order drew Mum's line on top of the sister's.
    const inLaws = family(
      "K1 MA Niece K3 MB MumSis MumSisH Dad Bro PA Mum PB K4 K2",
      "MB>Mum PB>MumSis MA>Bro Bro>K3 MA>Dad PA>Bro Bro>K4 MumSisH>Niece Mum>K1 Dad>K2 Niece>K3 Dad>K1 Niece>K4 Mum>K2 PB>Mum MumSis>Niece PA>Dad MB>MumSis",
      "PA=MA Dad=Mum MumSis=MumSisH Bro=Niece PB=MB",
    );
    // Uncle has a child with Dad's daughter, with and without a partner link. The line that skips a row
    // ran through Dad's card.
    const uncle = (partners: string) =>
      family("Gran Gramps Dad Uncle Girl Kid", "Gran>Dad Gramps>Dad Gran>Uncle Gramps>Uncle Dad>Girl Uncle>Kid Girl>Kid", partners);
    // p19, child of p2 and p18, sits two rows under p2, directly below p2's other child p6. p6's drop to
    // p15 and p14 ran straight into p19's line.
    const halfSibling = family(
      "p14 p20 p2 p18 p19 p15 p3 p5 p0 p9 p4 p6",
      "p18>p20 p3>p9 p15>p20 p0>p3 p2>p5 p2>p6 p6>p14 p0>p2 p18>p19 p0>p4 p2>p19 p6>p15",
      "p9=p18",
    );
    const random = seededRandom(2);
    const shuffled = (tree: Tree): Tree => {
      const order = <T,>(list: T[]) => list.map((item) => ({ item, key: random() })).sort((a, b) => a.key - b.key).map(({ item }) => item);
      return { people: order(tree.people), parentChild: order(tree.parentChild), partners: order(tree.partners) };
    };
    const trees = [inLaws, uncle("Gran=Gramps Uncle=Girl"), uncle("Gran=Gramps"), halfSibling];
    for (const tree of [...trees, ...trees.flatMap((t) => Array.from({ length: 100 }, () => shuffled(t)))]) {
      const layout = layoutTree(tree);
      expect(sharedSegments(layout), JSON.stringify(tree)).toEqual([]);
      expect(crossedCards(layout), JSON.stringify(tree)).toEqual([]);
      for (const line of layout.lines) expect(Math.abs(line.to.x - centreX(layout, line.childId))).toBeLessThan(CARD_WIDTH / 2);
    }
    const mum = linesTo(layoutTree(inLaws), "Mum");
    expect(mum.map((l) => l.parentIds.sort())).toEqual([["MB", "PB"]]);
    expect(mum[0].via).toBeDefined();
  });

  it("never lets two parent sets share a line or cross a card in 400 random trees (criterion 17)", () => {
    const random = seededRandom(1);
    let longLines = 0;
    for (let i = 0; i < 400; i++) {
      const tree = randomTree(random);
      const layout = layoutTree(tree);
      expect(sharedSegments(layout), JSON.stringify(tree)).toEqual([]);
      expect(crossedCards(layout), JSON.stringify(tree)).toEqual([]);
      for (const line of layout.lines) expect(Math.abs(line.to.x - centreX(layout, line.childId))).toBeLessThan(CARD_WIDTH / 2);
      longLines += layout.lines.filter((l) => l.via).length;
    }
    expect(longLines).toBeGreaterThan(100);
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
