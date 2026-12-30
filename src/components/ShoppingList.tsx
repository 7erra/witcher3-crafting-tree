import type { ShoppingItem } from "../lib/tree";
import type { Catalog } from "../lib/types";
import type { StockProps } from "./CraftingTree";
import { StockInput } from "./StockInput";

interface Props extends StockProps {
  catalog: Catalog;
  items: ShoppingItem[];
  hideComplete: boolean;
  onHideComplete: (hide: boolean) => void;
}

export function ShoppingList(props: Props) {
  const { catalog, items, hideComplete, onHideComplete, stock, overrides, onStockChange } = props;
  const name = (id: string) => catalog.items[id].name;
  const open = items.filter((i) => i.missing > 0).length;
  const shown = items
    .filter((i) => !hideComplete || i.missing > 0)
    .sort(
      (a, b) =>
        Number(a.missing === 0) - Number(b.missing === 0) ||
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
              <th scope="col">Need</th>
              <th scope="col">Have</th>
              <th scope="col">Missing</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.item} className={i.missing === 0 ? "done" : undefined}>
                <th scope="row">{name(i.item)}</th>
                <td>{i.needed}</td>
                <td>
                  <StockInput
                    name={name(i.item)}
                    value={stock[i.item] ?? 0}
                    overridden={i.item in overrides}
                    onChange={(v) => onStockChange(i.item, v)}
                  />
                </td>
                <td>{i.missing || "✓"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </aside>
  );
}
