import type { Plan } from "../lib/tree";
import type { Catalog } from "../lib/types";
import { Icon } from "./Icon";

/** What to take to the craftsman. */
export function DismantlePlan({ catalog, items }: { catalog: Catalog; items: Plan["dismantle"] }) {
  if (items.length === 0) return null;
  return (
    <section className="dismantle-plan" aria-labelledby="dismantle-title">
      <h2 id="dismantle-title">
        <Icon name="recycle" /> To dismantle
      </h2>
      <ul>
        {items.map(({ item, count, find }) => (
          <li key={item}>
            {count + find}× {catalog.items[item].name}
            {find > 0 && (
              <span className="to-find"> ({count > 0 ? `find ${find} more` : "to find"})</span>
            )}
          </li>
        ))}
      </ul>
      <p className="muted">
        Go to a Master or Grandmaster craftsman. Others return fewer materials.
      </p>
    </section>
  );
}
