import { useMemo, useState } from "react";
import { search, searchEntries } from "../lib/search";
import type { Catalog } from "../lib/types";

interface Props {
  catalog: Catalog;
  onSelect: (item: string) => void;
}

export function ItemSearch({ catalog, onSelect }: Props) {
  const entries = useMemo(() => searchEntries(catalog), [catalog]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const hits = useMemo(() => search(entries, query), [entries, query]);

  const choose = (id: string) => {
    onSelect(id);
    setQuery("");
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => Math.max(0, Math.min(hits.length - 1, a + step)));
    } else if (e.key === "Enter" && open && hits[active]) {
      choose(hits[active].id);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="search">
      <input
        type="search"
        role="combobox"
        aria-label="Search craftable items"
        aria-expanded={open}
        aria-controls="search-results"
        aria-activedescendant={open && hits[active] ? `hit-${active}` : undefined}
        placeholder={`Search ${entries.length} craftable items`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {open && (
        <ul id="search-results" role="listbox" className="search-results">
          {hits.map((hit, i) => (
            <li
              key={hit.id}
              id={`hit-${i}`}
              role="option"
              aria-selected={i === active}
              ref={i === active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
              // Keep focus in the input so blur does not close the list before the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(hit.id)}
            >
              <span>{hit.name}</span>
              <small>{hit.detail}</small>
            </li>
          ))}
          {hits.length === 0 && <li className="empty">No craftable item matches “{query}”</li>}
        </ul>
      )}
    </div>
  );
}
