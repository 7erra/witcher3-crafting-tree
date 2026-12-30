//! Decodes `en.w3strings`, the game's obfuscated localisation table.

use crate::reader::{Result, slice, u8_at, u16_at, u32_at};
use std::collections::HashMap;

const ENGLISH_KEY: u32 = 0x4397_5139;
const ENGLISH_MAGIC: u32 = 0x7932_1793;
/// First version that stores text as UTF-8 rather than UTF-16.
const UTF8_VERSION: u32 = 164;

pub struct Strings {
    data: Vec<u8>,
    text_start: usize,
    /// String id -> (offset, length)
    by_id: HashMap<u32, (usize, usize)>,
    /// Key hash -> string id
    by_key: HashMap<u32, u32>,
}

fn read_count(data: &[u8], pos: &mut usize) -> Result<usize> {
    let mut byte = u8_at(data, *pos)?;
    *pos += 1;
    let mut value = (byte & 0x3f) as usize;
    let mut shift = 6;
    let mut more = byte & 0x40 != 0;
    while more {
        if shift > 27 {
            return Err("invalid count in string table".into());
        }
        byte = u8_at(data, *pos)?;
        *pos += 1;
        value |= ((byte & 0x7f) as usize) << shift;
        shift += 7;
        more = byte & 0x80 != 0;
    }
    Ok(value)
}

fn hash_key(key: &str) -> u32 {
    key.to_lowercase().bytes().fold(0u32, |h, b| h.wrapping_mul(31).wrapping_add(b as u32))
}

/// XOR keystream; symmetric, so it both encodes and decodes.
fn cipher(bytes: &[u8]) -> Vec<u8> {
    let mut key = (ENGLISH_MAGIC >> 8) as u16;
    let factor = (bytes.len() as u16).wrapping_add(1);
    bytes
        .iter()
        .map(|b| {
            let plain = b ^ factor.wrapping_mul(key) as u8;
            key = key.rotate_left(1);
            plain
        })
        .collect()
}

impl Strings {
    pub fn parse(data: Vec<u8>) -> Result<Self> {
        if slice(&data, 0, 4)? != b"RTSW" {
            return Err("not a w3strings file".into());
        }
        if u32_at(&data, 4)? < UTF8_VERSION {
            return Err("unsupported w3strings version (game too old)".into());
        }
        let key = (u16_at(&data, 8)? as u32) << 16 | u16_at(&data, data.len() - 2)? as u32;
        if key != ENGLISH_KEY {
            return Err("w3strings file is not English".into());
        }
        let mut pos = 10;
        let count = read_count(&data, &mut pos)?;
        let mut by_id = HashMap::new();
        for _ in 0..count {
            let id = u32_at(&data, pos)? ^ ENGLISH_MAGIC;
            by_id.insert(id, (u32_at(&data, pos + 4)? as usize, u32_at(&data, pos + 8)? as usize));
            pos += 12;
        }
        let count = read_count(&data, &mut pos)?;
        let mut by_key = HashMap::new();
        for _ in 0..count {
            by_key.insert(u32_at(&data, pos)?, u32_at(&data, pos + 4)? ^ ENGLISH_MAGIC);
            pos += 8;
        }
        read_count(&data, &mut pos)?;
        Ok(Self { data, text_start: pos, by_id, by_key })
    }

    pub fn get(&self, key: &str) -> Option<String> {
        let hash = hash_key(key);
        // Some tools store the hash itself obfuscated with the language magic.
        let id = self.by_key.get(&hash).or_else(|| self.by_key.get(&(hash ^ ENGLISH_MAGIC)))?;
        let &(offset, len) = self.by_id.get(id)?;
        let text = cipher(slice(&self.data, self.text_start.checked_add(offset)?, len).ok()?);
        let text = String::from_utf8(text).ok()?;
        let text = text.trim();
        (!text.is_empty()).then(|| text.to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(key: &str, value: &str) -> Vec<u8> {
        let mut d = b"RTSW".to_vec();
        d.extend(164u32.to_le_bytes());
        d.extend(((ENGLISH_KEY >> 16) as u16).to_le_bytes());
        d.push(1);
        d.extend((7u32 ^ ENGLISH_MAGIC).to_le_bytes());
        d.extend(0u32.to_le_bytes());
        d.extend((value.len() as u32).to_le_bytes());
        d.push(1);
        d.extend(hash_key(key).to_le_bytes());
        d.extend((7u32 ^ ENGLISH_MAGIC).to_le_bytes());
        d.push(value.len() as u8);
        d.extend(cipher(value.as_bytes()));
        d.extend((ENGLISH_KEY as u16).to_le_bytes());
        d
    }

    #[test]
    fn looks_up_case_insensitively() {
        let s = Strings::parse(table("item_name_x", "Ursine armör")).unwrap();
        assert_eq!(s.get("Item_Name_X").as_deref(), Some("Ursine armör"));
        assert_eq!(s.get("other"), None);
    }

    #[test]
    fn reads_multibyte_counts() {
        let mut pos = 0;
        assert_eq!(read_count(&[0x41, 0x81, 0x01], &mut pos).unwrap(), 1 + (1 << 6) + (1 << 13));
        assert_eq!(pos, 3);
    }

    #[test]
    fn rejects_garbage() {
        assert!(Strings::parse(vec![]).is_err());
        assert!(Strings::parse(b"RTSW\xa4\0\0\0".to_vec()).is_err());
    }
}
