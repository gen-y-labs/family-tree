import { fullName, type Person, type Tree } from "./schema";

export function findPerson(tree: Tree, id: string): Person | undefined {
  return tree.people.find((p) => p.id === id);
}

export function parentIds(tree: Tree, id: string): string[] {
  return tree.parentChild.filter((l) => l.childId === id).map((l) => l.parentId);
}

export function childIds(tree: Tree, id: string): string[] {
  return tree.parentChild.filter((l) => l.parentId === id).map((l) => l.childId);
}

export function partnerIds(tree: Tree, id: string): string[] {
  return tree.partners.flatMap((l) => (l.a === id ? [l.b] : l.b === id ? [l.a] : []));
}

export function newPersonId(tree: Tree): string {
  let id: string;
  do {
    id = `p_${crypto.randomUUID().slice(0, 8)}`;
  } while (findPerson(tree, id));
  return id;
}

export function addPerson(tree: Tree, person: Person): Tree {
  return { ...tree, people: [...tree.people, person] };
}

export function updatePerson(tree: Tree, person: Person): Tree {
  return { ...tree, people: tree.people.map((p) => (p.id === person.id ? person : p)) };
}

export function linkCount(tree: Tree, id: string): number {
  return (
    tree.parentChild.filter((l) => l.parentId === id || l.childId === id).length +
    tree.partners.filter((l) => l.a === id || l.b === id).length
  );
}

export function deletePerson(tree: Tree, id: string): Tree {
  return {
    people: tree.people.filter((p) => p.id !== id),
    parentChild: tree.parentChild.filter((l) => l.parentId !== id && l.childId !== id),
    partners: tree.partners.filter((l) => l.a !== id && l.b !== id),
  };
}

export type Relation = "parent" | "partner" | "child";

export function addLink(tree: Tree, personId: string, relation: Relation, otherId: string): Tree {
  if (relation === "partner") return { ...tree, partners: [...tree.partners, { a: personId, b: otherId }] };
  const link = relation === "parent" ? { parentId: otherId, childId: personId } : { parentId: personId, childId: otherId };
  return { ...tree, parentChild: [...tree.parentChild, link] };
}

export function removeLink(tree: Tree, personId: string, relation: Relation, otherId: string): Tree {
  if (relation === "partner") {
    return {
      ...tree,
      partners: tree.partners.filter(
        (l) => !((l.a === personId && l.b === otherId) || (l.a === otherId && l.b === personId)),
      ),
    };
  }
  const [parentId, childId] = relation === "parent" ? [otherId, personId] : [personId, otherId];
  return { ...tree, parentChild: tree.parentChild.filter((l) => !(l.parentId === parentId && l.childId === childId)) };
}

export function linkSentence(personName: string, relation: Relation, otherName: string): string {
  if (relation === "parent") return `${otherName} is the parent of ${personName}`;
  if (relation === "child") return `${personName} is the parent of ${otherName}`;
  return `${personName} and ${otherName} are partners`;
}

function walk(start: string, next: (id: string) => string[]): Set<string> {
  const found = new Set<string>();
  const queue = [...next(start)];
  while (queue.length) {
    const id = queue.shift()!;
    if (found.has(id)) continue;
    found.add(id);
    queue.push(...next(id));
  }
  return found;
}

export function ancestors(tree: Tree, id: string): Set<string> {
  return walk(id, (x) => parentIds(tree, x));
}

export function descendants(tree: Tree, id: string): Set<string> {
  return walk(id, (x) => childIds(tree, x));
}

export function focusSet(tree: Tree, id: string): Set<string> {
  return new Set([id, ...ancestors(tree, id), ...descendants(tree, id)]);
}

// Partners who married into a hidden branch are hidden with it, unless they have a visible parent.
export function hiddenByCollapse(tree: Tree, collapsed: Iterable<string>): Set<string> {
  const hidden = new Set<string>();
  for (const id of collapsed) for (const d of descendants(tree, id)) hidden.add(d);
  for (const id of [...hidden]) {
    for (const partner of partnerIds(tree, id)) {
      if (hidden.has(partner)) continue;
      const parents = parentIds(tree, partner);
      if (parents.every((p) => hidden.has(p))) hidden.add(partner);
    }
  }
  return hidden;
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function searchPeople(tree: Tree, query: string): Person[] {
  const needle = fold(query.trim());
  if (!needle) return [];
  return tree.people.filter((p) => fold(fullName(p)).includes(needle));
}
