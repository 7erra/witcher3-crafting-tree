import type { CSSProperties } from "react";
import { sourceAmounts, sourceNote, type ListedSource, type SourceIndex } from "../lib/dismantle";
import type { Plan } from "../lib/tree";
import type { Stock } from "../lib/types";
import { Amounts } from "./Amounts";
import { Icon } from "./Icon";

/** Row keys below a tree node, used for striping. */
export const sourceKeys = {
  title: (path: string) => `${path}/sources`,
  source: (path: string, item: string) => `${path}/sources/${item}`,
};

/** What rows need to offer dismantling. */
export interface SourceProps {
  sourceIndex: SourceIndex;
  available: Stock;
  isChosen: (material: string, source: string) => boolean;
  onSourceChange: (material: string, source: string, use: boolean) => void;
}

interface Props {
  path: string;
  /** Of the title row. */
  depth: number;
  sources: ListedSource[];
  isChosen: (source: string) => boolean;
  /** How many of the material the inventory lacks. */
  short: number;
  dismantle: Plan["dismantle"];
  onChange: (source: string, use: boolean) => void;
  striped: Set<string>;
}

/** What can be dismantled for a material, laid out like the ingredients next to it. */
export function SourceRows(props: Props) {
  const { path, depth, sources, isChosen, short, dismantle, onChange, striped } = props;
  const row = (key: string, level: number, className = "") => ({
    className: `row source ${className}${striped.has(key) ? " striped" : ""}`,
    style: { "--depth": level } as CSSProperties,
  });

  return (
    <li>
      <div {...row(sourceKeys.title(path), depth, "title-row")}>
        <span className="source-icon">
          <Icon name="recycle" />
        </span>
        <span className="name">From dismantling</span>
      </div>
      <ul>
        {sources.map((s) => {
          const use = isChosen(s.item);
          const amounts = sourceAmounts(s, short, use, dismantle);
          const state = use && amounts.missing > 0 ? "unobtainable" : s.have > 0 ? "available" : "";
          return (
            <li key={s.item}>
              <label {...row(sourceKeys.source(path, s.item), depth + 1, state)}>
                <span className="source-check">
                  <input
                    type="checkbox"
                    checked={use}
                    onChange={(e) => onChange(s.item, e.target.checked)}
                  />
                </span>
                <span className="name">
                  {s.name} <small>gives {s.yield}</small>
                </span>
                <span className="spacer" />
                <Amounts {...amounts} note={sourceNote(s, short)} />
              </label>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
