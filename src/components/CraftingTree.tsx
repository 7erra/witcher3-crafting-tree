import { useEffect, useState } from "react";
import { listSources, type ListedSource } from "../lib/dismantle";
import { findNode, isReady, isShort, type Plan, type TreeNode } from "../lib/tree";
import type { Catalog, Recipe, Stock } from "../lib/types";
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
  /** The same tree if another recipe was chosen for an item. */
  alternative: (item: string, recipe: string) => Pick<Props, "root" | "unobtainable">;
  onChoice: (item: string, recipe: string) => void;
}

const optionKey = (node: TreeNode, recipe: Recipe) => `${node.path}/recipe/${recipe.id}`;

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
    return mode === "auto" && depth < 2 && isShort(node);
  };
  const toggle = (path: string, open: boolean) => setToggled((t) => ({ ...t, [path]: open }));

  const sourcesOf = (node: TreeNode, depth: number) => {
    if (depth === 0 || !isShort(node)) return null;
    const sources = listSources(catalog, sourceIndex.get(node.item) ?? [], available);
    return sources.length > 0 ? sources : null;
  };

  const optionsOf = (node: TreeNode): Option[] | null => {
    const recipes = catalog.recipes[node.item] ?? [];
    // Nothing to decide for owned items.
    if (!node.recipe || !isShort(node) || recipes.length < 2) return null;
    return recipes.map((recipe) => {
      const chosen = recipe.id === node.recipe!.id;
      const plan = chosen ? props : props.alternative(node.item, recipe.id);
      const children = (chosen ? node : findNode(plan.root, node.path))?.children ?? [];
      return { recipe, chosen, children, unobtainable: plan.unobtainable };
    });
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
    const options = optionsOf(node);
    if (!options) node.children.forEach((child) => number(child, depth + 1));
    options?.forEach(({ recipe, chosen, children }) => {
      const key = optionKey(node, recipe);
      count(key);
      if (chosen) children.forEach((child) => number(child, depth + 1));
      else children.forEach((child) => count(`${key}${child.path}`));
    });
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
          level={0}
          striped={striped}
          isOpen={isOpen}
          toggle={toggle}
          sourcesOf={sourcesOf}
          optionsOf={optionsOf}
        />
      </ul>
    </section>
  );
}

/** One of several recipes for an item. */
interface Option {
  recipe: Recipe;
  chosen: boolean;
  /** Its ingredients, as they would be if it was chosen. */
  children: TreeNode[];
  unobtainable: Set<string>;
}

interface BranchProps extends Props {
  node: TreeNode;
  /** Crafting steps below the root. */
  depth: number;
  /** Indentation, which also counts the rows for recipe options. */
  level: number;
  /** Paths of the rows with the alternate background. */
  striped: Set<string>;
  isOpen: (node: TreeNode, depth: number) => boolean;
  toggle: (path: string, open: boolean) => void;
  /** What can be dismantled for a node, or null when there is nothing to offer. */
  sourcesOf: (node: TreeNode, depth: number) => ListedSource[] | null;
  /** The recipes to choose from, or null when there is nothing to decide. */
  optionsOf: (node: TreeNode) => Option[] | null;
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
      label: "Not needed: the item it goes into is already covered",
    };
  if (!isShort(node))
    return {
      className: "owned",
      icon: "check-mark",
      label: node.owned > 0 ? "Owned" : "Left over from another craft",
    };
  const gained = `${node.salvaged + node.expected} from dismantling`;
  if (node.missing === 0 && node.expected === 0)
    return { className: "salvaged", icon: "recycle", label: gained };
  if (node.missing === 0)
    return {
      className: "missing",
      icon: "recycle",
      label: `${gained}, once you have found the items`,
      count: node.expected,
    };
  if (isReady(node)) return { className: "ready", icon: "anvil-impact", label: "Can craft now" };
  if (depth === 0) return { className: "missing", icon: "claw-hammer", label: "Missing parts" };
  return {
    className: "missing",
    icon: node.recipe ? "claw-hammer" : "magnifying-glass",
    label:
      `${node.missing} ${node.recipe ? "to craft" : "to find"}` +
      (node.salvaged + node.expected > 0 ? `, ${gained}` : ""),
    count: node.missing,
  };
}

const reachOf = (node: TreeNode, unobtainable: Set<string>) =>
  node.missing + node.expected === 0
    ? ""
    : unobtainable.has(node.path)
      ? " unobtainable"
      : " obtainable";

function Branch(props: BranchProps) {
  const { node, depth, level, catalog, isOpen, toggle, stock, overrides, onStockChange } = props;
  const { name } = catalog.items[node.item];
  const { recipe } = node;
  const state = status(node, depth);
  const sources = props.sourcesOf(node, depth);
  const expandable = node.children.length > 0 || sources !== null;
  const open = expandable && isOpen(node, depth);
  const options = open ? props.optionsOf(node) : null;

  const reach = reachOf(node, props.unobtainable);

  return (
    <li>
      <div
        className={`row ${state.className}${reach}${props.striped.has(node.path) ? " striped" : ""}`}
        style={{ "--depth": level } as React.CSSProperties}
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
          {options
            ? options.map((option, i) => (
                <RecipeOption {...props} key={option.recipe.id} option={option} index={i} />
              ))
            : node.children.map((child) => (
                <Branch
                  {...props}
                  key={child.path}
                  node={child}
                  depth={depth + 1}
                  level={level + 1}
                />
              ))}
          {sources && (
            <SourceRows
              sources={sources}
              path={node.path}
              depth={level + 1}
              isChosen={(source) => props.isChosen(node.item, source)}
              planned={(id) => props.dismantle.find((d) => d.item === id) ?? { count: 0, find: 0 }}
              onChange={(source, use) => props.onSourceChange(node.item, source, use)}
              striped={props.striped}
            />
          )}
        </ul>
      )}
    </li>
  );
}

function RecipeOption(props: BranchProps & { option: Option; index: number }) {
  const { node, depth, level, option, index, striped, catalog, stock } = props;
  const { recipe, chosen, children, unobtainable } = option;
  const key = optionKey(node, recipe);
  const blocked = children.some((c) => unobtainable.has(c.path));
  // Neutral while dismantling makes every recipe unnecessary.
  const reach = children.every((c) => c.covered) ? "" : blocked ? " unobtainable" : " obtainable";
  const rowClass = (id: string, rest: string) => `row ${rest}${striped.has(id) ? " striped" : ""}`;

  return (
    <li>
      <label
        className={rowClass(key, `option${reach}`)}
        style={{ "--depth": level + 1 } as React.CSSProperties}
      >
        <span className="source-check">
          <input
            type="radio"
            name={node.path}
            checked={chosen}
            onChange={() => props.onChoice(node.item, recipe.id)}
          />
        </span>
        <span className="quantity" />
        <span className="name">Recipe {index + 1}</span>
        <span className="spacer" />
        <span className="craftsman">
          {recipe.craftsman && <Craftsman name={recipe.craftsman} />}
        </span>
        <span className="level">{recipe.level && <Level name={recipe.level} />}</span>
        <span className="status" />
        <span className="stock fixed" />
      </label>
      <ul className={chosen ? undefined : "unused"}>
        {children.map((child) => {
          if (chosen)
            return (
              <Branch
                {...props}
                key={child.path}
                node={child}
                depth={depth + 1}
                level={level + 2}
              />
            );
          const state = status(child, depth + 1);
          const reach = reachOf(child, unobtainable);
          return (
            <li key={child.path}>
              <div
                className={rowClass(`${key}${child.path}`, `${state.className}${reach}`)}
                style={{ "--depth": level + 2 } as React.CSSProperties}
              >
                <span className="toggle leaf" aria-hidden />
                <span className="quantity">{child.needed}×</span>
                <span className="name">{catalog.items[child.item].name}</span>
                <span className="spacer" />
                <span className="status">
                  <Tip label={state.label}>
                    {state.count}
                    <Icon name={state.icon} />
                  </Tip>
                </span>
                <span className="stock fixed">{stock[child.item] ?? 0}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
