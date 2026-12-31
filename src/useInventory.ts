import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import type { Inventory, SaveInfo } from "./lib/types";

const EMPTY: Inventory = { items: {}, equipped: {} };

/** Keeps the save list and the selected save's inventory current while the game is running. */
export function useInventory(dir: string | null, selected: string | null) {
  const [revision, setRevision] = useState(0);
  const [saves, setSaves] = useState<SaveInfo[]>([]);
  const [inventory, setInventory] = useState(EMPTY);
  const [loaded, setLoaded] = useState<SaveInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setRevision((r) => r + 1);
    const unlisten = listen("saves-changed", refresh);
    // Covers custom folders, which the backend does not watch.
    window.addEventListener("focus", refresh);
    return () => {
      void unlisten.then((stop) => stop());
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    let stale = false;
    void (async () => {
      try {
        const list = await invoke<SaveInfo[]>("list_saves", { dir });
        if (stale) return;
        setSaves(list);
        const save = selected ? list.find((s) => s.name === selected) : list[0];
        if (!save) throw selected ? "The selected save no longer exists" : "No saves found";
        const items = await invoke<Inventory>("load_inventory", { dir, name: save.name });
        if (stale) return;
        setInventory(items);
        setLoaded(save);
        setError(null);
      } catch (e) {
        if (stale) return;
        // Do not keep showing numbers from a different save.
        setInventory(EMPTY);
        setLoaded(null);
        setError(String(e));
      }
    })();
    return () => {
      stale = true;
    };
  }, [dir, selected, revision]);

  return { saves, inventory, loaded, error };
}
