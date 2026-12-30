import type { Catalog } from "./types";

export interface SearchEntry {
  id: string;
  name: string;
  /** Shown to tell apart items that share a name. */
  detail: string;
}

export function searchEntries(catalog: Catalog): SearchEntry[] {
  const ids = Object.keys(catalog.recipes);
  const counts = new Map<string, number>();
  for (const id of ids) {
    const name = catalog.items[id].name;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return ids
    .map((id) => {
      const { name, category } = catalog.items[id];
      const kind = category.replace(/_/g, " ");
      return { id, name, detail: counts.get(name)! > 1 ? `${kind} (${id})` : kind };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Matches entries containing every word; names starting with the query come first. */
export function search(entries: SearchEntry[], query: string, limit = 50): SearchEntry[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/);
  const hits = entries.filter((e) => {
    const text = `${e.name} ${e.id}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const rank = (e: SearchEntry) => (e.name.toLowerCase().startsWith(q) ? 0 : 1);
  return hits.sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}
