export const AMOUNTS_TITLE = "Have/need/missing";
export const USED_ELSEWHERE = "Some of what you have is used elsewhere";

interface Props {
  have: number;
  need: number;
  missing: number;
  /** Second line of the tooltip. */
  note?: string;
}

/** For example 1/3/2: you have 1, need 3, and 2 are missing. */
export function Amounts({ have, need, missing, note }: Props) {
  const label = `Have ${have}, need ${need}, missing ${missing}${note ? `\n${note}` : ""}`;
  return (
    <span className="amounts tip" role="img" aria-label={label} data-tip={label}>
      {have}/{need}/{missing}
    </span>
  );
}
