import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CraftingTree } from "./components/CraftingTree";
import { InventoryBar } from "./components/InventoryBar";
import { ItemSearch } from "./components/ItemSearch";
import { ShoppingList } from "./components/ShoppingList";
import { allSources, sourceIndex as buildSourceIndex } from "./lib/dismantle";
import { DEFAULTS, loadSettings, saveSettings, type Settings } from "./lib/settings";
import { findUnobtainable, planCraft, shoppingList } from "./lib/tree";
import type { Catalog, ChosenSources, Choices, Stock, WantedSources } from "./lib/types";
import { useInventory } from "./useInventory";

type Update = (patch: Partial<Settings>) => void;

const pickFolder = (title: string) => open({ directory: true, title });

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadSettings()
      .catch(() => DEFAULTS)
      .then(setSettings);
  }, []);

  useEffect(() => {
    if (settings) void saveSettings(settings);
  }, [settings]);

  const update: Update = useCallback(
    (patch) => setSettings((s) => (s ? { ...s, ...patch } : s)),
    [],
  );

  const gamePath = settings?.gamePath;
  useEffect(() => {
    if (gamePath === undefined) return;
    setError(null);
    invoke<Catalog>("load_catalog", { path: gamePath }).then(setCatalog, (e) =>
      setError(String(e)),
    );
  }, [gamePath]);

  if (error) {
    return (
      <main className="message">
        <h1>Recipes could not be loaded</h1>
        <p role="alert">{error}</p>
        <p>Recipes are read from your installed game. Choose the folder it is installed in.</p>
        <button
          className="primary"
          onClick={async () => {
            const path = await pickFolder("Choose The Witcher 3 folder");
            if (path) update({ gamePath: path });
          }}
        >
          Choose game folder
        </button>
      </main>
    );
  }
  if (!settings || !catalog) {
    return (
      <main className="message">
        <p role="status">Reading recipes from the game…</p>
      </main>
    );
  }
  return <Crafting catalog={catalog} settings={settings} update={update} />;
}

function Crafting(props: { catalog: Catalog; settings: Settings; update: Update }) {
  const { catalog, settings, update } = props;
  const { choices, overrides, sources, wanted } = settings;
  const [quantity, setQuantity] = useState(1);
  const saves = useInventory(settings.savesPath, settings.save);

  const item = catalog.recipes[settings.item] ? settings.item : DEFAULTS.item;
  const stock = useMemo<Stock>(
    () => (settings.useInventory ? { ...saves.inventory.items, ...overrides } : {}),
    [settings.useInventory, saves.inventory, overrides],
  );
  const { equipped } = saves.inventory;
  const sourceIndex = useMemo(() => buildSourceIndex(catalog), [catalog]);
  const evaluate = useCallback(
    (choices: Choices) => {
      const plan = (sources: ChosenSources, wanted?: WantedSources) =>
        planCraft(catalog, item, quantity, choices, stock, equipped, sourceIndex, sources, wanted);
      const result = plan(sources, wanted);
      const best = plan(allSources(sourceIndex));
      const unobtainable = findUnobtainable(result.root, best.root);
      result.dismantle.forEach((d) => d.find > 0 && unobtainable.resources.add(d.item));
      return { ...result, unobtainable };
    },
    [catalog, item, quantity, stock, equipped, sourceIndex, sources, wanted],
  );
  const { root, dismantle, available, unobtainable } = useMemo(
    () => evaluate(choices),
    [evaluate, choices],
  );
  // What the tree would be with another recipe, worked out only for the rows that show it.
  const alternative = useMemo(() => {
    const known = new Map<string, ReturnType<typeof evaluate>>();
    return (id: string, recipe: string) => {
      const key = `${id}|${recipe}`;
      const result = known.get(key) ?? evaluate({ ...choices, [id]: recipe });
      known.set(key, result);
      return { root: result.root, unobtainable: result.unobtainable.paths };
    };
  }, [evaluate, choices]);
  const shopping = useMemo(() => shoppingList(root, dismantle), [root, dismantle]);
  const { name } = catalog.items[item];

  const stockProps = {
    stock,
    overrides: settings.useInventory ? overrides : {},
    onStockChange: (id: string, value: number | null) => {
      const next = { ...overrides };
      if (value === null) delete next[id];
      else next[id] = value;
      // Correcting a quantity only makes sense with the inventory switched on.
      update({ overrides: next, useInventory: true });
    },
  };

  const sourceProps = {
    sourceIndex,
    available,
    isChosen: (material: string, source: string) =>
      wanted[material] === source || (sources[material]?.includes(source) ?? false),
    onSourceChange: (material: string, source: string, use: boolean) => {
      const others = (sources[material] ?? []).filter((s) => s !== source);
      const { [material]: previous, ...otherWanted } = wanted;
      // Something not owned has to be found, which makes sense for one item per material.
      const find = use && !available[source];
      const keep = previous !== undefined && previous !== source;
      update({
        sources: { ...sources, [material]: use && !find ? [...others, source] : others },
        wanted: find ? { ...wanted, [material]: source } : keep ? wanted : otherWanted,
      });
    },
  };

  return (
    <>
      <header>
        <ItemSearch
          catalog={catalog}
          onSelect={(id) => {
            update({ item: id });
            setQuantity(1);
          }}
        />
        <InventoryBar
          saves={saves.saves}
          selected={settings.save}
          loaded={saves.loaded}
          error={saves.error}
          useInventory={settings.useInventory}
          overrideCount={Object.keys(overrides).length}
          onSelect={(save) => update({ save })}
          onUseInventory={(useInventory) => update({ useInventory })}
          onResetOverrides={() => update({ overrides: {} })}
          onPickFolder={async () => {
            const path = await pickFolder("Choose the save folder (gamesaves)");
            if (path) update({ savesPath: path, save: null });
          }}
        />
      </header>
      <main className="layout">
        <div>
          <div className="title">
            <h1>{name}</h1>
            <label>
              Quantity
              <input
                type="number"
                min={1}
                max={999}
                value={quantity}
                onChange={(e) =>
                  setQuantity(Math.min(999, Math.max(1, Math.floor(Number(e.target.value)) || 1)))
                }
              />
            </label>
          </div>
          <CraftingTree
            catalog={catalog}
            root={root}
            dismantle={dismantle}
            unobtainable={unobtainable.paths}
            alternative={alternative}
            onChoice={(id, recipe) => update({ choices: { ...choices, [id]: recipe } })}
            {...stockProps}
            {...sourceProps}
          />
        </div>
        <ShoppingList
          catalog={catalog}
          items={shopping}
          unobtainable={unobtainable.resources}
          dismantle={dismantle}
          hideComplete={settings.hideComplete}
          onHideComplete={(hideComplete) => update({ hideComplete })}
          {...stockProps}
          {...sourceProps}
        />
      </main>
      <footer className="credit">
        Icons by Lorc, Delapouite and sbed from game-icons.net, CC BY 3.0, recoloured
      </footer>
    </>
  );
}
