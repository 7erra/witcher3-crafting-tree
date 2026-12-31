interface Props {
  name: string;
  /** Null for rows with nothing below them. */
  open: boolean | null;
  onToggle: () => void;
}

/** The first cell of a tree row. */
export function Toggle({ name, open, onToggle }: Props) {
  if (open === null) return <span className="toggle leaf" aria-hidden />;
  return (
    <button
      className="toggle"
      aria-expanded={open}
      aria-label={`${open ? "Collapse" : "Expand"} ${name}`}
      onClick={onToggle}
    >
      <span aria-hidden>{open ? "−" : "+"}</span>
    </button>
  );
}
