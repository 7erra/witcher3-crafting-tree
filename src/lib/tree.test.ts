import { describe, expect, it } from "vitest";
import { GATHER, buildTree, isReady, shoppingList } from "./tree";
import type { Catalog, Choices, Stock } from "./types";

type Def = [id: string, output: number, parts: Record<string, number>];

function catalog(defs: Record<string, Def[]>): Catalog {
  return {
    gamePath: "",
    items: {},
    recipes: Object.fromEntries(
      Object.entries(defs).map(([item, recipes]) => [
        item,
        recipes.map(([id, output, parts]) => ({
          id,
          output,
          craftsman: null,
          level: null,
          ingredients: Object.entries(parts).map(([item, quantity]) => ({ item, quantity })),
        })),
      ]),
    ),
  };
}

const game = catalog({
  armor2: [["armor2", 1, { armor1: 1, plate: 2 }]],
  armor1: [["armor1", 1, { plate: 1, leather: 3 }]],
  plate: [["plate", 1, { ingot: 2 }]],
  ingot: [
    ["fromMineral", 1, { mineral: 10 }],
    ["fromOre", 1, { ore: 2 }],
  ],
});

const missing = (item: string, stock: Stock = {}, choices: Choices = {}, quantity = 1, c = game) =>
  Object.fromEntries(
    shoppingList(buildTree(c, item, quantity, choices, stock)).map((s) => [s.item, s.missing]),
  );

describe("buildTree", () => {
  it("multiplies quantities through every level", () => {
    expect(missing("armor2")).toEqual({ mineral: 60, leather: 3 });
    expect(missing("armor2", {}, {}, 2)).toEqual({ mineral: 120, leather: 6 });
  });

  it("shares one stock between branches", () => {
    // Three plates are needed in total, across two branches.
    expect(missing("armor2", { plate: 2 })).toEqual({ mineral: 20, leather: 3 });
    expect(missing("armor2", { ingot: 1 })).toEqual({ mineral: 50, leather: 3 });
  });

  it("drops the whole subtree of an owned intermediate", () => {
    const tree = buildTree(game, "armor2", 1, {}, { armor1: 1 });
    expect(shoppingList(tree)).toEqual([{ item: "mineral", needed: 40, owned: 0, missing: 40 }]);
    expect(tree.children[0]).toMatchObject({ owned: 1, missing: 0, covered: false });
    // Still shown for reference, with the full amounts.
    expect(tree.children[0].children[1]).toMatchObject({ item: "leather", needed: 3, covered: true });
  });

  it("does not spend stock on covered branches", () => {
    expect(missing("armor2", { armor1: 1, plate: 2 })).toEqual({});
  });

  it("always crafts the root", () => {
    expect(missing("plate", { plate: 5 })).toEqual({ mineral: 20 });
    expect(missing("plate", {}, { plate: GATHER })).toEqual({ mineral: 20 });
  });

  it("follows the chosen recipe or stops at gathered items", () => {
    expect(missing("plate", {}, { ingot: "fromOre" })).toEqual({ ore: 4 });
    expect(missing("plate", {}, { ingot: GATHER })).toEqual({ ingot: 2 });
    expect(missing("plate", {}, { ingot: "removed by a patch" })).toEqual({ mineral: 20 });
  });

  it("reuses leftovers of recipes that yield several", () => {
    const c = catalog({
      set: [["set", 1, { a: 1, b: 1 }]],
      a: [["a", 1, { bolt: 3 }]],
      b: [["b", 1, { bolt: 2 }]],
      bolt: [["bolt", 5, { iron: 1 }]],
    });
    expect(missing("set", {}, {}, 1, c)).toEqual({ iron: 1 });
  });

  it("stops at circular recipes", () => {
    const c = catalog({ x: [["x", 1, { y: 1 }]], y: [["y", 1, { x: 1 }]] });
    expect(missing("x", {}, {}, 1, c)).toEqual({ x: 1 });
  });

  it("knows when something can be crafted now", () => {
    expect(isReady(buildTree(game, "plate", 1, {}, { ingot: 2 }))).toBe(true);
    expect(isReady(buildTree(game, "plate", 1, {}, { ingot: 1 }))).toBe(false);
  });
});
