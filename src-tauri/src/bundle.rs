//! Reads XML files out of the game's `POTATO70` bundles.

use crate::reader::{Result, slice, u32_at, u64_at};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

const HEADER: usize = 32;
/// The remastered version uses 304-byte entries; older tools expect 320.
const ENTRY: usize = 304;
const MAX_FILE: usize = 64 << 20;

pub struct BundleFile {
    pub name: String,
    pub text: String,
}

/// Extracts every file whose lowercase name satisfies `wanted`.
pub fn read_texts(path: &Path, wanted: impl Fn(&str) -> bool) -> Result<Vec<BundleFile>> {
    let mut file = File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    read_from(&mut file, wanted).map_err(|e| format!("{}: {e}", path.display()))
}

fn read_from<R: Read + Seek>(
    file: &mut R,
    wanted: impl Fn(&str) -> bool,
) -> Result<Vec<BundleFile>> {
    let mut header = [0u8; HEADER];
    file.read_exact(&mut header).map_err(|e| e.to_string())?;
    if &header[..8] != b"POTATO70" {
        return Err("not a Witcher 3 bundle".into());
    }
    let table_len = u32_at(&header, 16)? as usize;
    if table_len % ENTRY != 0 || table_len > MAX_FILE {
        return Err("unsupported bundle version".into());
    }
    let mut table = vec![0u8; table_len];
    file.read_exact(&mut table).map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for entry in table.chunks_exact(ENTRY) {
        let raw = &entry[..256];
        let end = raw.iter().position(|&b| b == 0).unwrap_or(raw.len());
        let name = String::from_utf8_lossy(&raw[..end]).to_lowercase();
        if !wanted(&name) {
            continue;
        }
        let offset = u64_at(entry, 272)?;
        let size = u32_at(entry, 280)? as usize;
        let packed_size = u32_at(entry, 284)? as usize;
        if size > MAX_FILE || packed_size > MAX_FILE {
            return Err(format!("{name}: implausible size"));
        }
        let mut packed = vec![0u8; packed_size];
        file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
        file.read_exact(&mut packed).map_err(|e| e.to_string())?;
        let data = match u32_at(entry, 292)? {
            0 => packed,
            1 => {
                let mut data = Vec::with_capacity(size);
                flate2::read::ZlibDecoder::new(&packed[..])
                    .take(MAX_FILE as u64)
                    .read_to_end(&mut data)
                    .map_err(|e| format!("{name}: {e}"))?;
                data
            }
            other => return Err(format!("{name}: unsupported compression {other}")),
        };
        out.push(BundleFile { text: decode_text(&data)?, name });
    }
    Ok(out)
}

fn decode_text(data: &[u8]) -> Result<String> {
    if data.starts_with(&[0xff, 0xfe]) {
        let body = slice(data, 2, (data.len() - 2) & !1)?;
        let units: Vec<u16> =
            body.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return Ok(String::from_utf16_lossy(&units));
    }
    let data = data.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(data);
    Ok(String::from_utf8_lossy(data).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};

    fn bundle(name: &str, content: &[u8], compress: bool) -> Vec<u8> {
        let packed = if compress {
            let mut e = flate2::write::ZlibEncoder::new(Vec::new(), Default::default());
            e.write_all(content).unwrap();
            e.finish().unwrap()
        } else {
            content.to_vec()
        };
        let mut b = vec![0u8; HEADER + ENTRY];
        b[..8].copy_from_slice(b"POTATO70");
        b[16..20].copy_from_slice(&(ENTRY as u32).to_le_bytes());
        let e = &mut b[HEADER..];
        e[..name.len()].copy_from_slice(name.as_bytes());
        e[272..280].copy_from_slice(&((HEADER + ENTRY) as u64).to_le_bytes());
        e[280..284].copy_from_slice(&(content.len() as u32).to_le_bytes());
        e[284..288].copy_from_slice(&(packed.len() as u32).to_le_bytes());
        e[292] = compress as u8;
        b.extend(packed);
        b
    }

    #[test]
    fn reads_plain_and_compressed_entries() {
        for compress in [false, true] {
            let data = bundle("Items\\A.xml", b"<a/>", compress);
            let files = read_from(&mut Cursor::new(data), |n| n.ends_with(".xml")).unwrap();
            assert_eq!(files[0].name, "items\\a.xml");
            assert_eq!(files[0].text, "<a/>");
        }
    }

    #[test]
    fn decodes_utf16_and_strips_bom() {
        assert_eq!(decode_text(&[0xff, 0xfe, b'a', 0, 0xe9, 0]).unwrap(), "aé");
        assert_eq!(decode_text(&[0xef, 0xbb, 0xbf, b'a']).unwrap(), "a");
    }

    #[test]
    fn rejects_foreign_and_truncated_files() {
        assert!(read_from(&mut Cursor::new(vec![0; 64]), |_| true).is_err());
        let mut data = bundle("a.xml", b"<a/>", false);
        data.truncate(data.len() - 2);
        assert!(read_from(&mut Cursor::new(data), |_| true).is_err());
    }
}
