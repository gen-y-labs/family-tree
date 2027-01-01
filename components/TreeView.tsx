"use client";

import "@xyflow/react/dist/style.css";
import { ReactFlow, ReactFlowProvider, useReactFlow, ViewportPortal, type Node, type NodeProps } from "@xyflow/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { lifeYears } from "@/lib/dates";
import { CARD_GAP, CARD_HEIGHT, CARD_WIDTH, layoutTree } from "@/lib/layout";
import { SAVED, sendSave } from "@/lib/save";
import { fullName, validateTree, type Person, type Tree } from "@/lib/schema";
import {
  addLink,
  addPerson,
  childIds,
  deletePerson,
  findPerson,
  focusSet,
  hiddenByCollapse,
  linkCount,
  linkSentence,
  newPersonId,
  parentIds,
  partnerIds,
  removeLink,
  updatePerson,
  type Relation,
} from "@/lib/tree";
import ConfirmDialog from "./ConfirmDialog";
import PersonForm, { type FormHandle, type NewPerson } from "./PersonForm";
import PersonPanel, { AddRelative } from "./PersonPanel";
import Toolbar from "./Toolbar";

const OPENING_ZOOM = 1;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2;
const TOP_MARGIN = 32;
const STALE_TREE =
  "Not saved yet. The tree changed since you opened it. Load the latest, then save again. Your typing is kept.";

type Sheet =
  | { view: "details"; personId: string }
  | { view: "edit"; person: Person }
  | { view: "new" }
  | { view: "add"; person: Person; relation: Relation };

type Confirm = { message: string; confirmLabel: string; cancelLabel?: string; onConfirm: () => void };

type Props = { initialTree: Tree; initialBaseSha: string; isAdmin: boolean };

type Member = { id: string; name: string; years: string; hasChildren: boolean };
type BoxData = { members: Member[] };

type TreeContextValue = {
  collapsed: Set<string>;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
};
const TreeContext = createContext<TreeContextValue | null>(null);

function visibleSet(tree: Tree, focusId: string | null, collapsed: Set<string>): Set<string> {
  const hidden = hiddenByCollapse(tree, collapsed);
  const base = focusId ? focusSet(tree, focusId) : tree.people.map((p) => p.id);
  return new Set([...base].filter((id) => !hidden.has(id)));
}

// Cards take their text from node data, not from the tree in context: React Flow swaps in new nodes
// one render late, and a card for a person who was just deleted must still render.
function PersonCard({ member: { id, name, years, hasChildren } }: { member: Member }) {
  const { collapsed, selectedId, onOpen, onToggle } = useContext(TreeContext)!;
  const isCollapsed = collapsed.has(id);
  return (
    <div className={`card${selectedId === id ? " selected" : ""}`} style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}>
      <button
        type="button"
        className="person"
        data-person-id={id}
        aria-label={years ? `${name}, ${years}` : name}
        onClick={() => onOpen(id)}
      >
        <span className="name">{name}</span>
        <span className="years">{years}</span>
      </button>
      {hasChildren && (
        <button
          type="button"
          className="collapse"
          aria-label={`${isCollapsed ? "Show" : "Hide"} ${name}'s descendants`}
          aria-expanded={!isCollapsed}
          onClick={() => onToggle(id)}
        >
          {isCollapsed ? "+" : "-"}
        </button>
      )}
    </div>
  );
}

function BoxNode({ data }: NodeProps<Node<BoxData>>) {
  return (
    <div className="box" style={{ gap: CARD_GAP }}>
      {data.members.map((member) => (
        <PersonCard key={member.id} member={member} />
      ))}
    </div>
  );
}

const nodeTypes = { box: BoxNode };

// A card off screen is not drawn, and a new-person form has no card, so focus falls back to "Add person".
function focusCard(id: string | null) {
  requestAnimationFrame(() => {
    const card = id ? document.querySelector<HTMLElement>(`[data-person-id="${id}"]`) : null;
    (card ?? document.getElementById("add-person"))?.focus();
  });
}

export default function TreeView(props: Props) {
  return (
    <ReactFlowProvider>
      <TreeScreen {...props} />
    </ReactFlowProvider>
  );
}

function TreeScreen({ initialTree, initialBaseSha, isAdmin }: Props) {
  const flow = useReactFlow();
  const [tree, setTree] = useState(initialTree);
  const [baseSha, setBaseSha] = useState(initialBaseSha);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // Keys the sheet body, so a form opened over a form starts fresh even when both are "Add person".
  const [sheetCount, setSheetCount] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState("");
  const [alert, setAlert] = useState("");
  const [stale, setStale] = useState<{ data: Tree; baseSha: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  // While a save runs, the panel stays as it is, because the save's result decides what shows next.
  const savingRef = useRef(false);
  const formRef = useRef<FormHandle>(null);
  const dirtyRef = useRef(false);
  const closingRef = useRef(false);
  const historyEntryRef = useRef(false);
  const returnFocusRef = useRef<string | null>(null);
  // One ID per add form, so a retry after a save that committed but timed out edits that person, not a copy.
  const newIdRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(() => visibleSet(tree, focusId, collapsed), [tree, focusId, collapsed]);
  const layout = useMemo(() => layoutTree(tree, visible), [tree, visible]);
  const nodes = useMemo<Node<BoxData>[]>(
    () =>
      layout.boxes.map((box) => ({
        id: box.id,
        type: "box",
        position: { x: box.x, y: box.y },
        width: box.width,
        height: box.height,
        data: {
          members: box.memberIds.map((id) => {
            const person = findPerson(tree, id)!;
            return { id, name: fullName(person), years: lifeYears(person), hasChildren: childIds(tree, id).length > 0 };
          }),
        },
        draggable: false,
        selectable: false,
        focusable: false,
      })),
    [layout, tree],
  );

  const showTop = useCallback(() => {
    const width = canvasRef.current?.clientWidth ?? window.innerWidth;
    flow.setViewport({
      x: width / 2 - layout.top.x * OPENING_ZOOM,
      y: TOP_MARGIN - layout.top.y * OPENING_ZOOM,
      zoom: OPENING_ZOOM,
    });
  }, [flow, layout]);

  const selectedId = sheet?.view === "details" ? sheet.personId : null;

  const showSheet = useCallback((next: Sheet) => {
    if (savingRef.current) return;
    if (!historyEntryRef.current) {
      window.history.pushState({ familySheet: true }, "");
      historyEntryRef.current = true;
    }
    if (next.view === "details") returnFocusRef.current = next.personId;
    if (next.view === "new") returnFocusRef.current = null;
    newIdRef.current = null;
    setStatus("");
    setSheet(next);
    setSheetCount((count) => count + 1);
  }, []);

  // Opening a sheet adds a history entry, so Back closes it instead of leaving the app.
  const closeSheet = useCallback(() => {
    if (savingRef.current) return;
    closingRef.current = true;
    window.history.back();
  }, []);

  const askToDiscard = useCallback((discard: () => void) => {
    if (savingRef.current) return;
    setConfirm({
      message: "Discard your changes?",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      onConfirm: () => {
        setConfirm(null);
        dirtyRef.current = false;
        discard();
      },
    });
  }, []);

  // On wide screens the tree stays usable while a form is open, so a card or "Add person" can replace it.
  const openSheet = useCallback(
    (next: Sheet) => {
      if (dirtyRef.current) askToDiscard(() => showSheet(next));
      else showSheet(next);
    },
    [askToDiscard, showSheet],
  );

  const requestClose = useCallback(() => {
    if (dirtyRef.current) askToDiscard(closeSheet);
    else closeSheet();
  }, [askToDiscard, closeSheet]);

  useEffect(() => {
    function onPopState() {
      if (!closingRef.current && (dirtyRef.current || savingRef.current)) {
        window.history.pushState({ familySheet: true }, "");
        askToDiscard(closeSheet);
        return;
      }
      if (!historyEntryRef.current) return;
      closingRef.current = false;
      historyEntryRef.current = false;
      dirtyRef.current = false;
      setSheet(null);
      setConfirm(null);
      setStale(null);
      setAlert("");
      focusCard(returnFocusRef.current);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [askToDiscard, closeSheet]);

  const sheetOpen = sheet !== null;
  useEffect(() => {
    if (!sheetOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !confirm) requestClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen, confirm, requestClose]);

  const sheetKey = sheet ? `${sheet.view}:${"personId" in sheet ? sheet.personId : "person" in sheet ? sheet.person.id : ""}` : "";
  useEffect(() => {
    if (sheetKey) document.getElementById("sheet-heading")?.focus();
  }, [sheetKey]);

  const onDirtyChange = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
  }, []);

  async function commit(next: Tree, afterSave: () => void) {
    if (savingRef.current) return;
    const checked = validateTree(next);
    if (!checked.ok) {
      setStatus("");
      setAlert(checked.message);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setAlert("");
    setStale(null);
    setStatus("Saving...");
    const outcome = await sendSave("tree", baseSha, checked.data);
    savingRef.current = false;
    setSaving(false);
    if (outcome.kind === "saved") {
      setTree(checked.data);
      setBaseSha(outcome.baseSha);
      setStatus(SAVED);
      dirtyRef.current = false;
      afterSave();
      return;
    }
    setStatus("");
    if (outcome.kind === "stale") {
      setStale({ data: outcome.data, baseSha: outcome.baseSha });
      setAlert(STALE_TREE);
    } else {
      setAlert(outcome.message);
    }
  }

  function loadLatest() {
    if (!stale) return;
    setTree(stale.data);
    setBaseSha(stale.baseSha);
    setStale(null);
    setAlert("");
    setStatus(formRef.current?.mergeLatest(stale.data) ?? "");
    if (focusId && !findPerson(stale.data, focusId)) setFocusId(null);
    if (sheet?.view === "details" && !findPerson(stale.data, sheet.personId)) closeSheet();
  }

  // Measures the canvas, because React Flow learns of a resize only after the browser lays out the page.
  function centreOn(id: string, layoutNow = layout) {
    const card = layoutNow.cards.get(id);
    const canvas = canvasRef.current;
    if (!card || !canvas) return;
    const zoom = Math.max(flow.getZoom(), OPENING_ZOOM);
    flow.setViewport({
      x: canvas.clientWidth / 2 - (card.x + CARD_WIDTH / 2) * zoom,
      y: canvas.clientHeight / 2 - (card.y + CARD_HEIGHT / 2) * zoom,
      zoom,
    });
  }

  function pick(person: Person) {
    let nextFocus = focusId;
    let nextCollapsed = collapsed;
    if (!visible.has(person.id)) {
      if (focusId && !focusSet(tree, focusId).has(person.id)) nextFocus = null;
      nextCollapsed = new Set([...collapsed].filter((id) => !hiddenByCollapse(tree, [id]).has(person.id)));
      // Leaving focus removes the focus bar and makes the canvas taller, so render that before centring.
      flushSync(() => {
        setFocusId(nextFocus);
        setCollapsed(nextCollapsed);
      });
    }
    centreOn(person.id, layoutTree(tree, visibleSet(tree, nextFocus, nextCollapsed)));
    returnFocusRef.current = person.id;
  }

  // The layout moves when a branch opens or closes, so the view shifts to keep the pressed card in place.
  const toggle = useCallback(
    (id: string) => {
      const next = new Set(collapsed);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      const before = layout.cards.get(id);
      const after = layoutTree(tree, visibleSet(tree, focusId, next)).cards.get(id);
      setCollapsed(next);
      if (!before || !after) return;
      const { x, y, zoom } = flow.getViewport();
      flow.setViewport({ x: x - (after.x - before.x) * zoom, y: y - (after.y - before.y) * zoom, zoom });
    },
    [collapsed, layout, tree, focusId, flow],
  );

  function saveNew(fields: NewPerson, link?: { to: Person; relation: Relation }) {
    const id = (newIdRef.current ??= newPersonId(tree));
    let next = findPerson(tree, id) ? updatePerson(tree, { id, ...fields }) : addPerson(tree, { id, ...fields });
    if (link) {
      const related = { parent: parentIds, partner: partnerIds, child: childIds }[link.relation];
      if (!related(next, link.to.id).includes(id)) next = addLink(next, link.to.id, link.relation, id);
    }
    commit(next, () => {
      const shownId = link ? link.to.id : id;
      returnFocusRef.current = shownId;
      setSheet({ view: "details", personId: shownId });
      if (link) return;
      setFocusId(null);
      centreOn(id, layoutTree(next, visibleSet(next, null, collapsed)));
    });
  }

  function confirmDelete(person: Person) {
    const links = linkCount(tree, person.id);
    const middle = links === 0 ? "" : ` This also removes ${links} ${links === 1 ? "link" : "links"}.`;
    setConfirm({
      message: `Delete ${fullName(person)}?${middle} This cannot be undone in the app.`,
      confirmLabel: "Delete",
      onConfirm: () => {
        setConfirm(null);
        const relatives = [...parentIds(tree, person.id), ...partnerIds(tree, person.id), ...childIds(tree, person.id)];
        commit(deletePerson(tree, person.id), () => {
          if (focusId === person.id) setFocusId(null);
          returnFocusRef.current = relatives[0] ?? null;
          closeSheet();
        });
      },
    });
  }

  function confirmUnlink(person: Person, relation: Relation, otherId: string) {
    const other = findPerson(tree, otherId)!;
    setConfirm({
      message: `Remove the link: ${linkSentence(fullName(person), relation, fullName(other))}?`,
      confirmLabel: "Remove",
      onConfirm: () => {
        setConfirm(null);
        commit(removeLink(tree, person.id, relation, otherId), () => {});
      },
    });
  }

  function sheetContent() {
    if (!sheet) return null;
    if (sheet.view === "new") {
      return (
        <PersonForm
          ref={formRef}
          heading="Add person"
          saving={saving}
          onSave={(fields) => saveNew(fields)}
          onCancel={requestClose}
          onDirtyChange={onDirtyChange}
        />
      );
    }
    if (sheet.view === "edit") {
      return (
        <PersonForm
          ref={formRef}
          person={sheet.person}
          heading={`Edit ${fullName(sheet.person)}`}
          saving={saving}
          onSave={(fields) =>
            commit(updatePerson(tree, { id: sheet.person.id, ...fields }), () =>
              setSheet({ view: "details", personId: sheet.person.id }),
            )
          }
          onCancel={() => (dirtyRef.current ? askToDiscard(closeSheet) : setSheet({ view: "details", personId: sheet.person.id }))}
          onDirtyChange={onDirtyChange}
        />
      );
    }
    if (sheet.view === "add") {
      const { person, relation } = sheet;
      return (
        <AddRelative
          formRef={formRef}
          tree={tree}
          person={person}
          relation={relation}
          saving={saving}
          onLinkExisting={(otherId) =>
            commit(addLink(tree, person.id, relation, otherId), () => setSheet({ view: "details", personId: person.id }))
          }
          onAddNew={(fields) => saveNew(fields, { to: person, relation })}
          onCancel={() => (dirtyRef.current ? askToDiscard(closeSheet) : setSheet({ view: "details", personId: person.id }))}
          onDirtyChange={onDirtyChange}
        />
      );
    }
    const person = findPerson(tree, sheet.personId);
    if (!person) return null;
    return (
      <PersonPanel
        tree={tree}
        person={person}
        saving={saving}
        onSelect={(id) => {
          if (savingRef.current) return;
          openSheet({ view: "details", personId: id });
          pick(findPerson(tree, id)!);
        }}
        onEdit={() => openSheet({ view: "edit", person })}
        onFocus={() => {
          if (savingRef.current) return;
          setFocusId(person.id);
          setCollapsed(new Set());
          centreOn(person.id, layoutTree(tree, visibleSet(tree, person.id, new Set())));
          closeSheet();
        }}
        onAdd={(relation) => openSheet({ view: "add", person, relation })}
        onDelete={() => confirmDelete(person)}
        onUnlink={(relation, otherId) => confirmUnlink(person, relation, otherId)}
      />
    );
  }

  const focused = focusId ? findPerson(tree, focusId) : undefined;
  const context = useMemo(
    () => ({ collapsed, selectedId, onOpen: (id: string) => openSheet({ view: "details", personId: id }), onToggle: toggle }),
    [collapsed, selectedId, openSheet, toggle],
  );

  const messages = (
    <div className="messages">
      <p className="status">{status}</p>
      <div role="alert">
        {alert && <p>{alert}</p>}
        {stale && (
          <button type="button" className="primary" onClick={loadLatest}>
            Load latest
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="tree-screen">
      {/* The visible messages move between the tree and the panel, so screen readers hear this one copy. */}
      <p role="status" className="visually-hidden">
        {status}
      </p>
      <Toolbar
        tree={tree}
        isAdmin={isAdmin}
        onPick={(person) => {
          pick(person);
          focusCard(person.id);
        }}
        onAddPerson={() => openSheet({ view: "new" })}
        onZoomIn={() => flow.zoomIn()}
        onZoomOut={() => flow.zoomOut()}
        onBackToTop={showTop}
      />
      {focused && (
        <div className="focus-bar">
          <span>Showing {fullName(focused)}&apos;s family</span>
          <button type="button" onClick={() => setFocusId(null)}>
            Show everyone
          </button>
        </div>
      )}
      {!sheet && messages}
      <div className="canvas" ref={canvasRef}>
        {tree.people.length === 0 ? (
          <div className="empty">
            <p>No one here yet. Add the first person.</p>
            <button type="button" className="primary" onClick={() => openSheet({ view: "new" })}>
              Add person
            </button>
          </div>
        ) : (
          <TreeContext.Provider value={context}>
            <ReactFlow
              nodes={nodes}
              edges={[]}
              nodeTypes={nodeTypes}
              onInit={showTop}
              minZoom={MIN_ZOOM}
              maxZoom={MAX_ZOOM}
              nodesDraggable={false}
              nodesConnectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elementsSelectable={false}
              zoomOnDoubleClick={false}
              onlyRenderVisibleElements
            >
              <ViewportPortal>
                <svg className="lines" width="1" height="1" aria-hidden="true">
                  {tree.partners
                    .filter(({ a, b }) => layout.cards.has(a) && layout.cards.has(b))
                    .map(({ a, b }) => {
                      const [left, right] = [layout.cards.get(a)!, layout.cards.get(b)!].sort((p, q) => p.x - q.x);
                      if (left.y !== right.y || right.x - left.x !== CARD_WIDTH + CARD_GAP) return null;
                      const y = left.y + CARD_HEIGHT / 2;
                      return <path key={`${a}-${b}`} d={`M ${left.x + CARD_WIDTH} ${y} H ${right.x}`} />;
                    })}
                  {layout.lines.map((line) => (
                    <path
                      key={`${line.childId}-${line.parentIds.join("-")}`}
                      d={`M ${line.from.x} ${line.from.y} ${line.via ? `V ${line.via.y} H ${line.via.x} ` : ""}V ${line.bendY} H ${line.to.x} V ${line.to.y}`}
                    />
                  ))}
                </svg>
              </ViewportPortal>
            </ReactFlow>
          </TreeContext.Provider>
        )}
      </div>
      {sheet && (
        <section className="sheet" aria-labelledby="sheet-heading">
          <div className="sheet-top">
            <button type="button" className="close" onClick={requestClose}>
              Close
            </button>
          </div>
          {messages}
          <div className="sheet-body" key={sheetCount}>
            {sheetContent()}
          </div>
        </section>
      )}
      {confirm && (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          cancelLabel={confirm.cancelLabel}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
