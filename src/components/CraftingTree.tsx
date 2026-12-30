import { useEffect, useState } from "react";
import { GATHER, isReady, type TreeNode } from "../lib/tree";
import type { Catalog, Stock } from "../lib/types";
import { StockInput } from "./StockInput";

export interface StockProps {
  stock: Stock;
  overrides: Stock;
  onStockChange: (item: string, value: number | null) => void;
}

interface Props extends StockProps {
  catalog: Catalog;
  root: TreeNode;
  onChoice: (item: string, recipe: string) => void;
}

type Mode = "auto" | "all" | "none";

export function CraftingTree(props: Props) {
  const { root } = props;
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
    return mode === "auto" && depth < 2 && node.missing > 0;
  };
  const toggle = (node: TreeNode, open: boolean) =>
    setToggled((t) => ({ ...t, [node.path]: open }));

  // Stripes follow the rows as seen on screen, across nesting levels.
  const striped = new Set<string>();
  let index = 0;
  const number = (node: TreeNode, depth: number) => {
    if (index++ % 2 === 1) striped.add(node.path);
    if (isOpen(node, depth)) node.children.forEach((child) => number(child, depth + 1));
  };
  number(root, 0);

  return (
    <section className="tree" aria-label="Recipe tree">
      <div className="tree-tools">
        <button onClick={() => reset("all")}>Expand all</button>
        <button onClick={() => reset("none")}>Collapse all</button>
        <span className="spacer" />
        <span className="muted have">Have</span>
      </div>
      <ul>
        <Branch {...props} node={root} depth={0} striped={striped} isOpen={isOpen} toggle={toggle} />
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
  toggle: (node: TreeNode, open: boolean) => void;
}

function status(node: TreeNode, depth: number): [className: string, label: string] {
  if (node.covered) return ["covered", "Not needed"];
  if (node.missing === 0) return ["owned", node.owned > 0 ? "Owned" : "Left over"];
  if (isReady(node)) return ["ready", "Can craft now"];
  if (depth === 0) return ["missing", "Missing parts"];
  return ["missing", `${node.missing} ${node.recipe ? "to craft" : "to find"}`];
}

function Branch(props: BranchProps) {
  const { node, depth, catalog, isOpen, toggle, stock, overrides, onStockChange, onChoice } = props;
  const { name } = catalog.items[node.item];
  const { recipe } = node;
  const recipes = catalog.recipes[node.item] ?? [];
  const open = node.children.length > 0 && isOpen(node, depth);
  const [statusClass, statusLabel] = status(node, depth);
  // Nothing to decide for owned items; the root is always crafted, so it needs real alternatives.
  const showPicker = node.missing > 0 && recipes.length > (depth === 0 ? 1 : 0);

  const describe = (id: string) =>
    recipes
      .find((r) => r.id === id)!
      .ingredients.map((i) => `${i.quantity} ${catalog.items[i.item].name}`)
      .join(" + ");

  return (
    <li>
      <div
        className={`row ${statusClass}${props.striped.has(node.path) ? " striped" : ""}`}
        style={{ "--depth": depth } as React.CSSProperties}
      >
        {node.children.length > 0 ? (
          <button
            className="toggle"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} ${name}`}
            onClick={() => toggle(node, !open)}
          >
            <span aria-hidden>{open ? "−" : "+"}</span>
          </button>
        ) : (
          <span className="toggle leaf" aria-hidden />
        )}
        <span className="quantity">{node.needed}×</span>
        <span className="name">{name}</span>
        {recipe?.craftsman && (
          <span className="craftsman">
            {recipe.craftsman}
            {recipe.level && `, ${recipe.level}`}
          </span>
        )}
        <span className="spacer" />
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
        <span className="status">{statusLabel}</span>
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
        </ul>
      )}
    </li>
  );
}
