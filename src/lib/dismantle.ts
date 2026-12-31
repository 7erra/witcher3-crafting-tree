import type { Plan } from "./tree";
import type { Catalog, ChosenSources, Stock } from "./types";

export interface Source {
  item: string;
  /** How much of the material one item gives. */
  yield: number;
}

export interface ListedSource extends Source {
  name: string;
  /** How many are free to dismantle. */
  have: number;
}

/** Material -> items that can be dismantled for it, best yield first. */
export type SourceIndex = Map<string, Source[]>;

export function sourceIndex(catalog: Catalog): SourceIndex {
  const index: SourceIndex = new Map();
  for (const [item, { parts }] of Object.entries(catalog.dismantle)) {
    // A part can be listed twice.
    const yields = new Map<string, number>();
    for (const p of parts) yields.set(p.item, (yields.get(p.item) ?? 0) + p.quantity);
    for (const [material, amount] of yields) {
      const sources = index.get(material) ?? [];
      sources.push({ item, yield: amount });
      index.set(material, sources);
    }
  }
  const name = (s: Source) => catalog.items[s.item].name;
  for (const sources of index.values()) {
    sources.sort((a, b) => b.yield - a.yield || name(a).localeCompare(name(b)));
  }
  return index;
}

/** Available sources first, then the others, each by yield. */
export function listSources(catalog: Catalog, sources: Source[], available: Stock): ListedSource[] {
  const owned: ListedSource[] = [];
  // Variants can share a name and yield; list those once unless they are owned.
  const others = new Map<string, ListedSource>();
  for (const source of sources) {
    const have = available[source.item] ?? 0;
    const { name } = catalog.items[source.item];
    const key = `${name}|${source.yield}`;
    if (have > 0) owned.push({ ...source, name, have });
    else if (!others.has(key)) others.set(key, { ...source, name, have });
  }
  return [...owned, ...others.values()];
}

/** Every source of every material, as if the player had ticked them all. */
export function allSources(index: SourceIndex): ChosenSources {
  return Object.fromEntries([...index].map(([m, sources]) => [m, sources.map((s) => s.item)]));
}

/** How many of a source it takes to cover `short` of its material; as planned if it is chosen. */
export function sourceAmounts(
  source: ListedSource,
  short: number,
  chosen: boolean,
  dismantle: Plan["dismantle"],
) {
  const { have } = source;
  const plan = dismantle.find((d) => d.item === source.item) ?? { count: 0, find: 0 };
  if (chosen) return { have, need: plan.count + plan.find, missing: plan.find };
  const need = Math.ceil(short / source.yield);
  return { have, need, missing: Math.max(0, need - have) };
}

export const sourceNote = (source: ListedSource, short: number) =>
  `Gives ${source.yield} each${short === 0 ? "\nNot needed, you have enough" : ""}`;
