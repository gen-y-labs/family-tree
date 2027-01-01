import { Graph, layout } from "@dagrejs/dagre";
import type { Tree } from "./schema";

export const CARD_WIDTH = 200;
export const CARD_HEIGHT = 64;
export const CARD_GAP = 16;
const BOX_GAP = 48;
const RANK_GAP = 96;

export type Point = { x: number; y: number };
export type Box = { id: string; memberIds: string[]; x: number; y: number; width: number; height: number };
// A line from parents more than one row above the child first runs along a bar at via.y, under its parents,
// then down at via.x to its bar at bendY.
export type Line = { childId: string; parentIds: string[]; from: Point; to: Point; bendY: number; via?: Point };
type Route = Omit<Line, "bendY" | "via"> & { viaX?: number };
export type Layout = {
  boxes: Box[];
  cards: Map<string, Point>;
  lines: Line[];
  top: Point;
};

const setOf = (line: Route) => [...line.parentIds].sort().join(",");

// In each gap between rows, the bars of parent sets that would touch or overlap sit at different heights,
// so a bar never joins one parent set's line to another set's child.
function setBends(lines: Route[], rowUnder: (y: number) => number): Line[] {
  const bars = new Map<string, { rowY: number; start: number; end: number; lane: number }>();
  const arrival = (line: Route) => `${line.to.y}:${setOf(line)}`;
  const departure = (line: Route) => `${rowUnder(line.from.y)}:${setOf(line)}`;
  const addBar = (key: string, rowY: number, xs: number[]) => {
    const bar = bars.get(key) ?? { rowY, start: xs[0], end: xs[0], lane: 0 };
    bar.start = Math.min(bar.start, ...xs);
    bar.end = Math.max(bar.end, ...xs);
    bars.set(key, bar);
  };
  for (const line of lines) {
    if (line.viaX === undefined) {
      addBar(arrival(line), line.to.y, [line.from.x, line.to.x]);
    } else {
      addBar(departure(line), rowUnder(line.from.y), [line.from.x, line.viaX]);
      addBar(arrival(line), line.to.y, [line.viaX, line.to.x]);
    }
  }
  const laneCount = new Map<number, number>();
  for (const rowY of new Set([...bars.values()].map((bar) => bar.rowY))) {
    const laneEnds: number[] = [];
    for (const bar of [...bars.values()].filter((b) => b.rowY === rowY).sort((a, b) => a.start - b.start)) {
      const free = laneEnds.findIndex((end) => end + CARD_GAP < bar.start);
      bar.lane = free === -1 ? laneEnds.length : free;
      laneEnds[bar.lane] = bar.end;
    }
    laneCount.set(rowY, laneEnds.length);
  }
  const barY = (key: string) => {
    const { rowY, lane } = bars.get(key)!;
    return rowY - (RANK_GAP * (lane + 1)) / (laneCount.get(rowY)! + 1);
  };
  return lines.map(({ viaX, ...line }) => ({
    ...line,
    bendY: barY(arrival(line)),
    ...(viaX === undefined ? {} : { via: { x: viaX, y: barY(departure(line)) } }),
  }));
}

// A child's line that would run down the same x as another parent set's drop into the same gap moves aside,
// toward its own parents, so the two never read as one line from the wrong parent into the child.
function moveOffDrops(lines: Route[], rowUnder: (y: number) => number): Route[] {
  return lines.map((line) => {
    const onDrop = lines.some(
      (other) =>
        rowUnder(other.from.y) === line.to.y &&
        other.from.x === line.to.x &&
        other.childId !== line.childId &&
        setOf(other) !== setOf(line),
    );
    if (!onDrop) return line;
    return { ...line, to: { ...line.to, x: line.to.x + (Math.sign(line.from.x - line.to.x) || 1) * CARD_GAP } };
  });
}

// A line that skips a row runs down in a gap clear of every box in the rows it spans and of every other such
// line beside it, so it never crosses a card or runs along another parent set's line. It takes the free x
// nearest its child. Lines from one parent set into one row share it.
function routeLongLines(lines: Route[], boxes: Box[], rowUnder: (y: number) => number): Route[] {
  const runs = new Map<string, { x: number; top: number; bottom: number }>();
  return lines.map((line) => {
    if (line.to.y <= rowUnder(line.from.y)) return line;
    const key = `${line.to.y}:${setOf(line)}`;
    if (!runs.has(key)) {
      const [top, bottom] = [line.from.y, line.to.y];
      const blocked = [
        ...boxes.filter((b) => b.y <= bottom && b.y + b.height >= top).map((b) => [b.x - CARD_GAP, b.x + b.width + CARD_GAP]),
        ...[...runs.values()].filter((r) => r.top < bottom && top < r.bottom).map((r) => [r.x - CARD_GAP, r.x + CARD_GAP]),
      ];
      const free = [line.to.x, ...blocked.flat()].filter((x) => blocked.every(([lo, hi]) => x <= lo || x >= hi));
      const x = free.reduce((best, x) => (Math.abs(x - line.to.x) < Math.abs(best - line.to.x) ? x : best));
      runs.set(key, { x, top, bottom });
    }
    return { ...line, viaX: runs.get(key)!.x };
  });
}

function partnerGroups(ids: string[], partners: Tree["partners"]): string[][] {
  const root = new Map(ids.map((id) => [id, id]));
  const find = (id: string): string => {
    while (root.get(id) !== id) id = root.get(id)!;
    return id;
  };
  for (const { a, b } of partners) root.set(find(a), find(b));
  const groups = new Map<string, string[]>();
  for (const id of ids) groups.set(find(id), [...(groups.get(find(id)) ?? []), id]);
  return [...groups.values()];
}

function chainOrder(members: string[], links: Tree["partners"]): string[] {
  const next = (id: string) => links.flatMap((l) => (l.a === id ? [l.b] : l.b === id ? [l.a] : []));
  const order = [members.find((id) => next(id).length === 1)!];
  while (order.length < members.length) {
    order.push(next(order[order.length - 1]).find((id) => !order.includes(id))!);
  }
  return order;
}

// The person with the most partners sits in the middle; partners go right, left, right... in link order.
function alternatingOrder(members: string[], links: Tree["partners"]): string[] {
  const partnersOf = (id: string) => links.flatMap((l) => (l.a === id ? [l.b] : l.b === id ? [l.a] : []));
  const centre = members.reduce((best, id) => (partnersOf(id).length > partnersOf(best).length ? id : best));
  const left: string[] = [];
  const right: string[] = [];
  partnersOf(centre).forEach((id, i) => (i % 2 === 0 ? right : left).push(id));
  const placed = [...left.reverse(), centre, ...right];
  return [...placed, ...members.filter((id) => !placed.includes(id))];
}

function orderMembers(members: string[], partners: Tree["partners"]): string[] {
  if (members.length === 1) return members;
  const inside = new Set(members);
  const links = partners.filter((l) => inside.has(l.a) && inside.has(l.b));
  const degree = (id: string) => links.filter((l) => l.a === id || l.b === id).length;
  const isLongChain = members.length > 3 && links.length === members.length - 1 && members.every((id) => degree(id) <= 2);
  return isLongChain ? chainOrder(members, links) : alternatingOrder(members, links);
}

export function layoutTree(tree: Tree, visible?: Set<string>): Layout {
  const shown = (id: string) => !visible || visible.has(id);
  const ids = tree.people.map((p) => p.id).filter(shown);
  const partners = tree.partners.filter((l) => shown(l.a) && shown(l.b));
  const parentChild = tree.parentChild.filter((l) => shown(l.parentId) && shown(l.childId));

  const groups = partnerGroups(ids, partners).map((members) => orderMembers(members, partners));
  const boxOf = new Map<string, string>();
  groups.forEach((members, i) => members.forEach((id) => boxOf.set(id, `box${i}`)));

  const graph = new Graph();
  graph.setGraph({ rankdir: "TB", nodesep: BOX_GAP, ranksep: RANK_GAP });
  graph.setDefaultEdgeLabel(() => ({}));
  groups.forEach((members, i) => {
    graph.setNode(`box${i}`, { width: members.length * (CARD_WIDTH + CARD_GAP) - CARD_GAP, height: CARD_HEIGHT });
  });
  for (const { parentId, childId } of parentChild) {
    const from = boxOf.get(parentId)!;
    const to = boxOf.get(childId)!;
    if (from !== to) graph.setEdge(from, to);
  }
  layout(graph);

  const cards = new Map<string, Point>();
  const boxes: Box[] = groups.map((memberIds, i) => {
    const node = graph.node(`box${i}`);
    const box = {
      id: `box${i}`,
      memberIds,
      x: node.x - node.width / 2,
      y: node.y - node.height / 2,
      width: node.width,
      height: node.height,
    };
    memberIds.forEach((id, j) => cards.set(id, { x: box.x + j * (CARD_WIDTH + CARD_GAP), y: box.y }));
    return box;
  });

  const lines: Route[] = [];
  for (const childId of ids) {
    const parents = parentChild.filter((l) => l.childId === childId).map((l) => l.parentId);
    if (!parents.length) continue;
    const child = cards.get(childId)!;
    const to = { x: child.x + CARD_WIDTH / 2, y: child.y };
    const [p, q] = parents;
    const sideBySide =
      parents.length === 2 &&
      boxOf.get(p) === boxOf.get(q) &&
      Math.abs(cards.get(p)!.x - cards.get(q)!.x) === CARD_WIDTH + CARD_GAP;
    if (sideBySide) {
      const x = (cards.get(p)!.x + cards.get(q)!.x) / 2 + CARD_WIDTH / 2;
      lines.push({ childId, parentIds: parents, from: { x, y: cards.get(p)!.y + CARD_HEIGHT / 2 }, to });
      continue;
    }
    for (const parentId of parents) {
      const card = cards.get(parentId)!;
      lines.push({ childId, parentIds: [parentId], from: { x: card.x + CARD_WIDTH / 2, y: card.y + CARD_HEIGHT }, to });
    }
  }

  const rows = [...new Set(boxes.map((b) => b.y))].sort((a, b) => a - b);
  const rowUnder = (y: number) => rows.find((rowY) => rowY > y) ?? Infinity;
  const routed = routeLongLines(moveOffDrops(lines, rowUnder), boxes, rowUnder);

  const topY = Math.min(...boxes.map((b) => b.y));
  const topRow = boxes.filter((b) => b.y === topY);
  const left = Math.min(...topRow.map((b) => b.x));
  const right = Math.max(...topRow.map((b) => b.x + b.width));
  return { boxes, cards, lines: setBends(routed, rowUnder), top: boxes.length ? { x: (left + right) / 2, y: topY } : { x: 0, y: 0 } };
}
