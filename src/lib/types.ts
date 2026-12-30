export interface Ingredient {
  item: string;
  quantity: number;
}

export interface Recipe {
  id: string;
  output: number;
  ingredients: Ingredient[];
  craftsman: string | null;
  level: string | null;
}

export interface Item {
  name: string;
  category: string;
}

export interface Catalog {
  gamePath: string;
  items: Record<string, Item>;
  recipes: Record<string, Recipe[]>;
}

/** Item id -> quantity. */
export type Stock = Record<string, number>;

/** Item id -> recipe id, or GATHER to treat the item as a basic resource. */
export type Choices = Record<string, string>;

export interface SaveInfo {
  name: string;
  modified: number;
}
