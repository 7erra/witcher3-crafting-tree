import { useMemo } from "react";
import { listSources, sourceAmounts, sourceNote, type SourceIndex } from "../lib/dismantle";
import type { Plan } from "../lib/tree";
import type { Catalog, Stock } from "../lib/types";
import { Amounts } from "./Amounts";
import { Icon } from "./Icon";

export interface SourceProps {
  sourceIndex: SourceIndex;
  available: Stock;
  isChosen: (material: string, source: string) => boolean;
  onSourceChange: (material: string, source: string, use: boolean) => void;
}

/** What can be dismantled for the material of one row. */
export function useSources(
  catalog: Catalog,
  material: string,
  relevant: boolean,
  { sourceIndex, available }: SourceProps,
) {
  const sources = useMemo(
    () => listSources(catalog, sourceIndex.get(material) ?? [], available),
    [catalog, sourceIndex, material, available],
  );
  return relevant ? sources : [];
}

type RowSources = ReturnType<typeof useSources>;

interface ButtonProps {
  name: string;
  sources: RowSources;
  open: boolean;
  onToggle: () => void;
}

export function SourcesButton({ name, sources, open, onToggle }: ButtonProps) {
  const owned = sources.some((s) => s.have > 0);
  const label = owned ? "Get by dismantling items you own" : "Get by dismantling items";
  return (
    <button
      className={owned ? "tip dismantle available" : "tip dismantle"}
      aria-expanded={open}
      aria-label={`${label}: ${name}`}
      data-tip={label}
      onClick={onToggle}
    >
      <Icon name="recycle" />
    </button>
  );
}

interface ListProps extends SourceProps {
  material: string;
  /** How many of the material the inventory lacks. */
  short: number;
  sources: RowSources;
  dismantle: Plan["dismantle"];
}

export function SourcesList(props: ListProps) {
  const { material, short, sources, dismantle, isChosen, onSourceChange } = props;
  return (
    <ul className="sources">
      {sources.map((s) => (
        <li key={s.item}>
          <label className={s.have > 0 ? "check available" : "check"}>
            <input
              type="checkbox"
              checked={isChosen(material, s.item)}
              onChange={(e) => onSourceChange(material, s.item, e.target.checked)}
            />
            <span>
              {s.name} <small>gives {s.yield}</small>
            </span>
            <span className="spacer" />
            <Amounts
              {...sourceAmounts(s, short, isChosen(material, s.item), dismantle)}
              note={sourceNote(s, short)}
            />
          </label>
        </li>
      ))}
    </ul>
  );
}

export function DismantlePlan({ catalog, items }: { catalog: Catalog; items: Plan["dismantle"] }) {
  if (items.length === 0) return null;
  return (
    <section className="dismantle-plan" aria-labelledby="dismantle-title">
      <h2 id="dismantle-title">
        <Icon name="recycle" /> To dismantle
      </h2>
      <ul>
        {items.map(({ item, count, find }) => (
          <li key={item}>
            {count + find}× {catalog.items[item].name}
            {find > 0 && (
              <span className="to-find"> ({count > 0 ? `find ${find} more` : "to find"})</span>
            )}
          </li>
        ))}
      </ul>
      <p className="muted">
        Go to a Master or Grandmaster craftsman. Others return fewer materials.
      </p>
    </section>
  );
}
