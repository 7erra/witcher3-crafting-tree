import type { Catalog, Choices, Recipe, Stock } from "./types";

/** Recipe choice meaning "find or buy it instead of crafting it". */
export const GATHER = "gather";

export interface TreeNode {
  /** Position in the tree; unique and stable while the recipes stay the same. */
  path: string;
  item: string;
  needed: number;
  /** Taken from the inventory. */
  owned: number;
  /** Left over from an earlier craft that yields more than one. */
  spare: number;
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
  missing: number;
}

export function chosenRecipe(catalog: Catalog, item: string, choices: Choices): Recipe | undefined {
  const choice = choices[item];
  if (choice === GATHER) return undefined;
  const recipes = catalog.recipes[item];
  return recipes?.find((r) => r.id === choice) ?? recipes?.[0];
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
  const stock = new Map(Object.entries(inventory));
  const spares = new Map<string, number>();
  const take = (from: Map<string, number>, id: string, wanted: number) => {
    const taken = Math.min(wanted, from.get(id) ?? 0);
    if (taken > 0) from.set(id, from.get(id)! - taken);
    return taken;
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
    const missing = covered ? 0 : needed - spare - owned;

    // Recipes can be circular; stop where an item would need itself.
    const recipe = ancestors.includes(id)
      ? undefined
      : chosenRecipe(catalog, id, isRoot && choices[id] === GATHER ? {} : choices);
    const childrenCovered = covered || missing === 0;
    // Covered nodes still show what the full recipe would take.
    const crafts = recipe ? Math.ceil((childrenCovered ? needed : missing) / recipe.output) : 0;
    const children =
      recipe?.ingredients.map((part, i) =>
        visit(part.item, part.quantity * crafts, `${path}/${i}`, [...ancestors, id], childrenCovered),
      ) ?? [];
    if (recipe && !childrenCovered) {
      const extra = crafts * recipe.output - missing;
      if (extra > 0) spares.set(id, (spares.get(id) ?? 0) + extra);
    }
    return { path, item: id, needed, owned, spare, missing, recipe, children, covered };
  };

  return visit(item, quantity, "0", [], false);
}

/** Everything needed to craft this node right now is in the inventory. */
export function isReady(node: TreeNode): boolean {
  return node.missing > 0 && node.children.length > 0 && node.children.every((c) => c.missing === 0);
}

/** Totals of the basic resources; branches covered by owned items need nothing. */
export function shoppingList(root: TreeNode): ShoppingItem[] {
  const totals = new Map<string, ShoppingItem>();
  const visit = (node: TreeNode) => {
    if (node.covered) return;
    if (node.recipe) return node.children.forEach(visit);
    const total = totals.get(node.item) ?? { item: node.item, needed: 0, owned: 0, missing: 0 };
    total.needed += node.needed;
    total.owned += node.owned + node.spare;
    total.missing += node.missing;
    totals.set(node.item, total);
  };
  visit(root);
  return [...totals.values()];
}
