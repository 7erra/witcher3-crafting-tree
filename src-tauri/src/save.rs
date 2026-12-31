//! Reads the player's inventory from a `.sav` file. Never writes.
//!
//! Layout found by inspecting real saves (header versions 64, 67 and 68). The inventory has no
//! self-describing size, so correctness is checked by walking exactly the declared number of
//! records and requiring the known trailer straight after them.

use crate::reader::{Result, slice, u8_at, u16_at, u32_at};
use serde::Serialize;
use std::collections::BTreeMap;

const MAX_SIZE: usize = 256 << 20;
/// How far past the player's `HeadManager` block the inventory may start.
const SEARCH_WINDOW: usize = 64 << 10;
const TRAILER: [u8; 6] = [1, 0, 0, 0, 0, 0];

#[derive(Serialize, Debug, Default)]
pub struct Inventory {
    /// Everything carried, including what is equipped.
    pub items: BTreeMap<String, u32>,
    pub equipped: BTreeMap<String, u32>,
}

struct Record<'a> {
    name: &'a str,
    quantity: u16,
    /// Slot the item is worn in, such as `steelsword`.
    slot: Option<&'a str>,
}

pub fn read_inventory(file: &[u8]) -> Result<Inventory> {
    parse(&decompress(file)?)
}

/// Unpacks the chunked LZ4 container. Offsets inside the payload count from the file header.
fn decompress(file: &[u8]) -> Result<Vec<u8>> {
    if slice(file, 0, 8)? != b"SNFHFZLC" {
        return Err("not a Witcher 3 save".into());
    }
    let chunks = u32_at(file, 8)? as usize;
    let mut pos = u32_at(file, 12)? as usize;
    slice(file, 0, pos)?;
    let mut out = vec![0u8; pos];
    for i in 0..chunks {
        let packed = u32_at(file, 16 + i * 12)? as usize;
        let size = u32_at(file, 20 + i * 12)? as usize;
        if out.len().saturating_add(size) > MAX_SIZE {
            return Err("save is implausibly large".into());
        }
        let block = lz4_flex::block::decompress(slice(file, pos, packed)?, size)
            .map_err(|e| format!("save is damaged or still being written: {e}"))?;
        if block.len() != size {
            return Err("save is damaged: wrong chunk size".into());
        }
        out.extend(block);
        pos += packed;
    }
    Ok(out)
}

fn find(data: &[u8], needle: &[u8]) -> Option<usize> {
    data.windows(needle.len()).position(|w| w == needle)
}

/// Name table; index 0 means "none".
fn read_names(data: &[u8]) -> Result<Vec<&str>> {
    // The table sits near the end, located through the footer: ... NM offset, RB offset, "SE",
    // [variable table], variable table offset, "SE".
    let end = data.len();
    if end < 6 || &data[end - 2..] != b"SE" {
        return Err("unknown save layout (footer)".into());
    }
    let table = u32_at(data, end - 6)? as usize;
    let nm = u32_at(data, table.checked_sub(10).ok_or("unknown save layout (name table)")?)?;
    let mut pos = nm as usize;
    if slice(data, pos, 6)? != b"NMMANU" {
        return Err("unknown save layout (name table)".into());
    }
    let count = u32_at(data, pos + 6)? as usize;
    pos += 14;
    let mut names = vec![""];
    for _ in 0..count {
        let len = u8_at(data, pos)? as usize;
        names.push(std::str::from_utf8(slice(data, pos + 1, len)?).unwrap_or("?"));
        pos += 1 + len;
    }
    Ok(names)
}

fn parse(data: &[u8]) -> Result<Inventory> {
    let names = read_names(data)?;
    let start = find(data, b"SAV3").ok_or("unknown save layout (header)")?;
    let version = u32_at(data, start + 4)?;

    // `HeadManager` belongs to the player only; merchants and chests lack it.
    let id = names.iter().position(|n| *n == "HeadManager").ok_or("player not found in save")?;
    let mut marker = b"BLCK".to_vec();
    marker.extend((id as u16).to_le_bytes());
    let anchor = find(data, &marker).ok_or("player not found in save")?;

    (anchor..data.len().min(anchor + SEARCH_WINDOW))
        .find_map(|at| walk(data, &names, version, at))
        .ok_or_else(|| {
            format!("could not read the inventory (save version {version} may be unsupported)")
        })
}

/// Tries to read a complete inventory whose record count is stored at `at`.
fn walk(data: &[u8], names: &[&str], version: u32, at: usize) -> Option<Inventory> {
    let count = u16_at(data, at).ok()?;
    if count == 0 {
        return None;
    }
    let mut pos = at + 2;
    let mut inventory = Inventory::default();
    for _ in 0..count {
        let record = read_record(data, names, version, &mut pos)?;
        let add = |to: &mut BTreeMap<String, u32>| {
            let total = to.entry(record.name.to_owned()).or_default();
            *total = total.saturating_add(record.quantity as u32);
        };
        add(&mut inventory.items);
        if record.slot.is_some() {
            add(&mut inventory.equipped);
        }
    }
    (slice(data, pos, TRAILER.len()).ok()? == TRAILER).then_some(inventory)
}

fn read_record<'a>(
    data: &[u8],
    names: &[&'a str],
    version: u32,
    pos: &mut usize,
) -> Option<Record<'a>> {
    let mut p = *pos;
    let name = names.get(u16_at(data, p).ok()? as usize).filter(|n| !n.is_empty())?;
    let flags = u16_at(data, p + 4).ok()?;
    if slice(data, p + 6, 6).ok()? != [1, 0, 0, 0, 0, 0] {
        return None;
    }
    p += 13;
    if flags & 0x8000 != 0 {
        p += 4; // enchantment and its stats
    }
    p += 4; // dye colour and preview
    let quantity = u16_at(data, p).ok()?;
    p += 6; // quantity, durability
    let skip_list = |p: &mut usize, size: usize| -> Option<()> {
        *p += 1 + u8_at(data, *p).ok()? as usize * size;
        Some(())
    };
    skip_list(&mut p, 7)?; // modifiers
    p += 2; // item id
    skip_list(&mut p, 9)?; // runes and glyphs
    skip_list(&mut p, 2)?; // oils, crafted abilities
    let mut slot = None;
    if flags & 0x20 != 0 {
        slot = Some(*names.get(u16_at(data, p).ok()? as usize)?);
        p += 2;
    }
    if flags & 0x4000 != 0 {
        skip_list(&mut p, 2)?; // abilities
    }
    if version >= 67 {
        p += 2;
    }
    *pos = p;
    Some(Record { name, quantity, slot })
}

#[cfg(test)]
mod tests {
    use super::*;

    const NAMES: [&str; 5] = ["HeadManager", "Coal", "Bear Armor 3", "Olgierd Sabre", "dye"];

    fn record(name: u16, quantity: u16, flags: u16, version: u32) -> Vec<u8> {
        let mut r = Vec::new();
        r.extend(name.to_le_bytes());
        r.extend([9, 9]);
        r.extend(flags.to_le_bytes());
        r.extend([1, 0, 0, 0, 0, 0, 0]);
        if flags & 0x8000 != 0 {
            r.extend([5, 0, 5, 0]);
        }
        r.extend([5, 0, 5, 0]);
        r.extend(quantity.to_le_bytes());
        r.extend((-1f32).to_le_bytes());
        r.extend([0, 7, 0]);
        if flags & 0x8000 != 0 {
            r.push(1);
            r.extend([3; 9]);
        } else {
            r.push(0);
        }
        r.push(0);
        if flags & 0x20 != 0 {
            r.extend([5, 0]);
        }
        if flags & 0x4000 != 0 {
            r.extend([2, 5, 0, 5, 0]);
        }
        if version >= 67 {
            r.extend([0, 0]);
        }
        r
    }

    fn save(version: u32, declared: u16, records: &[Vec<u8>]) -> Vec<u8> {
        let mut body = b"SAV3".to_vec();
        body.extend(version.to_le_bytes());
        body.extend(b"BLCK\x01\x00padding");
        body.extend(declared.to_le_bytes());
        body.extend(records.concat());
        body.extend(TRAILER);
        let header = 28u32;
        let nm = header + body.len() as u32;
        body.extend(b"NMMANU");
        body.extend((NAMES.len() as u32).to_le_bytes());
        body.extend([0; 4]);
        for n in NAMES {
            body.push(n.len() as u8);
            body.extend(n.as_bytes());
        }
        body.extend(nm.to_le_bytes());
        body.extend([0; 4]);
        body.extend(b"SE");
        let table = header + body.len() as u32;
        body.extend(table.to_le_bytes());
        body.extend(b"SE");
        let packed = lz4_flex::block::compress(&body);
        let mut f = b"SNFHFZLC".to_vec();
        for v in [1, header, packed.len() as u32, body.len() as u32, 0] {
            f.extend(v.to_le_bytes());
        }
        f.extend(packed);
        f
    }

    #[test]
    fn reads_all_record_shapes_and_merges_stacks() {
        for version in [64, 68] {
            let records = [
                record(2, 72, 0x10f, version),
                record(4, 1, 0xc028, version),
                record(3, 1, 0x1002, version),
                record(2, 3, 0x2f, version),
            ];
            let inv = read_inventory(&save(version, 4, &records)).unwrap();
            assert_eq!(inv.items["Coal"], 75);
            assert_eq!(inv.items["Bear Armor 3"], 1);
            assert_eq!(inv.items["Olgierd Sabre"], 1);
            assert_eq!(inv.equipped.get("Olgierd Sabre"), Some(&1));
            assert_eq!(inv.equipped.get("Bear Armor 3"), None);
        }
    }

    #[test]
    fn refuses_to_guess() {
        let records = [record(2, 72, 0, 68)];
        assert!(read_inventory(&save(68, 2, &records)).is_err(), "count mismatch");
        assert!(read_inventory(b"nonsense").is_err());
        let mut cut = save(68, 1, &records);
        cut.truncate(cut.len() - 5);
        assert!(read_inventory(&cut).is_err());
    }

    /// Reads every save on this machine, in parallel.
    #[test]
    #[ignore = "needs real saves"]
    fn real_saves() {
        let dir = crate::paths::find_saves().expect("no saves folder");
        let files: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.extension().is_some_and(|e| e == "sav"))
            .collect();
        let failed = std::sync::Mutex::new(Vec::new());
        std::thread::scope(|s| {
            for part in files.chunks(files.len().div_ceil(6).max(1)) {
                let failed = &failed;
                s.spawn(move || {
                    for path in part {
                        let name = path.file_name().unwrap().to_string_lossy().into_owned();
                        match read_inventory(&std::fs::read(path).unwrap()) {
                            Ok(inv) if name == "ManualSave_11b6cd_7ea5f400_5f4b50c.sav" => {
                                assert_eq!(inv.items["Crowns"], 14716);
                                assert_eq!(inv.items["Leather straps"], 12);
                                assert_eq!(inv.items["Dwimeryte ore"], 7);
                                assert_eq!(inv.items["Bear Armor 3"], 1);
                                assert_eq!(inv.equipped["Bear Armor 3"], 1);
                                assert_eq!(inv.equipped["Olgierd Sabre"], 1);
                                assert!(!inv.equipped.contains_key("Bear School steel sword 3"));
                            }
                            Ok(_) => {}
                            Err(e) => failed.lock().unwrap().push(format!("{name}: {e}")),
                        }
                    }
                });
            }
        });
        let failed = failed.into_inner().unwrap();
        println!("{} saves, {} failed", files.len(), failed.len());
        assert!(failed.is_empty(), "{failed:#?}");
    }
}
