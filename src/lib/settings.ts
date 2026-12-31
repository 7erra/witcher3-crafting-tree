import { load } from "@tauri-apps/plugin-store";
import type { ChosenSources, Choices, Stock, WantedSources } from "./types";

export interface Settings {
  item: string;
  choices: Choices;
  sources: ChosenSources;
  wanted: WantedSources;
  /** Manual quantities that replace those from the save. */
  overrides: Stock;
  useInventory: boolean;
  hideComplete: boolean;
  /** Null means "always the newest". */
  save: string | null;
  gamePath: string | null;
  savesPath: string | null;
}

export const DEFAULTS: Settings = {
  item: "Bear Armor 4", // Grandmaster Ursine armor
  choices: {},
  sources: {},
  wanted: {},
  overrides: {},
  useInventory: true,
  hideComplete: false,
  save: null,
  gamePath: null,
  savesPath: null,
};

const store = load("settings.json", { defaults: {}, autoSave: 200 });

export async function loadSettings(): Promise<Settings> {
  return { ...DEFAULTS, ...(await (await store).get<Partial<Settings>>("settings")) };
}

export async function saveSettings(settings: Settings) {
  await (await store).set("settings", settings);
}
