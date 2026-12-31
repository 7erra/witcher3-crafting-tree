import type { SourceIndex } from "./dismantle";
import type { Catalog, ChosenSources, Choices, Recipe, Stock, WantedSources } from "./types";

export interface TreeNode {
  /** Position in the tree; unique and stable while the recipes stay the same. */
  path: string;
  item: string;
  needed: number;
  /** Taken from the inventory. */
  owned: number;
  /** Left over from an earlier craft that yields more than one. */
  spare: number;
  /** Gained by dismantling other items. */
  salvaged: number;
  /** Will come from dismantling items that have to be found first. */
  expected: number;
  /** Still to craft or gather. */
  missing: number;
  /** Undefined for resources that have to be gathered. */
  recipe?: Recipe;
  children: TreeNode[];
  /** An owned item further up makes this node unnecessary. */
  covered: boolean;
}

export interface ShoppingItem {
  item: string;
  needed: number;
  owned: number;
  salvaged: number;
  expected: number;
  missing: number;
  /** Only needed to dismantle it, so it has no sources of its own to choose from. */
  toDismantle?: boolean;
}

export interface Plan {
  root: TreeNode;
  /** Items to dismantle: how many are there, and how many have to be found first. */
  dismantle: { item: string; count: number; find: number }[];
  /** Items free to dismantle: neither equipped nor used by the recipe itself. */
  available: Stock;
  /** What can be dismantled for each material, without the items being crafted from it. */
  sourceIndex: SourceIndex;
}

export function chosenRecipe(catalog: Catalog, item: string, choices: Choices): Recipe | undefined {
  const choice = choices[item];
  const recipes = catalog.recipes[item];
  return recipes?.find((r) => r.id === choice) ?? recipes?.[0];
}

type Counts = Map<string, number>;

interface Dismantling {
  /** Decided before the tree is built, so every branch can use the by-products. */
  planned: Counts;
  available: Stock;
  /** Switched-on sources of a material, in order of preference. */
  sources: (material: string) => { item: string; yield: number }[];
  /** What to look for when the switched-on sources are not enough. */
  wanted: (material: string) => { item: string; yield: number } | undefined;
  /** Whether more than planned may be dismantled. */
  extend: boolean;
}

const add = (to: Counts, id: string, amount: number) => to.set(id, (to.get(id) ?? 0) + amount);

function expand(
  catalog: Catalog,
  item: string,
  quantity: number,
  choices: Choices,
  inventory: Stock,
  dismantling?: Dismantling,
) {
  const stock: Counts = new Map(Object.entries(inventory));
  const spares: Counts = new Map();
  const pool: Counts = new Map();
  const dismantled: Counts = new Map();
  const foundPool: Counts = new Map();
  const found: Counts = new Map();

  const dismantle = (id: string, count: number) => {
    add(stock, id, -count);
    add(dismantled, id, count);
    for (const part of catalog.dismantle[id].parts) add(pool, part.item, part.quantity * count);
  };
  dismantling?.planned.forEach((count, id) => dismantle(id, count));

  const take = (from: Map<string, number>, id: string, wanted: number) => {
    const taken = Math.min(wanted, from.get(id) ?? 0);
    if (taken > 0) from.set(id, from.get(id)! - taken);
    return taken;
  };
  const salvage = (id: string, wanted: number) => {
    let gained = take(pool, id, wanted);
    if (!dismantling?.extend) return gained;
    for (const source of dismantling.sources(id)) {
      if (gained >= wanted) break;
      const left = (dismantling.available[source.item] ?? 0) - (dismantled.get(source.item) ?? 0);
      const count = Math.min(left, Math.ceil((wanted - gained) / source.yield));
      if (count <= 0) continue;
      dismantle(source.item, count);
      gained += take(pool, id, wanted - gained);
    }
    return gained;
  };
  const expect = (id: string, wanted: number) => {
    const gained = take(foundPool, id, wanted);
    const source = dismantling?.wanted(id);
    if (gained >= wanted || !source) return gained;
    const count = Math.ceil((wanted - gained) / source.yield);
    add(found, source.item, count);
    for (const part of catalog.dismantle[source.item].parts)
      add(foundPool, part.item, part.quantity * count);
    return gained + take(foundPool, id, wanted - gained);
  };

  const visit = (
    id: string,
    needed: number,
    path: string,
    ancestors: string[],
    covered: boolean,
  ): TreeNode => {
    const isRoot = ancestors.length === 0;
    const spare = covered || isRoot ? 0 : take(spares, id, needed);
    const owned = covered || isRoot ? 0 : take(stock, id, needed - spare);
    const salvaged = covered || isRoot ? 0 : salvage(id, needed - spare - owned);
    const expected = covered || isRoot ? 0 : expect(id, needed - spare - owned - salvaged);
    const missing = covered ? 0 : needed - spare - owned - salvaged - expected;

    // Recipes can be circular; stop where an item would need itself.
    const recipe = ancestors.includes(id) ? undefined : chosenRecipe(catalog, id, choices);
    const childrenCovered = covered || missing === 0;
    // Covered nodes still show what the full recipe would take.
    const crafts = recipe ? Math.ceil((childrenCovered ? needed : missing) / recipe.output) : 0;
    const children =
      recipe?.ingredients.map((part, i) =>
        visit(
          part.item,
          part.quantity * crafts,
          `${path}/${i}`,
          [...ancestors, id],
          childrenCovered,
        ),
      ) ?? [];
    if (recipe && !childrenCovered) {
      const extra = crafts * recipe.output - missing;
      if (extra > 0) add(spares, id, extra);
    }
    return {
      path,
      item: id,
      needed,
      owned,
      spare,
      salvaged,
      expected,
      missing,
      recipe,
      children,
      covered,
    };
  };

  return { root: visit(item, quantity, "0", [], false), stock, dismantled, found };
}

/**
 * Expands `item` into its full recipe tree. All branches draw on one shared stock, so nothing in
 * the inventory is counted twice. The root is always crafted, even if one is already owned.
 */
export function buildTree(
  catalog: Catalog,
  item: string,
  quantity: number,
  choices: Choices,
  inventory: Stock,
): TreeNode {
  return expand(catalog, item, quantity, choices, inventory).root;
}

/** Leaves out sources that the tree crafts from the very material they would give. */
function withoutCircular(index: SourceIndex, root: TreeNode): SourceIndex {
  const circular = new Map<string, Set<string>>();
  const visit = (node: TreeNode, ancestors: string[]) => {
    if (node.covered) return;
    const known = circular.get(node.item) ?? new Set();
    ancestors.forEach((a) => known.add(a));
    circular.set(node.item, known);
    node.children.forEach((child) => visit(child, [...ancestors, node.item]));
  };
  visit(root, []);
  return new Map(
    [...index].map(([material, sources]) => [
      material,
      sources.filter((s) => !circular.get(material)?.has(s.item)),
    ]),
  );
}

/** Like `buildTree`, but also dismantles items from the chosen sources for what is missing. */
export function planCraft(
  catalog: Catalog,
  item: string,
  quantity: number,
  choices: Choices,
  inventory: Stock,
  equipped: Stock,
  index: SourceIndex,
  chosen: ChosenSources,
  wanted: WantedSources = {},
): Plan {
  const plain = expand(catalog, item, quantity, choices, inventory);
  const sourceIndex = withoutCircular(index, plain.root);
  const available: Stock = {};
  for (const [id, left] of plain.stock) {
    const free = left - (equipped[id] ?? 0);
    if (free > 0 && catalog.dismantle[id]) available[id] = free;
  }

  const wantedSource = (material: string) =>
    sourceIndex.get(material)?.find((s) => s.item === wanted[material]);
  const sources = (material: string) =>
    (sourceIndex.get(material) ?? []).filter(
      (s) => chosen[material]?.includes(s.item) || s.item === wanted[material],
    );
  const run = (planned: Counts, extend: boolean) =>
    expand(catalog, item, quantity, choices, inventory, {
      planned,
      available,
      sources,
      wanted: wantedSource,
      extend,
    });

  // By-products found late can serve earlier branches, so repeat until nothing is added.
  let planned: Counts = new Map();
  let result = run(planned, true);
  const total = (counts: Counts) => [...counts.values()].reduce((a, b) => a + b, 0);
  while (total(result.dismantled) > total(planned)) {
    planned = result.dismantled;
    result = run(planned, true);
  }

  // Those by-products may have made some of the dismantling unnecessary.
  const unmet = (node: TreeNode): number =>
    (sources(node.item).length > 0 ? node.missing + node.expected : 0) +
    node.children.reduce((sum, child) => sum + unmet(child), 0);
  const target = unmet(result.root);
  for (const [id, count] of planned) {
    let low = 0;
    let high = count;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (unmet(run(new Map(planned).set(id, middle), false).root) <= target) high = middle;
      else low = middle + 1;
    }
    planned = new Map(planned).set(id, high);
  }

  const { root, found } = run(planned, false);
  const dismantle = [...new Set([...planned.keys(), ...found.keys()])]
    .map((id) => ({ item: id, count: planned.get(id) ?? 0, find: found.get(id) ?? 0 }))
    .filter(({ count, find }) => count + find > 0);
  return { root, dismantle, available, sourceIndex };
}

/** The inventory alone does not cover this node. */
export const isShort = (node: Shortfall) => shortfall(node) > 0;

type Shortfall = Pick<TreeNode, "missing" | "salvaged" | "expected">;

/** How many the inventory lacks before dismantling. */
export const shortfall = (node: Shortfall) => node.missing + node.salvaged + node.expected;

/** Everything needed to craft this node right now is in the inventory. */
export function isReady(node: TreeNode): boolean {
  return node.missing > 0 && node.children.length > 0 && !node.children.some(isShort);
}

/**
 * Totals of the basic resources; branches covered by owned items need nothing. Items that have to
 * be found for dismantling are listed too.
 */
export function shoppingList(root: TreeNode, dismantle: Plan["dismantle"] = []): ShoppingItem[] {
  const totals = new Map<string, ShoppingItem>();
  const totalOf = (item: string) => {
    const total = totals.get(item) ?? {
      item,
      needed: 0,
      owned: 0,
      salvaged: 0,
      expected: 0,
      missing: 0,
    };
    totals.set(item, total);
    return total;
  };
  const visit = (node: TreeNode) => {
    if (node.covered) return;
    if (node.recipe) return node.children.forEach(visit);
    const total = totalOf(node.item);
    total.needed += node.needed;
    total.owned += node.owned + node.spare;
    total.salvaged += node.salvaged;
    total.expected += node.expected;
    total.missing += node.missing;
  };
  visit(root);
  for (const { item, count, find } of dismantle) {
    if (find === 0) continue;
    const toDismantle = !totals.has(item);
    const total = totalOf(item);
    if (toDismantle) total.toDismantle = true;
    total.needed += count + find;
    total.owned += count;
    total.missing += find;
  }
  return [...totals.values()];
}

export interface Unobtainable {
  /** Tree rows, by path. */
  paths: Set<string>;
  /** Basic resources, by item. */
  resources: Set<string>;
}

/**
 * Missing nodes that cannot be had from the inventory, neither by crafting nor by dismantling.
 * `best` is the same tree with every source switched on, as the player may not have chosen any yet.
 */
export function findUnobtainable(root: TreeNode, best: TreeNode): Unobtainable {
  const obtainable = new Set<string>();
  const check = (node: TreeNode): boolean => {
    const children = node.children.map(check);
    const ok =
      node.expected === 0 &&
      (node.missing === 0 || (children.length > 0 && children.every(Boolean)));
    if (ok) obtainable.add(node.path);
    return ok;
  };
  check(root);
  check(best);

  const result: Unobtainable = { paths: new Set(), resources: new Set() };
  const collect = (node: TreeNode) => {
    if (node.missing + node.expected > 0 && !obtainable.has(node.path)) {
      result.paths.add(node.path);
      if (node.children.length === 0) result.resources.add(node.item);
    }
    node.children.forEach(collect);
  };
  collect(root);
  return result;
}

export function findNode(root: TreeNode, path: string): TreeNode | undefined {
  if (root.path === path) return root;
  const child = root.children.find((c) => path === c.path || path.startsWith(`${c.path}/`));
  return child && findNode(child, path);
}
