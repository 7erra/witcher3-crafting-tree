import { describe, expect, it } from "vitest";
import { allSources, sourceIndex, listSources } from "./dismantle";
import { buildTree, findUnobtainable, isReady, planCraft, shoppingList } from "./tree";
import type { Catalog, ChosenSources, Choices, Stock } from "./types";

type Def = [id: string, output: number, parts: Record<string, number>];

function catalog(
  defs: Record<string, Def[]>,
  scrap: Record<string, Record<string, number>> = {},
): Catalog {
  return {
    gamePath: "",
    items: Object.fromEntries(Object.keys(scrap).map((id) => [id, { name: id, category: "" }])),
    dismantle: Object.fromEntries(
      Object.entries(scrap).map(([id, parts]) => [
        id,
        {
          parts: Object.entries(parts).map(([item, quantity]) => ({ item, quantity })),
        },
      ]),
    ),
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
    expect(shoppingList(tree)).toEqual([
      { item: "mineral", needed: 40, owned: 0, salvaged: 0, expected: 0, missing: 40 },
    ]);
    expect(tree.children[0]).toMatchObject({ owned: 1, missing: 0, covered: false });
    // Still shown for reference, with the full amounts.
    expect(tree.children[0].children[1]).toMatchObject({
      item: "leather",
      needed: 3,
      covered: true,
    });
  });

  it("does not spend stock on covered branches", () => {
    expect(missing("armor2", { armor1: 1, plate: 2 })).toEqual({});
  });

  it("always crafts the root", () => {
    expect(missing("plate", { plate: 5 })).toEqual({ mineral: 20 });
  });

  it("follows the chosen recipe and ignores unknown ones", () => {
    expect(missing("plate", {}, { ingot: "fromOre" })).toEqual({ ore: 4 });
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

describe("planCraft", () => {
  const c = catalog(
    {
      sword: [["sword", 1, { grip: 1, acid: 8, ingot: 2 }]],
      grip: [["grip", 1, { leather: 4 }]],
      ingot: [["ingot", 1, { ore: 2 }]],
    },
    {
      gland: { acid: 3 },
      claw: { acid: 2, leather: 1 },
      oldSword: { ingot: 1, leather: 2 },
      ingot: { ore: 2 },
      leather: { strap: 4 },
    },
  );
  const plan = (
    stock: Stock,
    chosen: ChosenSources,
    equipped: Stock = {},
    wanted: Record<string, string> = {},
  ) => {
    const p = planCraft(c, "sword", 1, {}, stock, equipped, sourceIndex(c), chosen, wanted);
    return {
      ...p,
      counts: Object.fromEntries(p.dismantle.map((d) => [d.item, d.count])),
      missing: Object.fromEntries(
        shoppingList(p.root)
          .filter((s) => s.missing > 0)
          .map((s) => [s.item, s.missing]),
      ),
    };
  };

  it("changes nothing until a source is switched on", () => {
    const p = plan({ gland: 5 }, {});
    expect(p.counts).toEqual({});
    expect(p.root).toEqual(buildTree(c, "sword", 1, {}, { gland: 5 }));
    expect(p.available).toEqual({ gland: 5 });
  });

  it("dismantles only as many as needed", () => {
    const p = plan({ gland: 5 }, { acid: ["gland"] });
    expect(p.counts).toEqual({ gland: 3 });
    expect(p.missing).toEqual({ leather: 4, ore: 4 });
    expect(shoppingList(p.root).find((s) => s.item === "acid")).toMatchObject({
      owned: 0,
      salvaged: 8,
      missing: 0,
    });
  });

  it("uses what is there when it is not enough, best yield first", () => {
    const p = plan({ gland: 1, claw: 2 }, { acid: ["claw", "gland"] });
    expect(p.counts).toEqual({ gland: 1, claw: 2 });
    expect(p.missing.acid).toBe(1);
  });

  it("lets earlier branches use by-products of later ones", () => {
    // Leather is visited before acid, whose claws give one leather each.
    const p = plan({ claw: 4 }, { acid: ["claw"] });
    expect(p.missing).toEqual({ ore: 4 });
  });

  it("drops dismantling that by-products make unnecessary", () => {
    const p = plan({ claw: 4, oldSword: 2 }, { acid: ["claw"], leather: ["oldSword"] });
    expect(p.counts).toEqual({ claw: 4 });
  });

  it("can replace crafted parts", () => {
    const p = plan({ oldSword: 2 }, { ingot: ["oldSword"] });
    expect(p.counts).toEqual({ oldSword: 2 });
    expect(p.missing).toEqual({ acid: 8 });
  });

  it("never touches equipped items or what the recipe uses", () => {
    expect(plan({ oldSword: 1 }, { ingot: ["oldSword"] }, { oldSword: 1 }).counts).toEqual({});
    const p = plan({ ingot: 1 }, { ore: ["ingot"] });
    expect(p.available).toEqual({});
    expect(p.missing.ore).toBe(2);
  });

  it("is not counted twice once the materials are in the inventory", () => {
    const p = plan({ gland: 2, acid: 9 }, { acid: ["gland"] });
    expect(p.counts).toEqual({});
    expect(p.missing.acid).toBeUndefined();
  });

  it("does not call something craftable before the dismantling is done", () => {
    const p = plan({ gland: 3, grip: 1, ingot: 2 }, { acid: ["gland"] });
    expect(p.root.children.every((n) => n.missing === 0)).toBe(true);
    expect(isReady(p.root)).toBe(false);
  });

  it("lists available sources first", () => {
    expect(listSources(c, sourceIndex(c).get("acid")!, { claw: 2 })).toEqual([
      { item: "claw", name: "claw", yield: 2, have: 2 },
      { item: "gland", name: "gland", yield: 3, have: 0 },
    ]);
  });

  it("tells what cannot be had from the inventory", () => {
    const red = (stock: Stock) => {
      const best = planCraft(
        c,
        "sword",
        1,
        {},
        stock,
        {},
        sourceIndex(c),
        allSources(sourceIndex(c)),
      );
      const { paths, resources } = findUnobtainable(plan(stock, {}).root, best.root);
      const items: string[] = [];
      const collect = (n: ReturnType<typeof buildTree>) => {
        if (paths.has(n.path)) items.push(n.item);
        n.children.forEach(collect);
      };
      collect(plan(stock, {}).root);
      return { items, resources: [...resources] };
    };
    // One resource short makes everything above it red, but not its siblings.
    expect(red({ leather: 4, acid: 8, ore: 3 })).toEqual({
      items: ["sword", "ingot", "ore"],
      resources: ["ore"],
    });
    expect(red({ leather: 4, acid: 8, ore: 4 }).items).toEqual([]);
    // Dismantling counts before it is switched on, but only if there is enough of it.
    expect(red({ leather: 4, gland: 3, ore: 4 }).items).toEqual([]);
    expect(red({ leather: 4, gland: 2, ore: 4 }).items).toEqual(["sword", "acid"]);
  });

  it("asks to find a wanted source instead of the ingredients", () => {
    const p = plan({}, {}, {}, { ingot: "oldSword" });
    expect(p.dismantle).toEqual([{ item: "oldSword", count: 0, find: 2 }]);
    expect(p.root.children.find((n) => n.item === "ingot")).toMatchObject({
      expected: 2,
      missing: 0,
      salvaged: 0,
    });
    const list = shoppingList(p.root, p.dismantle);
    expect(list.find((s) => s.item === "ore")).toBeUndefined();
    expect(list.find((s) => s.item === "oldSword")).toMatchObject({
      needed: 2,
      missing: 2,
      toDismantle: true,
    });
    // Not there yet, so nothing that depends on it can be made.
    const best = planCraft(c, "sword", 1, {}, {}, {}, sourceIndex(c), allSources(sourceIndex(c)));
    expect(findUnobtainable(p.root, best.root).paths).toContain("0");
    expect(isReady(p.root)).toBe(false);
  });

  it("needs fewer wanted sources as they are found", () => {
    const some = plan({ oldSword: 1 }, {}, {}, { ingot: "oldSword" });
    expect(some.dismantle).toEqual([{ item: "oldSword", count: 1, find: 1 }]);
    const all = plan({ oldSword: 2 }, {}, {}, { ingot: "oldSword" });
    expect(all.dismantle).toEqual([{ item: "oldSword", count: 2, find: 0 }]);
    // Ticked sources that are there come first.
    const both = plan({ claw: 1 }, { acid: ["claw"] }, {}, { acid: "gland" });
    expect(both.dismantle).toEqual([
      { item: "claw", count: 1, find: 0 },
      { item: "gland", count: 0, find: 2 },
    ]);
  });

  it("does not offer items that are being crafted from the material", () => {
    // Ingots are made from ore, so taking them apart for ore would go in circles.
    const p = plan({}, {}, {}, { ore: "ingot" });
    expect(p.sourceIndex.get("ore")).toEqual([]);
    expect(p.dismantle).toEqual([]);
    expect(p.missing.ore).toBe(4);
    expect(p.sourceIndex.get("ingot")).toHaveLength(1);
    // Fine again when no ingots have to be made.
    expect(plan({ ingot: 5 }, {}).sourceIndex.get("ore")).toHaveLength(1);
  });
});
