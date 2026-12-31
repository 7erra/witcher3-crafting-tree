# Witcher 3 Crafting

A desktop app that shows any Witcher 3 item's full recipe tree, down to the basic resources, and
compares it with the inventory in your save.

This is an unofficial fan project, not affiliated with or endorsed by CD PROJEKT RED. It contains no
game files; you need the game installed. Game and save files are only ever read, never changed.

![Recipe tree of the Grandmaster Ursine armor beside the basic resources it needs](docs/screenshot.png)

- Recipes and names are read from your installed game (Steam and GOG are detected).
- Your inventory is read from the newest save and refreshes when the game saves.
- Where the game has several recipes, the tree shows them all; select the one to use.
- Missing materials show what can be dismantled for them. Tick an item to plan it; if you do not own
  it, it is added to what you need to find. Weapons, armor, quest items and books are never offered.
- Quantities read have/need/missing: 1/3/2 means you have 1, need 3, and 2 are missing.

## Colors

- **Green:** you have enough. In the list of things to dismantle: you have some to spare.
- **Blue:** craftable, or available by dismantling, from what you own.
- **Red:** something has to be found first.
- **Purple:** covered by the dismantling you ticked.
- **Gray:** not needed, because the item it goes into is already covered.

## Run

Needs Node 22+, Rust (MSVC toolchain) and WebView2, which Windows 11 includes.

```
npm install
npm run tauri dev      # development
npm run tauri build    # installer in src-tauri/target/release/bundle/nsis
```

## Test

```
npm test
cd src-tauri
cargo test                         # synthetic data only
cargo test -- --include-ignored    # also your installed game and all your saves
```

## Limits

- Written for the remastered version (English text). Saves with header versions 64, 67 and 68 work;
  an unknown version shows an error instead of wrong numbers.
- Only Geralt's own inventory counts, as in the game's crafting menu. The stash does not.
- Dismantling assumes a craftsman of Master level or above; lower levels return fewer materials.
- No item icons, or merchant and diagram locations yet.

## License

[MIT](LICENSE), except for the icons below.

## Credits

Icons from [game-icons.net](https://game-icons.net), licensed under
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) and recoloured:

- Lorc: broadsword, breastplate, recycle

The file formats are documented in `src-tauri/src/{bundle,strings,save}.rs`.
