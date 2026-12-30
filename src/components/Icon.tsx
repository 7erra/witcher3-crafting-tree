import type { ReactNode } from "react";
import { ICON_PATHS } from "./iconPaths";

export type IconName = keyof typeof ICON_PATHS;

/** Decorative; the surrounding `Tip` or button carries the label. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 512 512" aria-hidden>
      <path d={ICON_PATHS[name]} fill="currentColor" />
    </svg>
  );
}

/** The plus or minus of the row buttons, on stacked boxes to mean "all". */
export function ToggleAllIcon({ expand }: { expand: boolean }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M3 17V3h14" opacity="0.6" />
      <rect x="7" y="7" width="15" height="15" rx="1.5" />
      <path d={expand ? "M10.5 14.5h8M14.5 10.5v8" : "M10.5 14.5h8"} />
    </svg>
  );
}

/** Content whose meaning is shown on hover and read out by screen readers. */
export function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="tip" role="img" aria-label={label} data-tip={label}>
      {children}
    </span>
  );
}

const CRAFTSMEN: Record<string, IconName[]> = {
  Blacksmith: ["broadsword"],
  Armorer: ["breastplate"],
  "Blacksmith or armorer": ["broadsword", "breastplate"],
};

const LEVELS = ["Amateur", "Journeyman", "Master", "Grandmaster"];

/** Names without an icon, for example after a game update, are shown as text. */
export function Craftsman({ name }: { name: string }) {
  const icons = CRAFTSMEN[name];
  if (!icons) return <>{name}</>;
  return (
    <Tip label={name}>
      {icons.map((icon) => (
        <Icon key={icon} name={icon} />
      ))}
    </Tip>
  );
}

/** One to four chevrons, like a military rank. */
export function Level({ name }: { name: string }) {
  const rank = LEVELS.indexOf(name) + 1;
  if (rank === 0) return <>{name}</>;
  const top = 12 - (rank * 4 + 1) / 2;
  return (
    <Tip label={name}>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden>
        {Array.from({ length: rank }, (_, i) => (
          <path
            key={i}
            d={`M4 ${top + i * 4.6 + 3}l8 -4l8 4`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
          />
        ))}
      </svg>
    </Tip>
  );
}
