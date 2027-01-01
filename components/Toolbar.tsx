"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";
import { useState } from "react";
import type { Person, Tree } from "@/lib/schema";
import SearchBox from "./SearchBox";

type Props = {
  tree: Tree;
  isAdmin: boolean;
  onPick: (person: Person) => void;
  onAddPerson: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onBackToTop: () => void;
};

export default function Toolbar({ tree, isAdmin, onPick, onAddPerson, onZoomIn, onZoomOut, onBackToTop }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const leave = () => signOut({ callbackUrl: "/signin" });

  return (
    <header className="toolbar">
      <SearchBox id="tree-search" label="Search" tree={tree} onPick={onPick} />
      <button type="button" id="add-person" onClick={onAddPerson}>
        Add person
      </button>
      <div className="zoom-group" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom in" onClick={onZoomIn}>
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={onZoomOut}>
          -
        </button>
        <button type="button" onClick={onBackToTop}>
          Back to top
        </button>
      </div>
      <div className="wide-only toolbar-end">
        {isAdmin && <Link href="/admin">Invite list</Link>}
        <button type="button" onClick={leave}>
          Sign out
        </button>
      </div>
      <div className="narrow-only menu">
        <button type="button" aria-expanded={menuOpen} aria-controls="toolbar-menu" onClick={() => setMenuOpen(!menuOpen)}>
          Menu
        </button>
        {menuOpen && (
          <div id="toolbar-menu" className="menu-list">
            {isAdmin && <Link href="/admin">Invite list</Link>}
            <button type="button" onClick={leave}>
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
