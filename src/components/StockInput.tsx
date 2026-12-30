import { useState } from "react";

interface Props {
  name: string;
  value: number;
  overridden: boolean;
  onChange: (value: number | null) => void;
}

/** Total owned of an item. Typing corrects it; clearing the field returns to the save's value. */
export function StockInput({ name, value, overridden, onChange }: Props) {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const parsed = Number.parseInt(draft, 10);
    if (draft.trim() === "") onChange(null);
    else if (parsed >= 0 && parsed !== value) onChange(parsed);
    setDraft(null);
  };

  return (
    <input
      className={overridden ? "stock overridden" : "stock"}
      type="number"
      min={0}
      aria-label={`${name} in inventory`}
      title={
        overridden
          ? "Corrected by you. Clear the field to use the save's value."
          : "In your inventory. Type to correct."
      }
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}
