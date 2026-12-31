//! Builds the catalogue of items and recipes from the game's XML definitions.

use crate::bundle::{self, BundleFile};
use crate::reader::Result;
use crate::strings::Strings;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

/// Base game, Hearts of Stone, free DLC, Blood and Wine.
const BUNDLES: [&str; 4] = ["xml", "ep1", "dlc0", "bob"];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Ingredient {
    pub item: String,
    pub quantity: u32,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
    /// Internal schematic name; unique, used to remember the player's choice.
    pub id: String,
    pub output: u32,
    pub ingredients: Vec<Ingredient>,
    /// `None` for alchemy, which needs no craftsman.
    pub craftsman: Option<String>,
    pub level: Option<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Item {
    pub name: String,
    pub category: String,
}

/// What a craftsman of master level or above recovers from one item.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Dismantle {
    pub parts: Vec<Ingredient>,
}

#[derive(Serialize, Debug, Default)]
pub struct Catalog {
    pub items: BTreeMap<String, Item>,
    pub recipes: BTreeMap<String, Vec<Recipe>>,
    /// Items that can be dismantled into something a recipe needs.
    pub dismantle: BTreeMap<String, Dismantle>,
}

struct ItemDef {
    name_key: String,
    category: String,
    dismantle: Option<Dismantle>,
}

#[derive(Default)]
struct Definitions {
    items: HashMap<String, ItemDef>,
    recipes: BTreeMap<String, Vec<Recipe>>,
}

pub fn load(game: &Path) -> Result<Catalog> {
    let content = game.join("content").join("content0");
    let strings = std::fs::read(content.join("en.w3strings"))
        .map_err(|e| format!("Could not read the game's English text: {e}"))?;
    let strings = Strings::parse(strings)?;

    let mut normal = Definitions::default();
    let mut plus = Definitions::default();
    for name in BUNDLES {
        let path = content.join("bundles").join(format!("{name}.bundle"));
        if !path.exists() {
            continue; // expansion not installed
        }
        let files = bundle::read_texts(&path, |n| {
            n.ends_with(".xml") && (n.contains("\\items\\") || n.contains("\\items_plus\\"))
        })?;
        // Other files (loot tables, for example) are irrelevant and not always valid XML.
        let relevant = ["<schematic", "<recipe", "localisation_key_name"];
        for file in files.iter().filter(|f| relevant.iter().any(|tag| f.text.contains(tag))) {
            let target = if file.name.contains("\\items_plus\\") { &mut plus } else { &mut normal };
            target.add(file)?;
        }
    }
    // New Game+ definitions mostly repeat the normal ones; keep only what is new.
    for (item, recipes) in plus.recipes {
        normal.recipes.entry(item).or_insert(recipes);
    }
    for (item, def) in plus.items {
        normal.items.entry(item).or_insert(def);
    }
    if normal.recipes.is_empty() {
        return Err("No recipes found in the game files".into());
    }
    Ok(normal.into_catalog(&strings))
}

impl Definitions {
    fn add(&mut self, file: &BundleFile) -> Result<()> {
        let options = roxmltree::ParsingOptions { allow_dtd: true, ..Default::default() };
        let doc = roxmltree::Document::parse_with_options(&file.text, options)
            .map_err(|e| format!("{}: {e}", file.name))?;
        for node in doc.descendants().filter(|n| n.is_element()) {
            match node.tag_name().name() {
                "item" => {
                    if let (Some(name), Some(key)) =
                        (node.attribute("name"), node.attribute("localisation_key_name"))
                    {
                        self.items.entry(name.trim().into()).or_insert_with(|| ItemDef {
                            name_key: key.trim().into(),
                            category: node.attribute("category").unwrap_or("").trim().into(),
                            dismantle: dismantle(node),
                        });
                    }
                }
                "schematic" => self.add_recipe(node, "craftedItem_name", "craftedItemQuantity"),
                "recipe" => self.add_recipe(node, "cookedItem_name", "cookedItemQuantity"),
                _ => {}
            }
        }
        Ok(())
    }

    fn add_recipe(&mut self, node: roxmltree::Node, item_attr: &str, quantity_attr: &str) {
        let text = |n: roxmltree::Node, attr: &str| {
            n.attribute(attr).map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
        };
        let number = |n: roxmltree::Node, attr: &str| {
            text(n, attr).and_then(|s| s.parse::<u32>().ok()).filter(|&q| q > 0).unwrap_or(1)
        };
        let (Some(item), Some(id)) = (text(node, item_attr), text(node, "name_name")) else {
            return;
        };
        let ingredients: Vec<_> = node
            .descendants()
            .filter(|n| n.has_tag_name("ingredient"))
            .filter_map(|n| {
                Some(Ingredient { item: text(n, "item_name")?, quantity: number(n, "quantity") })
            })
            .collect();
        let recipes = self.recipes.entry(item).or_default();
        if ingredients.is_empty() || recipes.iter().any(|r| r.id == id) {
            return;
        }
        recipes.push(Recipe {
            id,
            output: number(node, quantity_attr),
            ingredients,
            craftsman: text(node, "craftsmanType_name").map(|t| craftsman_label(&t).into()),
            level: text(node, "craftsmanLevel_name"),
        });
    }

    fn into_catalog(self, strings: &Strings) -> Catalog {
        let level_label = |level: String| {
            let key =
                format!("panel_shop_crating_level_{}", level.to_lowercase().replace(' ', "_"));
            strings.get(&key).unwrap_or(level)
        };
        let mut catalog = Catalog::default();
        for (item, mut recipes) in self.recipes {
            if recipes.is_empty() {
                continue;
            }
            for recipe in &mut recipes {
                recipe.level = recipe.level.take().map(level_label);
            }
            catalog.recipes.insert(item, recipes);
        }
        let materials: HashSet<_> = catalog
            .recipes
            .values()
            .flatten()
            .flat_map(|r| &r.ingredients)
            .map(|i| &i.item)
            .collect();
        catalog.dismantle = self
            .items
            .iter()
            .filter_map(|(id, def)| Some((id.clone(), def.dismantle.clone()?)))
            .filter(|(_, d)| d.parts.iter().any(|p| materials.contains(&p.item)))
            .collect();
        let used = catalog.recipes.iter().flat_map(|(item, recipes)| {
            let parts = recipes.iter().flat_map(|r| r.ingredients.iter().map(|i| &i.item));
            std::iter::once(item).chain(parts)
        });
        for id in used.chain(catalog.dismantle.keys()) {
            catalog.items.entry(id.clone()).or_insert_with(|| {
                let def = self.items.get(id);
                Item {
                    name: def.and_then(|d| strings.get(&d.name_key)).unwrap_or_else(|| id.clone()),
                    category: def.map(|d| d.category.clone()).unwrap_or_default(),
                }
            });
        }
        catalog
    }
}

/// Follows the game's dismantling menu, which leaves out quest and hidden items. Books are left
/// out too: the game hides them once read, and they are not worth offering before. So are weapons
/// and armor, which are easily scrapped by mistake.
fn dismantle(item: roxmltree::Node) -> Option<Dismantle> {
    let child_text = |tag: &str| {
        item.children().find(|n| n.has_tag_name(tag)).and_then(|n| n.text()).unwrap_or("")
    };
    let tags: Vec<_> = child_text("tags").split(',').map(str::trim).collect();
    const EXCLUDED: [&str; 7] = [
        "Quest",
        "ReadableItem",
        "NoShow",
        "NoShowInPlayersInventory",
        "Weapon",
        "WeaponTab",
        "Armor",
    ];
    if tags.iter().any(|t| EXCLUDED.contains(t)) {
        return None;
    }
    let parts: Vec<_> = item
        .children()
        .find(|n| n.has_tag_name("recycling_parts"))?
        .children()
        .filter(|n| n.has_tag_name("parts"))
        .filter_map(|n| {
            let name = n.text().map(str::trim).filter(|s| !s.is_empty())?;
            let quantity = n.attribute("count")?.trim().parse().ok().filter(|&q| q > 0)?;
            Some(Ingredient { item: name.into(), quantity })
        })
        .collect();
    (!parts.is_empty()).then_some(Dismantle { parts })
}

fn craftsman_label(kind: &str) -> &str {
    match kind {
        "Smith" => "Blacksmith",
        "Armorer" | "Armourer" => "Armorer",
        "Crafter" => "Blacksmith or armorer",
        "Enchanter" => "Runewright",
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_schematics_and_alchemy() {
        let mut defs = Definitions::default();
        defs.add(&BundleFile {
            name: "x".into(),
            text: r#"<redxml>
              <item name ="A" category="armor" localisation_key_name="k"/>
              <schematic name_name="A schematic" craftedItem_name="A" craftsmanType_name="Smith"
                 craftsmanLevel_name="Master"><ingredients>
                 <ingredient quantity="3" item_name="B"/><ingredient item_name="C"/>
              </ingredients></schematic>
              <recipe name_name="R" cookedItem_name="P" cookedItemQuantity="2"><ingredients>
                 <ingredient quantity="1" item_name="B"/></ingredients></recipe>
              <recipe name_name="Empty" cookedItem_name="E"><ingredients/></recipe>
            </redxml>"#
                .into(),
        })
        .unwrap();
        let a = &defs.recipes["A"][0];
        assert_eq!(a.craftsman.as_deref(), Some("Blacksmith"));
        assert_eq!(a.ingredients[0], Ingredient { item: "B".into(), quantity: 3 });
        assert_eq!(a.ingredients[1].quantity, 1);
        assert_eq!(defs.recipes["P"][0].output, 2);
        assert_eq!(defs.recipes["P"][0].craftsman, None);
        assert!(defs.recipes["E"].is_empty());
    }

    #[test]
    fn reads_dismantling_parts() {
        let read = |tags: &str, parts: &str| {
            let xml = format!(
                "<item><tags> {tags} </tags><recycling_parts>{parts}</recycling_parts></item>"
            );
            dismantle(roxmltree::Document::parse(&xml).unwrap().root_element())
        };
        let parts = r#"<parts count="3"> Acid extract </parts><parts count="1">Coal</parts>"#;
        let claw = read("mod_crafting, CraftingIngredient", parts).unwrap();
        assert_eq!(claw.parts[0], Ingredient { item: "Acid extract".into(), quantity: 3 });
        assert_eq!(claw.parts.len(), 2);
        assert_eq!(read("CraftingIngredient, Quest", parts), None);
        assert_eq!(read("mod_weapon, Weapon", parts), None);
        assert_eq!(read("mod_armor, Armor", parts), None);
        assert_eq!(read("ReadableItem", parts), None);
        assert_eq!(read("CraftingIngredient", ""), None);
    }

    #[test]
    #[ignore = "needs an installed game"]
    fn real_game_catalog() {
        let game = crate::paths::find_game().expect("game not found");
        let c = load(&game).unwrap();
        assert!(c.recipes.len() >= 630, "only {} recipes", c.recipes.len());
        let show = |id: &str| {
            c.recipes[id][0]
                .ingredients
                .iter()
                .map(|i| format!("{} {}", i.quantity, c.items[&i.item].name))
                .collect::<Vec<_>>()
                .join(", ")
        };
        assert_eq!(c.items["Bear Armor 4"].name, "Grandmaster Ursine armor");
        assert_eq!(
            show("Bear Armor 4"),
            "1 Mastercrafted Ursine armor, 2 Infused slyzard hide, 2 Enriched dimeritium plate, 1 Monster essence, 1 Monster heart"
        );
        assert_eq!(
            show("Bear Armor 3"),
            "1 Superior Ursine armor, 1 Cured draconid leather, 3 Dimeritium plate, 1 Optima mater, 1 Monster carapace"
        );
        assert_eq!(
            show("Bear Armor 2"),
            "1 Enhanced Ursine armor, 3 Cured draconid leather, 2 Dimeritium plate, 1 Monster essence, 1 Monster hide"
        );
        assert_eq!(
            show("Bear Armor 1"),
            "1 Ursine armor, 3 Hardened leather, 1 Meteorite silver plate, 5 String, 5 Monster hair"
        );
        assert_eq!(
            show("Bear Armor"),
            "1 Shirt, 2 Hardened leather, 1 Dark steel plate, 4 Linen, 1 Monster bone"
        );
        let gives = |id: &str, part: &str| {
            c.dismantle[id].parts.iter().find(|p| p.item == part).map(|p| p.quantity)
        };
        assert_eq!(gives("Kikimore discharge", "Acid extract"), Some(3));
        assert_eq!(gives("Orichalcum ore", "Orichalcum mineral"), Some(5));
        const GEAR: [&str; 7] =
            ["armor", "boots", "gloves", "pants", "steelsword", "silversword", "crossbow"];
        assert!(c.dismantle.keys().all(|id| !GEAR.contains(&c.items[id].category.as_str())));
        assert!(!c.dismantle.contains_key("q103_medallion"));
        println!("dismantle {}", c.dismantle.len());
        let unnamed: Vec<_> =
            c.items.iter().filter(|(id, i)| **id == i.name).map(|(id, _)| id).collect();
        let levels: std::collections::BTreeSet<_> =
            c.recipes.values().flatten().map(|r| (&r.craftsman, &r.level)).collect();
        let multi: Vec<_> = c
            .recipes
            .values()
            .flatten()
            .filter(|r| r.output > 1)
            .map(|r| (&r.id, r.output))
            .collect();
        println!("recipes {} items {}", c.recipes.len(), c.items.len());
        println!("name == id ({}): {unnamed:?}", unnamed.len());
        println!("levels {levels:?}\nmulti-output {multi:?}");
    }
}
