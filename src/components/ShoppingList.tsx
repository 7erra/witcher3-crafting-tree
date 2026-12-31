import { useState } from "react";
import { isShort, shortfall, type Plan, type ShoppingItem } from "../lib/tree";
import type { Catalog, Stock } from "../lib/types";
import { AMOUNTS_TITLE, Amounts, USED_ELSEWHERE } from "./Amounts";
import { DismantlePlan, SourcesButton, SourcesList, useSources, type SourceProps } from "./Sources";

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

/** Covered by the inventory alone, without dismantling anything. */
const isDone = (i: ShoppingItem) => !isShort(i);

export function ShoppingList(props: Props) {
  const { catalog, items, dismantle, hideComplete, onHideComplete } = props;
  const name = (id: string) => catalog.items[id].name;
  const open = items.filter((i) => i.missing > 0).length;
  const shown = items
    .filter((i) => !hideComplete || !isDone(i))
    .sort(
      (a, b) =>
        Number(a.missing === 0) - Number(b.missing === 0) ||
        Number(isDone(a)) - Number(isDone(b)) ||
        name(a.item).localeCompare(name(b.item)),
    );

  return (
    <aside className="shopping" aria-labelledby="shopping-title">
      <h2 id="shopping-title">Basic resources</h2>
      <p>
        {open === 0
          ? "You have everything you need."
          : `${open} of ${items.length} still to collect.`}
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={hideComplete}
          onChange={(e) => onHideComplete(e.target.checked)}
        />
        Hide complete
      </label>
      {shown.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Resource</th>
              <th scope="col">{AMOUNTS_TITLE}</th>
            </tr>
          </thead>
          {shown.map((i) => (
            <ResourceRow key={i.item} {...props} resource={i} />
          ))}
        </table>
      )}
      <DismantlePlan catalog={catalog} items={dismantle} />
    </aside>
  );
}

/** Its own table body, so the sources belong to the row they explain. */
function ResourceRow(props: Props & { resource: ShoppingItem }) {
  const { resource, catalog, stock } = props;
  const { item, needed, owned, salvaged, expected } = resource;
  const have = stock[item] ?? 0;
  const missing = resource.missing + expected;
  const { name } = catalog.items[item];
  const sources = useSources(catalog, item, !isDone(resource) && !resource.toDismantle, props);
  const [open, setOpen] = useState(false);
  const state = isDone(resource)
    ? "done"
    : missing > 0
      ? props.unobtainable.has(item)
        ? "unobtainable"
        : "obtainable"
      : "salvaged";
  const note =
    salvaged + expected > 0
      ? `${salvaged + expected} from dismantling`
      : missing > 0 && have > owned
        ? USED_ELSEWHERE
        : undefined;
  return (
    <tbody className={state}>
      <tr>
        <th scope="row">
          <span className="resource">
            <span className="resource-name">{name}</span>
            {sources.length > 0 && (
              <SourcesButton
                name={name}
                sources={sources}
                open={open}
                onToggle={() => setOpen(!open)}
              />
            )}
          </span>
        </th>
        <td>
          <Amounts have={have} need={needed} missing={missing} note={note} />
        </td>
      </tr>
      {open && sources.length > 0 && (
        <tr>
          <td colSpan={2}>
            <SourcesList {...props} material={item} short={shortfall(resource)} sources={sources} />
          </td>
        </tr>
      )}
    </tbody>
  );
}
