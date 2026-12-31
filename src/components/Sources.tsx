import { useMemo } from "react";
import { listSources, type SourceIndex } from "../lib/dismantle";
import type { Plan } from "../lib/tree";
import type { Catalog, ChosenSources, Stock } from "../lib/types";
import { Icon } from "./Icon";

export interface SourceProps {
  sourceIndex: SourceIndex;
  available: Stock;
  chosenSources: ChosenSources;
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
  sources: RowSources;
}

export function SourcesList({ material, sources, chosenSources, onSourceChange }: ListProps) {
  return (
    <ul className="sources">
      {sources.map((s) => {
        const text = (
          <span>
            {s.name}
            <small>
              have {s.have}, gives {s.yield} each
            </small>
          </span>
        );
        return (
          <li key={s.item}>
            {s.have > 0 ? (
              <label className="check available">
                <input
                  type="checkbox"
                  checked={chosenSources[material]?.includes(s.item) ?? false}
                  onChange={(e) => onSourceChange(material, s.item, e.target.checked)}
                />
                {text}
              </label>
            ) : (
              text
            )}
          </li>
        );
      })}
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
        {items.map(({ item, count }) => (
          <li key={item}>
            {count}× {catalog.items[item].name}
          </li>
        ))}
      </ul>
      <p className="muted">
        Go to a Master or Grandmaster craftsman. Others return fewer materials.
      </p>
    </section>
  );
}
