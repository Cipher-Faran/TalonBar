//! Offline PDF merger and page extractor built on pure Rust `lopdf`.
//!
//! Pages are deep-copied from each source document into a fresh document with
//! fresh object ids, so merged files never share or corrupt objects.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfResult {
    pub output: String,
    pub pages: usize,
    pub size_bytes: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfo {
    pub pages: usize,
    pub size_bytes: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePdfsArgs {
    pub paths: Vec<String>,
    pub output: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractPdfArgs {
    pub input: String,
    pub ranges: String,
    pub output: String,
}

fn file_name(path: &str) -> String {
    PathBuf::from(path)
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

struct Merger {
    doc: Document,
    map: HashMap<ObjectId, ObjectId>,
    next_id: u32,
    pages: Vec<ObjectId>,
}

impl Merger {
    fn new() -> Self {
        Self {
            doc: Document::with_version("1.5"),
            map: HashMap::new(),
            next_id: 1,
            pages: Vec::new(),
        }
    }

    fn alloc(&mut self) -> ObjectId {
        let id = (self.next_id, 0);
        self.next_id += 1;
        id
    }

    fn copy_value(&mut self, src: &Document, value: &Object) -> Result<Object, String> {
        match value {
            Object::Reference(id) => Ok(Object::Reference(self.copy_object(src, *id)?)),
            Object::Array(items) => {
                let mut out = Vec::with_capacity(items.len());
                for item in items {
                    out.push(self.copy_value(src, item)?);
                }
                Ok(Object::Array(out))
            }
            Object::Dictionary(dict) => Ok(Object::Dictionary(self.copy_dict(src, dict)?)),
            Object::Stream(stream) => {
                let dict = self.copy_dict(src, &stream.dict)?;
                Ok(Object::Stream(Stream::new(dict, stream.content.clone())))
            }
            other => Ok(other.clone()),
        }
    }

    fn copy_dict(&mut self, src: &Document, dict: &Dictionary) -> Result<Dictionary, String> {
        let entries: Vec<(Vec<u8>, Object)> = dict
            .iter()
            .map(|(key, value)| (key.to_vec(), value.clone()))
            .collect();
        let mut out = Dictionary::new();
        for (key, value) in entries {
            let copied = self.copy_value(src, &value)?;
            out.set(key, copied);
        }
        Ok(out)
    }

    fn copy_object(&mut self, src: &Document, id: ObjectId) -> Result<ObjectId, String> {
        if let Some(existing) = self.map.get(&id) {
            return Ok(*existing);
        }
        // Reserve the new id before descending so cyclic references terminate.
        let new_id = self.alloc();
        self.map.insert(id, new_id);
        let object = src
            .get_object(id)
            .map_err(|e| format!("Broken PDF reference {id:?}: {e}"))?
            .clone();
        let copied = self.copy_value(src, &object)?;
        self.doc.objects.insert(new_id, copied);
        Ok(new_id)
    }

    fn add_page(&mut self, src: &Document, page_id: ObjectId) -> Result<(), String> {
        let object = src
            .get_object(page_id)
            .map_err(|e| format!("Page not found: {e}"))?
            .clone();
        let page_dict = object
            .as_dict()
            .map_err(|_| "Invalid PDF page object".to_string())?;

        // Reserve the page id first so annotations (/P) and link destinations
        // that point back to this page resolve to the new page.
        let new_page_id = self.alloc();
        self.map.insert(page_id, new_page_id);

        let entries: Vec<(Vec<u8>, Object)> = page_dict
            .iter()
            .map(|(key, value)| (key.to_vec(), value.clone()))
            .collect();
        let mut fresh = Dictionary::new();
        for (key, value) in entries {
            if key == b"Parent" {
                continue;
            }
            let copied = self.copy_value(src, &value)?;
            fresh.set(key, copied);
        }

        // Page attributes may be inherited from the page tree; copy them down.
        for key in [
            b"Resources".as_slice(),
            b"MediaBox".as_slice(),
            b"CropBox".as_slice(),
            b"Rotate".as_slice(),
        ] {
            if fresh.get(key).is_err() {
                if let Some(value) = inherited(src, page_id, key) {
                    let copied = self.copy_value(src, &value)?;
                    fresh.set(key.to_vec(), copied);
                }
            }
        }

        self.doc.objects.insert(new_page_id, Object::Dictionary(fresh));
        self.pages.push(new_page_id);
        Ok(())
    }

    fn finish(mut self) -> Result<Document, String> {
        if self.pages.is_empty() {
            return Err("No pages to write".into());
        }
        let pages_id = self.alloc();

        for page_id in &self.pages {
            if let Some(Object::Dictionary(dict)) = self.doc.objects.get_mut(page_id) {
                dict.set("Parent", Object::Reference(pages_id));
            }
        }

        let mut pages_dict = Dictionary::new();
        pages_dict.set("Type", "Pages");
        pages_dict.set(
            "Kids",
            Object::Array(
                self.pages
                    .iter()
                    .map(|id| Object::Reference(*id))
                    .collect(),
            ),
        );
        pages_dict.set("Count", self.pages.len() as i64);
        self.doc
            .objects
            .insert(pages_id, Object::Dictionary(pages_dict));

        let catalog_id = self.alloc();
        let mut catalog = Dictionary::new();
        catalog.set("Type", "Catalog");
        catalog.set("Pages", Object::Reference(pages_id));
        self.doc
            .objects
            .insert(catalog_id, Object::Dictionary(catalog));
        self.doc.trailer.set("Root", Object::Reference(catalog_id));
        self.doc.max_id = self.next_id;
        Ok(self.doc)
    }
}

fn inherited(src: &Document, page_id: ObjectId, key: &[u8]) -> Option<Object> {
    let mut current = page_id;
    for _ in 0..32 {
        let object = src.get_object(current).ok()?;
        let dict = object.as_dict().ok()?;
        if let Ok(value) = dict.get(key) {
            return Some(value.clone());
        }
        match dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok()) {
            Some(parent) => current = parent,
            None => return None,
        }
    }
    None
}

fn save(doc: &mut Document, output: &str) -> Result<u64, String> {
    if let Some(parent) = PathBuf::from(output).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Could not create output folder: {e}"))?;
        }
    }
    doc.save(output)
        .map_err(|e| format!("Could not save PDF: {e}"))?;
    fs::metadata(output)
        .map(|meta| meta.len())
        .map_err(|e| format!("Could not read the output file: {e}"))
}

pub fn merge_files(paths: &[String], output: &str) -> Result<PdfResult, String> {
    if paths.len() < 2 {
        return Err("Add at least two PDF files to merge".into());
    }
    let mut merger = Merger::new();
    for path in paths {
        let src = Document::load(path)
            .map_err(|e| format!("Could not open {}: {e}", file_name(path)))?;
        let page_map = src.get_pages();
        if page_map.is_empty() {
            return Err(format!("{} has no pages", file_name(path)));
        }
        for (_, page_id) in page_map {
            merger.add_page(&src, page_id)?;
        }
    }
    let pages = merger.pages.len();
    let mut doc = merger.finish()?;
    let size_bytes = save(&mut doc, output)?;
    Ok(PdfResult {
        output: output.to_string(),
        pages,
        size_bytes,
    })
}

/// Parse strings such as "1-3, 6" into a deduplicated, ordered page list.
pub fn parse_ranges(spec: &str, max_pages: usize) -> Result<Vec<u32>, String> {
    let mut pages: Vec<u32> = Vec::new();
    let mut any = false;
    for part in spec.split(',') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        any = true;
        if let Some((start_raw, end_raw)) = part.split_once('-') {
            let start: u32 = start_raw
                .trim()
                .parse()
                .map_err(|_| format!("Invalid range \"{part}\""))?;
            let end: u32 = end_raw
                .trim()
                .parse()
                .map_err(|_| format!("Invalid range \"{part}\""))?;
            if start == 0 || end == 0 || start > end {
                return Err(format!("Invalid range \"{part}\" (page numbers start at 1)"));
            }
            if end as usize > max_pages {
                return Err(format!("Range \"{part}\" goes past the last page ({max_pages})"));
            }
            for page in start..=end {
                pages.push(page);
            }
        } else {
            let page: u32 = part
                .parse()
                .map_err(|_| format!("Invalid page \"{part}\""))?;
            if page == 0 || page as usize > max_pages {
                return Err(format!("Page {page} is outside 1-{max_pages}"));
            }
            pages.push(page);
        }
    }
    if !any || pages.is_empty() {
        return Err("Type at least one page, e.g. 1-3, 6".into());
    }
    let mut seen = HashSet::new();
    pages.retain(|page| seen.insert(*page));
    Ok(pages)
}

pub fn extract_pages(input: &str, ranges: &str, output: &str) -> Result<PdfResult, String> {
    let src =
        Document::load(input).map_err(|e| format!("Could not open {}: {e}", file_name(input)))?;
    let page_map = src.get_pages();
    if page_map.is_empty() {
        return Err(format!("{} has no pages", file_name(input)));
    }
    let wanted = parse_ranges(ranges, page_map.len())?;
    let mut merger = Merger::new();
    for number in &wanted {
        let page_id = *page_map
            .get(number)
            .ok_or_else(|| format!("Page {number} was not found"))?;
        merger.add_page(&src, page_id)?;
    }
    let pages = merger.pages.len();
    let mut doc = merger.finish()?;
    let size_bytes = save(&mut doc, output)?;
    Ok(PdfResult {
        output: output.to_string(),
        pages,
        size_bytes,
    })
}

pub fn read_pdf_info(path: &str) -> Result<PdfInfo, String> {
    let doc =
        Document::load(path).map_err(|e| format!("Could not open {}: {e}", file_name(path)))?;
    let pages = doc.get_pages().len();
    let size_bytes = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
    Ok(PdfInfo { pages, size_bytes })
}

/* ------------------------------- Commands ------------------------------- */

#[tauri::command]
pub async fn merge_pdfs(args: MergePdfsArgs) -> Result<PdfResult, String> {
    tauri::async_runtime::spawn_blocking(move || merge_files(&args.paths, &args.output))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_pdf_pages(args: ExtractPdfArgs) -> Result<PdfResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        extract_pages(&args.input, &args.ranges, &args.output)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pdf_info(path: String) -> Result<PdfInfo, String> {
    tauri::async_runtime::spawn_blocking(move || read_pdf_info(&path))
        .await
        .map_err(|e| e.to_string())?
}
