//! Offline file and image converter.
//!
//! * Images  -> PNG / JPG / WEBP / BMP / ICO (batch, with quality for JPG + WEBP)
//! * Images  -> one PDF (pure Rust, `lopdf`)
//! * PDF     -> PNG / JPG pages (pdfium, fetched once on first use)
//! * .docx / .xlsx -> PDF (Microsoft Office COM bridge, LibreOffice fallback)

use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::Command;

use image::{DynamicImage, ImageFormat};
use lopdf::{dictionary, Dictionary, Document, Object, Stream};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::pdf_tools::PdfResult;
use crate::settings::data_dir;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertImagesArgs {
    pub paths: Vec<String>,
    pub format: String,
    pub quality: u8,
    pub output_dir: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionResult {
    pub input: String,
    pub output: Option<String>,
    pub ok: bool,
    pub error: Option<String>,
    pub size_bytes: Option<u64>,
}

impl ConversionResult {
    fn ok(input: &str, output: &Path, size_bytes: u64) -> Self {
        Self {
            input: input.to_string(),
            output: Some(output.to_string_lossy().to_string()),
            ok: true,
            error: None,
            size_bytes: Some(size_bytes),
        }
    }

    fn fail(input: &str, error: impl Into<String>) -> Self {
        Self {
            input: input.to_string(),
            output: None,
            ok: false,
            error: Some(error.into()),
            size_bytes: None,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagesToPdfArgs {
    pub paths: Vec<String>,
    pub output: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfToImagesArgs {
    pub path: String,
    pub format: String,
    pub dpi: u32,
    pub output_dir: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentToPdfArgs {
    pub paths: Vec<String>,
    pub output_dir: Option<String>,
}

fn file_name(path: &str) -> String {
    PathBuf::from(path)
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

fn same_path(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(left), Ok(right)) => left == right,
        _ => a == b,
    }
}

#[cfg(target_os = "windows")]
fn run_hidden(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
    use std::os::windows::process::CommandExt;
    Command::new(program)
        .args(args)
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|e| e.to_string())
}

/* --------------------------- Image conversion --------------------------- */

pub fn convert_image_file(
    input: &Path,
    format: &str,
    quality: u8,
    output_dir: Option<&Path>,
) -> Result<PathBuf, String> {
    let image = image::open(input).map_err(|e| format!("Could not read image: {e}"))?;
    let dir = output_dir
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| input.parent().map(|p| p.to_path_buf()).unwrap_or_default());
    if !dir.as_os_str().is_empty() {
        fs::create_dir_all(&dir).map_err(|e| format!("Could not create output folder: {e}"))?;
    }
    let ext = match format {
        "jpeg" => "jpg",
        other => other,
    };
    let stem = input
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("image");
    let mut output = dir.join(format!("{stem}.{ext}"));
    if same_path(input, &output) {
        output = dir.join(format!("{stem}_converted.{ext}"));
    }

    let quality = quality.clamp(10, 100);
    match ext {
        "png" => {
            image
                .save_with_format(&output, ImageFormat::Png)
                .map_err(|e| format!("Could not write PNG: {e}"))?;
        }
        "jpg" => {
            let rgb = DynamicImage::ImageRgb8(image.to_rgb8());
            let file = File::create(&output).map_err(|e| format!("Could not create file: {e}"))?;
            let mut writer = BufWriter::new(file);
            {
                let mut encoder =
                    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, quality);
                encoder
                    .encode_image(&rgb)
                    .map_err(|e| format!("Could not encode JPG: {e}"))?;
            }
            writer.flush().map_err(|e| e.to_string())?;
        }
        "webp" => {
            let rgba = image.to_rgba8();
            let encoder = webp::Encoder::from_rgba(rgba.as_raw(), rgba.width(), rgba.height());
            let memory = encoder.encode(quality as f32);
            fs::write(&output, &*memory).map_err(|e| format!("Could not write WEBP: {e}"))?;
        }
        "bmp" => {
            image
                .to_rgb8()
                .save_with_format(&output, ImageFormat::Bmp)
                .map_err(|e| format!("Could not write BMP: {e}"))?;
        }
        "ico" => {
            // ICO entries are limited to 256 px; keep the aspect ratio.
            let (width, height) = (image.width(), image.height());
            let side = width.max(height).max(1);
            let scaled = if side > 256 {
                let scale = 256.0 / side as f32;
                image.resize(
                    ((width as f32) * scale).round().max(1.0) as u32,
                    ((height as f32) * scale).round().max(1.0) as u32,
                    image::imageops::FilterType::Lanczos3,
                )
            } else {
                image
            };
            scaled
                .save_with_format(&output, ImageFormat::Ico)
                .map_err(|e| format!("Could not write ICO: {e}"))?;
        }
        other => return Err(format!("Unsupported image format: {other}")),
    }
    Ok(output)
}

#[tauri::command]
pub async fn convert_images(args: ConvertImagesArgs) -> Vec<ConversionResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let format = args.format.to_lowercase();
        let output_dir = args.output_dir.as_deref().map(Path::new);
        args.paths
            .iter()
            .map(|input| {
                match convert_image_file(Path::new(input), &format, args.quality, output_dir) {
                    Ok(output) => {
                        let size = fs::metadata(&output).map(|meta| meta.len()).unwrap_or(0);
                        ConversionResult::ok(input, &output, size)
                    }
                    Err(error) => ConversionResult::fail(input, error),
                }
            })
            .collect()
    })
    .await
    .unwrap_or_else(|e| vec![ConversionResult::fail("", e.to_string())])
}

/* ---------------------------- Images -> PDF ----------------------------- */

pub fn images_to_pdf_files(paths: &[String], output: &str) -> Result<PdfResult, String> {
    if paths.is_empty() {
        return Err("Add at least one image".into());
    }
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut kids: Vec<Object> = Vec::new();

    for path in paths {
        let source = image::open(path)
            .map_err(|e| format!("Could not read {}: {e}", file_name(path)))?;
        let rgb = source.to_rgb8();
        let (width, height) = rgb.dimensions();

        // JPEG keeps the PDF small and avoids alpha handling.
        let mut jpeg: Vec<u8> = Vec::new();
        {
            let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 90);
            encoder
                .encode_image(&DynamicImage::ImageRgb8(rgb))
                .map_err(|e| format!("Could not encode {}: {e}", file_name(path)))?;
        }

        let image_stream = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => width as i64,
                "Height" => height as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8i64,
                "Filter" => "DCTDecode",
            },
            jpeg,
        );
        let image_id = doc.add_object(image_stream);

        // Treat the image as 96 DPI and convert pixels to PDF points (72 per inch).
        let page_w = (width as f32 * 72.0 / 96.0).max(1.0);
        let page_h = (height as f32 * 72.0 / 96.0).max(1.0);
        let content = format!("q\n{page_w:.2} 0 0 {page_h:.2} 0 0 cm\n/Im0 Do\nQ\n");
        let content_id = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));
        let resources_id = doc.add_object(dictionary! {
            "XObject" => dictionary! { "Im0" => image_id },
        });
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), page_w.into(), page_h.into()],
        });
        kids.push(page_id.into());
    }

    let count = kids.len() as i64;
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => Object::Array(kids),
            "Count" => count,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);

    if let Some(parent) = Path::new(output).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Could not create output folder: {e}"))?;
        }
    }
    doc.save(output)
        .map_err(|e| format!("Could not save PDF: {e}"))?;
    let size_bytes = fs::metadata(output).map(|meta| meta.len()).unwrap_or(0);
    Ok(PdfResult {
        output: output.to_string(),
        pages: count as usize,
        size_bytes,
    })
}

#[tauri::command]
pub async fn images_to_pdf(args: ImagesToPdfArgs) -> Result<PdfResult, String> {
    tauri::async_runtime::spawn_blocking(move || images_to_pdf_files(&args.paths, &args.output))
        .await
        .map_err(|e| e.to_string())?
}

/* ----------------------------- PDF -> images ---------------------------- */

const PDFIUM_WIN_URL: &str =
    "https://github.com/bblanchon/pdfium-binaries/releases/latest/download/pdfium-win-x64.tgz";

/// Fetch pdfium.dll once into the app data folder (the installer stays small).
#[cfg(target_os = "windows")]
fn ensure_pdfium(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("pdfium");
    let dll = dir.join("pdfium.dll");
    if dll.is_file() {
        return Ok(dll);
    }
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create the pdfium folder: {e}"))?;
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(240))
        .user_agent("TalonBar/0.1")
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get(PDFIUM_WIN_URL)
        .send()
        .map_err(|e| format!("Could not download the PDF renderer: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "PDF renderer download failed ({})",
            response.status()
        ));
    }
    let bytes = response
        .bytes()
        .map_err(|e| format!("PDF renderer download failed: {e}"))?;
    let decoder = flate2::read::GzDecoder::new(&bytes[..]);
    let mut archive = tar::Archive::new(decoder);
    for entry in archive
        .entries()
        .map_err(|e| format!("Could not read the PDF renderer archive: {e}"))?
    {
        let mut entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path().map_err(|e| e.to_string())?.into_owned();
        if let Some(name) = path.file_name().and_then(|value| value.to_str()) {
            if name.eq_ignore_ascii_case("pdfium.dll") {
                entry
                    .unpack(&dll)
                    .map_err(|e| format!("Could not extract pdfium.dll: {e}"))?;
                return Ok(dll);
            }
        }
    }
    Err("The PDF renderer archive did not contain pdfium.dll".into())
}

#[tauri::command]
pub async fn pdf_to_images(
    app: AppHandle,
    args: PdfToImagesArgs,
) -> Result<Vec<ConversionResult>, String> {
    tauri::async_runtime::spawn_blocking(move || pdf_to_images_sync(&app, args))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
fn pdf_to_images_sync(
    app: &AppHandle,
    args: PdfToImagesArgs,
) -> Result<Vec<ConversionResult>, String> {
    use pdfium_render::prelude::*;

    let input = PathBuf::from(&args.path);
    if !input.is_file() {
        return Err(format!("File not found: {}", args.path));
    }
    let format = match args.format.to_lowercase().as_str() {
        "jpg" | "jpeg" => "jpg",
        "png" => "png",
        other => return Err(format!("Unsupported image format: {other}")),
    };
    let dpi = args.dpi.clamp(72, 400) as f32;

    let dll = ensure_pdfium(app)?;
    let bindings = Pdfium::bind_to_library(&dll)
        .map_err(|e| format!("Could not load the PDF renderer: {e}"))?;
    let pdfium = Pdfium::new(bindings);
    let document = pdfium
        .load_pdf_from_file(&input, None)
        .map_err(|e| format!("Could not open PDF: {e}"))?;

    let dir = args
        .output_dir
        .as_deref()
        .map(PathBuf::from)
        .unwrap_or_else(|| input.parent().map(|p| p.to_path_buf()).unwrap_or_default());
    if !dir.as_os_str().is_empty() {
        fs::create_dir_all(&dir).map_err(|e| format!("Could not create output folder: {e}"))?;
    }
    let stem = input
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("document");
    let render_config = PdfRenderConfig::new().scale_page_by_factor(dpi / 72.0);

    let mut results: Vec<ConversionResult> = Vec::new();
    for (index, page) in document.pages().iter().enumerate() {
        let output = dir.join(format!("{stem}_page_{:02}.{format}", index + 1));
        let rendered = page
            .render_with_config(&render_config)
            .map_err(|e| format!("Could not render page {}: {e}", index + 1))?;
        let image = rendered.as_image();
        let saved = if format == "jpg" {
            image
                .into_rgb8()
                .save_with_format(&output, ImageFormat::Jpeg)
        } else {
            image.save_with_format(&output, ImageFormat::Png)
        };
        match saved {
            Ok(()) => {
                let size = fs::metadata(&output).map(|meta| meta.len()).unwrap_or(0);
                results.push(ConversionResult::ok(&args.path, &output, size));
            }
            Err(error) => results.push(ConversionResult::fail(
                &args.path,
                format!("Could not save page {}: {error}", index + 1),
            )),
        }
    }
    if results.is_empty() {
        return Err("This PDF has no pages".into());
    }
    Ok(results)
}

#[cfg(not(target_os = "windows"))]
fn pdf_to_images_sync(
    _app: &AppHandle,
    _args: PdfToImagesArgs,
) -> Result<Vec<ConversionResult>, String> {
    Err("PDF -> Images rendering is available in the Windows build of TalonBar".into())
}

/* ---------------------------- Documents -> PDF --------------------------- */

fn ps_quote(value: &str) -> String {
    value.replace('\'', "''")
}

#[cfg(target_os = "windows")]
fn office_convert(input: &Path, output: &Path, is_excel: bool) -> Result<(), String> {
    let source = ps_quote(&input.to_string_lossy());
    let target = ps_quote(&output.to_string_lossy());
    let script = if is_excel {
        format!(
            "$ErrorActionPreference='Stop'; \
             $excel = New-Object -ComObject Excel.Application; \
             $excel.Visible = $false; $excel.DisplayAlerts = $false; \
             try {{ $wb = $excel.Workbooks.Open('{source}', 0, $true); $wb.ExportAsFixedFormat(0, '{target}'); $wb.Close($false) }} \
             finally {{ $excel.Quit(); [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }}"
        )
    } else {
        format!(
            "$ErrorActionPreference='Stop'; \
             $word = New-Object -ComObject Word.Application; \
             $word.Visible = $false; $word.DisplayAlerts = 0; \
             try {{ $doc = $word.Documents.Open('{source}', $false, $true); $doc.ExportAsFixedFormat('{target}', 17); $doc.Close($false) }} \
             finally {{ $word.Quit(); [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) }}"
        )
    };
    let result = run_hidden(
        "powershell.exe",
        &["-NoProfile", "-NonInteractive", "-Command", &script],
    )?;
    if result.status.success() && output.is_file() {
        Ok(())
    } else {
        let error = String::from_utf8_lossy(&result.stderr).trim().to_string();
        Err(if error.is_empty() {
            "Microsoft Office is not installed or could not convert this file.".into()
        } else {
            format!("Microsoft Office failed: {error}")
        })
    }
}

#[cfg(not(target_os = "windows"))]
fn office_convert(_input: &Path, _output: &Path, _is_excel: bool) -> Result<(), String> {
    Err("The Microsoft Office bridge is only available on Windows.".into())
}

fn find_soffice() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(result) = run_hidden("where", &["soffice.exe"]) {
            if let Some(first) = String::from_utf8_lossy(&result.stdout).lines().next() {
                let candidate = PathBuf::from(first.trim());
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        for name in ["soffice", "libreoffice"] {
            if let Ok(result) = Command::new("which").arg(name).output() {
                let found = String::from_utf8_lossy(&result.stdout).trim().to_string();
                if !found.is_empty() {
                    return Some(PathBuf::from(found));
                }
            }
        }
    }
    for candidate in [
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ] {
        let path = PathBuf::from(candidate);
        if path.is_file() {
            return Some(path);
        }
    }
    None
}

fn libreoffice_convert(input: &Path, output_dir: &Path) -> Result<PathBuf, String> {
    let Some(soffice) = find_soffice() else {
        return Err(
            "Microsoft Office is not available and LibreOffice was not found. Install one of them to convert documents."
                .into(),
        );
    };
    let result = Command::new(&soffice)
        .args(["--headless", "--convert-to", "pdf", "--outdir"])
        .arg(output_dir)
        .arg(input)
        .output()
        .map_err(|e| format!("LibreOffice failed: {e}"))?;
    if !result.status.success() {
        return Err(format!(
            "LibreOffice failed: {}",
            String::from_utf8_lossy(&result.stderr).trim()
        ));
    }
    let produced = output_dir.join(format!(
        "{}.pdf",
        input
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("document")
    ));
    if produced.is_file() {
        Ok(produced)
    } else {
        Err("LibreOffice did not produce a PDF file.".into())
    }
}

fn document_to_pdf_sync(args: DocumentToPdfArgs) -> Result<Vec<ConversionResult>, String> {
    if args.paths.is_empty() {
        return Err("Add at least one .docx or .xlsx file".into());
    }
    let mut results: Vec<ConversionResult> = Vec::new();
    let mut missing_tools = 0usize;

    for input in &args.paths {
        let path = PathBuf::from(input);
        if !path.is_file() {
            results.push(ConversionResult::fail(input, "File not found"));
            continue;
        }
        let ext = path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !matches!(ext.as_str(), "docx" | "doc" | "xlsx" | "xls") {
            results.push(ConversionResult::fail(
                input,
                "Only .docx and .xlsx files are supported",
            ));
            continue;
        }
        let dir = args
            .output_dir
            .as_deref()
            .map(PathBuf::from)
            .unwrap_or_else(|| path.parent().map(|p| p.to_path_buf()).unwrap_or_default());
        if !dir.as_os_str().is_empty() {
            let _ = fs::create_dir_all(&dir);
        }
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("document");
        let output = dir.join(format!("{stem}.pdf"));
        let is_excel = ext == "xlsx" || ext == "xls";

        match office_convert(&path, &output, is_excel) {
            Ok(()) => {
                let size = fs::metadata(&output).map(|meta| meta.len()).unwrap_or(0);
                results.push(ConversionResult::ok(input, &output, size));
            }
            Err(office_error) => match libreoffice_convert(&path, &dir) {
                Ok(produced) => {
                    let size = fs::metadata(&produced).map(|meta| meta.len()).unwrap_or(0);
                    results.push(ConversionResult::ok(input, &produced, size));
                }
                Err(lo_error) => {
                    missing_tools += 1;
                    results.push(ConversionResult::fail(
                        input,
                        format!("{office_error} {lo_error}"),
                    ));
                }
            },
        }
    }

    let ok = results.iter().filter(|item| item.ok).count();
    if ok == 0 && missing_tools == results.len() {
        return Err(
            "No PDF converter found. Install Microsoft Office or LibreOffice, then try again."
                .into(),
        );
    }
    Ok(results)
}

#[tauri::command]
pub async fn document_to_pdf(args: DocumentToPdfArgs) -> Result<Vec<ConversionResult>, String> {
    tauri::async_runtime::spawn_blocking(move || document_to_pdf_sync(args))
        .await
        .map_err(|e| e.to_string())?
}
