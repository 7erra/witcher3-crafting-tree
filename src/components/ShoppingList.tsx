import { useState } from "react";
import { listSources } from "../lib/dismantle";
import { isShort, shortfall, type Plan, type ShoppingItem } from "../lib/tree";
import type { Catalog, Stock } from "../lib/types";
import { AMOUNTS_TITLE, Amounts, USED_ELSEWHERE } from "./Amounts";
import { DismantlePlan } from "./DismantlePlan";
import { SourceRows, sourceKeys, type SourceProps } from "./SourceRows";
import { Toggle } from "./Toggle";

interface Props extends SourceProps {
  catalog: Catalog;
  stock: Stock;
  dismantle: Plan["dismantle"];
  /** Missing resources that cannot be had from the inventory. */
  unobtainable: Set<string>;
  items: ShoppingItem[];
  hideComplete: boolean;
  onHideComplete: (hide: boolean) => void;
}

/** The basic resources as a tree like the recipe's, with what can be dismantled below each. */
export function ShoppingList(props: Props) {
  const { catalog, stock, items, dismantle, hideComplete, onHideComplete } = props;
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const name = (id: string) => catalog.items[id].name;
  const open = items.filter((i) => i.missing > 0).length;

  const striped = new Set<string>();
  let index = 0;
  const count = (key: string) => {
    if (index++ % 2 === 1) striped.add(key);
  };
  const rows = items
    .filter((i) => !hideComplete || isShort(i))
    // Ticking a source must not move rows, so what it covers stays in place.
    .sort(
      (a, b) =>
        Number(!isShort(a)) - Number(!isShort(b)) || name(a.item).localeCompare(name(b.item)),
    )
    .map((resource) => {
      const { item } = resource;
      const sources = resource.toDismantle
        ? []
        : listSources(catalog, props.sourceIndex.get(item) ?? [], props.available);
      const isOpen = sources.length > 0 ? (toggled[item] ?? isShort(resource)) : null;
      count(item);
      if (isOpen) {
        count(sourceKeys.title(item));
        sources.forEach((s) => count(sourceKeys.source(item, s.item)));
      }
      return { resource, sources, isOpen };
    });

  return (
    <aside className="shopping" aria-labelledby="shopping-title">
      <h2 id="shopping-title">Basic resources</h2>
      <p>
        {open === 0
          ? "You have everything you need."
          : `${open} of ${items.length} still to collect.`}
      </p>
      <div className="shopping-tools">
        <label className="check">
          <input
            type="checkbox"
            checked={hideComplete}
            onChange={(e) => onHideComplete(e.target.checked)}
          />
          Hide complete
        </label>
        <span className="spacer" />
        {rows.length > 0 && <span className="muted amounts-title">{AMOUNTS_TITLE}</span>}
      </div>
      {rows.length > 0 && (
        <ul className="tree">
          {rows.map(({ resource, sources, isOpen }) => {
            const { item, needed } = resource;
            const { className, missing, note } = status(resource, stock, props.unobtainable);
            return (
              <li key={item}>
                <div className={`row ${className}${striped.has(item) ? " striped" : ""}`}>
                  <Toggle
                    name={name(item)}
                    open={isOpen}
                    onToggle={() => setToggled((t) => ({ ...t, [item]: !isOpen }))}
                  />
                  <span className="name">{name(item)}</span>
                  <span className="spacer" />
                  <Amounts have={stock[item] ?? 0} need={needed} missing={missing} note={note} />
                </div>
                {isOpen && (
                  <ul>
                    <SourceRows
                      sources={sources}
                      path={item}
                      depth={1}
                      isChosen={(source) => props.isChosen(item, source)}
                      short={shortfall(resource)}
                      dismantle={dismantle}
                      onChange={(source, use) => props.onSourceChange(item, source, use)}
                      striped={striped}
                    />
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <DismantlePlan catalog={catalog} items={dismantle} />
    </aside>
  );
}

function status(resource: ShoppingItem, stock: Stock, unobtainable: Set<string>) {
  const { item, owned, salvaged, expected } = resource;
  const missing = resource.missing + expected;
  if (!isShort(resource)) return { className: "owned", missing };
  if (missing === 0)
    return { className: "salvaged", missing, note: `${salvaged} from dismantling` };
  const className = unobtainable.has(item) ? "unobtainable" : "obtainable";
  if (salvaged + expected > 0)
    return { className, missing, note: `${salvaged + expected} from dismantling` };
  return { className, missing, note: (stock[item] ?? 0) > owned ? USED_ELSEWHERE : undefined };
}
