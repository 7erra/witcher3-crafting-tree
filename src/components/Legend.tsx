const COLORS = [
  ["owned", "Owned", "You have enough"],
  ["obtainable", "Craftable", "You can craft it, or get it by dismantling, from what you own"],
  ["unobtainable", "Missing", "Something has to be found first"],
];

/** Explains the main row colors of both trees. */
export function Legend() {
  return (
    <ul className="legend" aria-label="Colors">
      {COLORS.map(([color, label, explanation]) => (
        <li key={color} className={`tip ${color}`} data-tip={explanation}>
          {label}
        </li>
      ))}
    </ul>
  );
}
