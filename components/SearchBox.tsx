"use client";

import { useState } from "react";
import { yearOf } from "@/lib/dates";
import { fullName, type Person, type Tree } from "@/lib/schema";
import { searchPeople } from "@/lib/tree";

type Props = {
  id: string;
  label: string;
  tree: Tree;
  onPick: (person: Person) => void;
  exclude?: string;
};

export default function SearchBox({ id, label, tree, onPick, exclude }: Props) {
  const [query, setQuery] = useState("");
  const results = searchPeople(tree, query).filter((p) => p.id !== exclude);
  const searching = query.trim() !== "";

  return (
    <div className="search">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="search"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !query) return;
          e.stopPropagation();
          setQuery("");
        }}
      />
      {searching && results.length > 0 && (
        <ul className="search-results">
          {results.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  onPick(person);
                }}
              >
                {fullName(person)}
                {person.birthDate ? `, born ${yearOf(person.birthDate)}` : ", birth year unknown"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="search-status">
        {searching && results.length === 0 ? "No one found. Check the spelling." : ""}
      </p>
    </div>
  );
}
