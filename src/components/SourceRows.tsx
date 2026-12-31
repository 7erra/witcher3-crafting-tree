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
  chosen: string[];
  /** How many of an item will be dismantled in total. */
  planned: (item: string) => number;
  onChange: (source: string, use: boolean) => void;
  striped: Set<string>;
}

/** What can be dismantled for a material, laid out like the ingredients next to it. */
export function SourceRows(props: Props) {
  const { path, depth, sources, chosen, planned, onChange, striped } = props;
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
          const available = s.have > 0;
          const use = available && chosen.includes(s.item);
          const cells = (
            <>
              <span className="quantity">{use && `${planned(s.item)}×`}</span>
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
            </>
          );
          const key = sourceKeys.source(path, s.item);
          return (
            <li key={s.item}>
              {available ? (
                <label {...row(key, depth + 1, "available")}>
                  <span className="source-check">
                    <input
                      type="checkbox"
                      checked={use}
                      onChange={(e) => onChange(s.item, e.target.checked)}
                    />
                  </span>
                  {cells}
                </label>
              ) : (
                <div {...row(key, depth + 1)}>
                  <span className="toggle leaf" aria-hidden />
                  {cells}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </li>
  );
}
