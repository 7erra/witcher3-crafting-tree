import { useEffect, useState } from "react";
import { listSources, type ListedSource } from "../lib/dismantle";
import { GATHER, isReady, type Plan, type TreeNode } from "../lib/tree";
import type { Catalog, Stock } from "../lib/types";
import { Craftsman, Icon, Level, Tip, ToggleAllIcon, type IconName } from "./Icon";
import { SourceRows, sourceKeys } from "./SourceRows";
import type { SourceProps } from "./Sources";
import { StockInput } from "./StockInput";

export interface StockProps {
  stock: Stock;
  overrides: Stock;
  onStockChange: (item: string, value: number | null) => void;
}

interface Props extends StockProps, SourceProps {
  catalog: Catalog;
  root: TreeNode;
  dismantle: Plan["dismantle"];
  /** Paths of missing rows that cannot be had from the inventory. */
  unobtainable: Set<string>;
  onChoice: (item: string, recipe: string) => void;
}

type Mode = "auto" | "all" | "none";

export function CraftingTree(props: Props) {
  const { root, catalog, sourceIndex, available } = props;
  const [mode, setMode] = useState<Mode>("auto");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const reset = (next: Mode) => {
    setMode(next);
    setToggled({});
  };
  useEffect(() => reset("auto"), [root.item]);

  const isOpen = (node: TreeNode, depth: number) => {
    if (node.path in toggled) return toggled[node.path];
    if (depth === 0 || mode === "all") return true;
    return mode === "auto" && depth < 2 && node.missing + node.salvaged > 0;
  };
  const toggle = (path: string, open: boolean) => setToggled((t) => ({ ...t, [path]: open }));

  const sourcesOf = (node: TreeNode, depth: number) => {
    if (depth === 0 || node.missing + node.salvaged === 0) return null;
    const sources = listSources(catalog, sourceIndex.get(node.item) ?? [], available);
    return sources.length > 0 ? sources : null;
  };

  // Stripes follow the rows as seen on screen, across nesting levels.
  const striped = new Set<string>();
  let index = 0;
  const count = (key: string) => {
    if (index++ % 2 === 1) striped.add(key);
  };
  const number = (node: TreeNode, depth: number) => {
    const { path } = node;
    count(path);
    if (!isOpen(node, depth)) return;
    node.children.forEach((child) => number(child, depth + 1));
    const sources = sourcesOf(node, depth);
    if (sources) {
      count(sourceKeys.title(path));
      sources.forEach((s) => count(sourceKeys.source(path, s.item)));
    }
  };
  number(root, 0);

  return (
    <section className="tree" aria-label="Recipe tree">
      <div className="tree-tools">
        <button
          className="tip"
          aria-label="Expand all"
          data-tip="Expand all"
          onClick={() => reset("all")}
        >
          <ToggleAllIcon expand />
        </button>
        <button
          className="tip"
          aria-label="Collapse all"
          data-tip="Collapse all"
          onClick={() => reset("none")}
        >
          <ToggleAllIcon expand={false} />
        </button>
        <span className="spacer" />
        <span className="muted have">Have</span>
      </div>
      <ul>
        <Branch
          {...props}
          node={root}
          depth={0}
          striped={striped}
          isOpen={isOpen}
          toggle={toggle}
          sourcesOf={sourcesOf}
        />
      </ul>
    </section>
  );
}

interface BranchProps extends Props {
  node: TreeNode;
  depth: number;
  /** Paths of the rows with the alternate background. */
  striped: Set<string>;
  isOpen: (node: TreeNode, depth: number) => boolean;
  toggle: (path: string, open: boolean) => void;
  /** What can be dismantled for a node, or null when there is nothing to offer. */
  sourcesOf: (node: TreeNode, depth: number) => ListedSource[] | null;
}

interface Status {
  className: string;
  icon: IconName;
  label: string;
  count?: number;
}

function status(node: TreeNode, depth: number): Status {
  if (node.covered)
    return {
      className: "covered",
      icon: "cancel",
      label: "Not needed: you own the item it goes into",
    };
  if (node.missing === 0 && node.salvaged === 0)
    return {
      className: "owned",
      icon: "check-mark",
      label: node.owned > 0 ? "Owned" : "Left over from another craft",
    };
  const gained = `${node.salvaged} from dismantling`;
  if (node.missing === 0 && node.salvaged > 0)
    return { className: "salvaged", icon: "recycle", label: gained };
  if (isReady(node)) return { className: "ready", icon: "anvil-impact", label: "Can craft now" };
  if (depth === 0) return { className: "missing", icon: "claw-hammer", label: "Missing parts" };
  return {
    className: "missing",
    icon: node.recipe ? "claw-hammer" : "magnifying-glass",
    label:
      `${node.missing} ${node.recipe ? "to craft" : "to find"}` +
      (node.salvaged > 0 ? `, ${gained}` : ""),
    count: node.missing,
  };
}

function Branch(props: BranchProps) {
  const { node, depth, catalog, isOpen, toggle, stock, overrides, onStockChange, onChoice } = props;
  const { name } = catalog.items[node.item];
  const { recipe } = node;
  const recipes = catalog.recipes[node.item] ?? [];
  const state = status(node, depth);
  // Nothing to decide for owned items; the root is always crafted, so it needs real alternatives.
  const showPicker = node.missing > 0 && recipes.length > (depth === 0 ? 1 : 0);

  const sources = props.sourcesOf(node, depth);
  const expandable = node.children.length > 0 || sources !== null;
  const open = expandable && isOpen(node, depth);

  const reach =
    node.missing === 0 ? "" : props.unobtainable.has(node.path) ? " unobtainable" : " obtainable";

  const describe = (id: string) =>
    recipes
      .find((r) => r.id === id)!
      .ingredients.map((i) => `${i.quantity} ${catalog.items[i.item].name}`)
      .join(" + ");

  return (
    <li>
      <div
        className={`row ${state.className}${reach}${props.striped.has(node.path) ? " striped" : ""}`}
        style={{ "--depth": depth } as React.CSSProperties}
      >
        {expandable ? (
          <button
            className="toggle"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} ${name}`}
            onClick={() => toggle(node.path, !open)}
          >
            <span aria-hidden>{open ? "−" : "+"}</span>
          </button>
        ) : (
          <span className="toggle leaf" aria-hidden />
        )}
        <span className="quantity">{node.needed}×</span>
        <span className="name">{name}</span>
        <span className="spacer" />
        <span className="craftsman">
          {recipe?.craftsman && <Craftsman name={recipe.craftsman} />}
        </span>
        <span className="level">{recipe?.level && <Level name={recipe.level} />}</span>
        <span className="picker">
          {showPicker && (
            <select
              aria-label={`How to get ${name}`}
              value={recipe?.id ?? GATHER}
              onChange={(e) => onChoice(node.item, e.target.value)}
            >
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {recipes.length > 1 ? describe(r.id) : "Craft"}
                </option>
              ))}
              {depth > 0 && <option value={GATHER}>Find or buy</option>}
            </select>
          )}
        </span>
        <span className="status">
          <Tip label={state.label}>
            {state.count}
            <Icon name={state.icon} />
          </Tip>
        </span>
        <StockInput
          name={name}
          value={stock[node.item] ?? 0}
          overridden={node.item in overrides}
          onChange={(v) => onStockChange(node.item, v)}
        />
      </div>
      {open && (
        <ul>
          {node.children.map((child) => (
            <Branch {...props} key={child.path} node={child} depth={depth + 1} />
          ))}
          {sources && (
            <SourceRows
              sources={sources}
              path={node.path}
              depth={depth + 1}
              chosen={props.chosenSources[node.item] ?? []}
              planned={(id) => props.dismantle.find((d) => d.item === id)?.count ?? 0}
              onChange={(source, use) => props.onSourceChange(node.item, source, use)}
              striped={props.striped}
            />
          )}
        </ul>
      )}
    </li>
  );
}
