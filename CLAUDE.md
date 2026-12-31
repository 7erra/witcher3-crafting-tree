# Witcher 3 Crafting

Tauri 2 desktop app (Rust + React + TypeScript + Vite) that shows Witcher 3 recipes as a tree and
compares them with the inventory in the newest save. The README describes the features.

## Rules

- Game and save files are strictly read-only.
- Never commit game files or saves, and keep personal data out: the repo is public.
- The user's settings are in `%APPDATA%\com.witcher3crafting.app\settings.json`. Do not change them;
  `npm run ui-check` works on a copy in memory.

## Commands

```
npm run tauri dev                     # the app, with hot reload
npm test                              # tree and dismantling logic
npx tsc --noEmit
npm run ui-check -- --out shot.png    # screenshot and page errors; options in scripts/ui-check.mjs
cargo test                            # in src-tauri; add `-- --include-ignored` for real game and saves
npm run format                        # Prettier; use `cargo fmt` for Rust
```

After a UI change, look at screenshots at 1280x820 and at the minimum size (`--size 760x480`).

## Where things are

- `src-tauri/src/`: `bundle.rs` (game archives), `strings.rs` (names), `recipes.rs` (catalog),
  `save.rs` (inventory), `paths.rs` (finding game and saves), `lib.rs` (commands, save watcher).
  The file formats are documented there.
- `src/lib/tree.ts`: all planning. `planCraft` builds the tree, applies dismantling and leaves out
  circular sources. Change it together with `tree.test.ts`.
- `src/lib/dismantle.ts`: which items give which material.
- `src/components/`: `CraftingTree` and `ShoppingList` (the "Basic resources" pane) share `Toggle`,
  `SourceRows` and `Amounts`, so they look the same.

## Decisions to keep

- Colors: green = enough, blue = craftable or available by dismantling from what is owned, red =
  something must be found first (also when only an ingredient is), purple = covered by ticked
  dismantling, gray = not needed. The legend only lists green, blue and red.
- Quantities read have/need/missing; "have" is the whole inventory.
- Dismantling sources come last below an item, also for owned items and also when not owned.
  Weapons, armor, quest items and books are never offered.
- Choices are made in the tree itself: no dropdowns, no editable amounts, no status icons.
- Icons come from game-icons.net (CC BY 3.0). Credit the author in the README and the footer.

## Pitfalls

- Changing Rust files or `Cargo.toml` restarts a running `tauri dev` window. A second window locks
  the exe, so close it first or the rebuild fails.
- When several files change at once, Vite can cache a half-written one ("does not provide an export
  named …"). Touch the changed files again, dependencies first.
- New settings need a default in `src/lib/settings.ts`. Hot reload keeps the old state, so restart
  the window afterwards.
