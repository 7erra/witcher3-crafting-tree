import type { SaveInfo } from "../lib/types";

interface Props {
  saves: SaveInfo[];
  selected: string | null;
  /** The save actually loaded, once reading has finished. */
  loaded: SaveInfo | null;
  error: string | null;
  useInventory: boolean;
  onSelect: (name: string | null) => void;
  onUseInventory: (use: boolean) => void;
  onPickFolder: () => void;
}

const formatDate = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const label = (save: SaveInfo) => {
  const kind = save.name
    .split("_")[0]
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return `${formatDate(save.modified)}, ${kind}`;
};

export function InventoryBar(props: Props) {
  const { saves, selected, loaded, error, useInventory } = props;
  return (
    <div className="inventory">
      <label className="check">
        <input
          type="checkbox"
          checked={useInventory}
          onChange={(e) => props.onUseInventory(e.target.checked)}
        />
        Use my inventory
      </label>
      {saves.length > 0 && (
        <select
          aria-label="Save to read the inventory from"
          disabled={!useInventory}
          value={selected ?? ""}
          onChange={(e) => props.onSelect(e.target.value || null)}
        >
          <option value="">Newest save</option>
          {saves.map((s) => (
            <option key={s.name} value={s.name}>
              {label(s)}
            </option>
          ))}
        </select>
      )}
      {error ? (
        <span className="error" role="alert">
          {error}. <button onClick={props.onPickFolder}>Choose save folder</button>
        </span>
      ) : (
        loaded && <span className="muted">Read from save of {formatDate(loaded.modified)}</span>
      )}
    </div>
  );
}
