import type { CSSProperties } from "react";
import type { ListedSource } from "../lib/dismantle";
import { Icon, Tip } from "./Icon";

/** Row keys below a tree node, used for striping. */
export const sourceKeys = {
  title: (path: string) => `${path}/sources`,
  source: (path: string, item: string) => `${path}/sources/${item}`,
};

interface Props {
  path: string;
  /** Of the title row. */
  depth: number;
  sources: ListedSource[];
  isChosen: (source: string) => boolean;
  /** How many of an item will be dismantled in total, and how many of those have to be found. */
  planned: (item: string) => { count: number; find: number };
  onChange: (source: string, use: boolean) => void;
  striped: Set<string>;
}

/** What can be dismantled for a material, laid out like the ingredients next to it. */
export function SourceRows(props: Props) {
  const { path, depth, sources, isChosen, planned, onChange, striped } = props;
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
        <span className="quantity" />
        <span className="name">From dismantling</span>
      </div>
      <ul>
        {sources.map((s) => {
          const use = isChosen(s.item);
          const { count, find } = planned(s.item);
          const state = use && find > 0 ? "unobtainable" : s.have > 0 ? "available" : "";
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
                <span className="quantity">{use && `${count + find}×`}</span>
                <span className="name">{s.name}</span>
                <span className="spacer" />
                <span className="status">
                  <Tip label={`Gives ${s.yield} each`}>
                    +{s.yield}
                    <Icon name="recycle" />
                  </Tip>
                </span>
                <span className="stock fixed" title="Free to dismantle">
                  {s.have}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
