//! 100% offline background removal.
//!
//! Model: u2netp.onnx (about 4.4 MB) is bundled inside the exe and copied to
//! the app data folder on first run. Inference runs locally with ONNX
//! Runtime (`ort`); no internet is needed.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat};
use ort::session::Session;
use ort::value::Tensor;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::settings::data_dir;

const MODEL_FILE: &str = "u2netp.onnx";
/// The model is embedded in the binary so it ships with the app.
const BUNDLED_MODEL: &[u8] = include_bytes!("../resources/u2netp.onnx");
const MODEL_URL: &str =
    "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx";
const INPUT_SIZE: u32 = 320;
const MODEL_MIN_BYTES: u64 = 1_000_000;

/// Cached ONNX session. The model is loaded once per app run.
static SESSION: Mutex<Option<Session>> = Mutex::new(None);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    pub ready: bool,
    pub path: String,
    pub size_mb: f64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelProgress {
    pub downloaded: u64,
    pub total: u64,
    pub percent: f64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BgResult {
    pub output: String,
    pub preview: String,
    pub ms: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveBgArgs {
    pub input: String,
    pub output_dir: Option<String>,
}

fn model_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("models").join(MODEL_FILE))
}

fn status_for(path: &PathBuf) -> ModelStatus {
    let size = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
    ModelStatus {
        ready: size >= MODEL_MIN_BYTES,
        path: path.to_string_lossy().to_string(),
        size_mb: size as f64 / (1024.0 * 1024.0),
    }
}

/// Copy the bundled model into the app data folder when it is missing or old.
pub fn ensure_bundled_model(app: &AppHandle) {
    let Ok(path) = model_path(app) else {
        return;
    };
    let current = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    if current >= MODEL_MIN_BYTES {
        return;
    }
    if let Some(parent) = path.parent() {
        if fs::create_dir_all(parent).is_err() {
            return;
        }
    }
    let part = path.with_extension("onnx.part");
    if fs::write(&part, BUNDLED_MODEL).is_err() {
        return;
    }
    let _ = fs::rename(&part, &path);
    if let Ok(mut session) = SESSION.lock() {
        *session = None;
    }
}

#[tauri::command]
pub fn bg_model_status(app: AppHandle) -> Result<ModelStatus, String> {
    ensure_bundled_model(&app);
    Ok(status_for(&model_path(&app)?))
}

#[tauri::command]
pub async fn download_bg_model(app: AppHandle) -> Result<ModelStatus, String> {
    tauri::async_runtime::spawn_blocking(move || download_bg_model_sync(&app))
        .await
        .map_err(|e| e.to_string())?
}

fn download_bg_model_sync(app: &AppHandle) -> Result<ModelStatus, String> {
    let path = model_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create model folder: {e}"))?;
    }
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .user_agent("TalonBar/0.1")
        .build()
        .map_err(|e| e.to_string())?;
    let mut response = client
        .get(MODEL_URL)
        .send()
        .map_err(|e| format!("Could not download the model: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("Model download failed ({})", response.status()));
    }
    let total = response.content_length().unwrap_or(0);
    let part = path.with_extension("onnx.part");
    let mut file = File::create(&part).map_err(|e| format!("Could not create model file: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = response
            .read(&mut buffer)
            .map_err(|e| format!("Model download interrupted: {e}"))?;
        if read == 0 {
            break;
        }
        file.write_all(&buffer[..read])
            .map_err(|e| format!("Could not write model file: {e}"))?;
        downloaded += read as u64;
        if last_emit.elapsed().as_millis() >= 120 {
            last_emit = Instant::now();
            let percent = if total > 0 {
                downloaded as f64 / total as f64 * 100.0
            } else {
                0.0
            };
            let _ = app.emit(
                "talon://model-progress",
                ModelProgress {
                    downloaded,
                    total,
                    percent,
                },
            );
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    // Final tick so the UI reaches 100 %.
    let _ = app.emit(
        "talon://model-progress",
        ModelProgress {
            downloaded,
            total: total.max(downloaded),
            percent: 100.0,
        },
    );

    if downloaded < MODEL_MIN_BYTES {
        let _ = fs::remove_file(&part);
        return Err("The downloaded model file is incomplete. Check your connection and try again.".into());
    }
    fs::rename(&part, &path).map_err(|e| format!("Could not store the model: {e}"))?;
    if let Ok(mut session) = SESSION.lock() {
        *session = None;
    }
    Ok(status_for(&path))
}

#[tauri::command]
pub async fn remove_background(app: AppHandle, args: RemoveBgArgs) -> Result<BgResult, String> {
    tauri::async_runtime::spawn_blocking(move || remove_background_sync(&app, args))
        .await
        .map_err(|e| e.to_string())?
}

fn remove_background_sync(app: &AppHandle, args: RemoveBgArgs) -> Result<BgResult, String> {
    let started = Instant::now();
    ensure_bundled_model(app);
    let model = model_path(app)?;
    if fs::metadata(&model).map(|meta| meta.len()).unwrap_or(0) < MODEL_MIN_BYTES {
        return Err(
            "Could not restore the bundled background model. Restart TalonBar and try again."
                .into(),
        );
    }
    let input_path = PathBuf::from(&args.input);
    if !input_path.is_file() {
        return Err(format!("Image not found: {}", args.input));
    }
    // Guess the format from the file bytes, not the extension (e.g. .jfif files).
    let reader = image::ImageReader::open(&input_path)
        .map_err(|e| format!("Could not open image: {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("Could not read image: {e}"))?;
    let original = reader
        .decode()
        .map_err(|e| format!("Could not read image: {e}"))?
        .to_rgba8();
    let (orig_w, orig_h) = original.dimensions();

    // 1) Pre-process: 320x320 RGB, ImageNet normalisation, NCHW tensor.
    let small = DynamicImage::ImageRgba8(original.clone())
        .resize_exact(INPUT_SIZE, INPUT_SIZE, FilterType::Triangle)
        .to_rgb8();
    let plane = (INPUT_SIZE * INPUT_SIZE) as usize;
    let mut tensor = vec![0f32; 3 * plane];
    let mean = [0.485f32, 0.456, 0.406];
    let std = [0.229f32, 0.224, 0.225];
    for (x, y, pixel) in small.enumerate_pixels() {
        let index = y as usize * INPUT_SIZE as usize + x as usize;
        for channel in 0..3 {
            tensor[channel * plane + index] =
                (pixel.0[channel] as f32 / 255.0 - mean[channel]) / std[channel];
        }
    }

    // 2) Inference on the CPU with the cached session.
    let mut guard = SESSION
        .lock()
        .map_err(|_| "Model lock failed".to_string())?;
    if guard.is_none() {
        let session = Session::builder()
            .map_err(|e| format!("Could not start ONNX Runtime: {e}"))?
            .with_intra_threads(2)
            .map_err(|e| format!("Could not configure ONNX Runtime: {e}"))?
            .commit_from_file(&model)
            .map_err(|e| format!("Could not load the model: {e}"))?;
        *guard = Some(session);
    }
    let session = guard
        .as_mut()
        .ok_or_else(|| "Model session is not available".to_string())?;
    let input = Tensor::from_array((
        vec![1usize, 3, INPUT_SIZE as usize, INPUT_SIZE as usize],
        tensor,
    ))
    .map_err(|e| format!("Could not build the model input: {e}"))?;
    let outputs = session
        .run(ort::inputs![input])
        .map_err(|e| format!("Background removal failed: {e}"))?;
    let (_, values) = outputs[0]
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("Could not read the model output: {e}"))?;
    let mut mask: Vec<f32> = values.iter().copied().collect();
    drop(outputs);
    drop(guard);

    if mask.len() < plane {
        return Err("The model returned an unexpected output.".into());
    }
    mask.truncate(plane);

    // 3) Normalise the saliency map (min-max, as in the U2-Net reference code).
    let (mut min, mut max) = (f32::INFINITY, f32::NEG_INFINITY);
    for value in &mask {
        if value.is_finite() {
            if *value < min {
                min = *value;
            }
            if *value > max {
                max = *value;
            }
        }
    }
    let range = if (max - min).abs() < 1e-6 { 1.0 } else { max - min };
    let mask_bytes: Vec<u8> = mask
        .iter()
        .map(|value| {
            let normalized = if value.is_finite() {
                ((value - min) / range).clamp(0.0, 1.0)
            } else {
                0.0
            };
            (normalized * 255.0).round() as u8
        })
        .collect();
    let mask_small = image::GrayImage::from_raw(INPUT_SIZE, INPUT_SIZE, mask_bytes)
        .ok_or_else(|| "Could not build the mask image".to_string())?;
    let mask_full = image::imageops::resize(&mask_small, orig_w, orig_h, FilterType::Triangle);

    // 4) Apply the mask as alpha and write a transparent PNG.
    let mut output_image = original;
    for (x, y, pixel) in output_image.enumerate_pixels_mut() {
        pixel.0[3] = mask_full.get_pixel(x, y).0[0];
    }
    let dir = args
        .output_dir
        .as_deref()
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            input_path
                .parent()
                .map(|p| p.to_path_buf())
                .unwrap_or_default()
        });
    if !dir.as_os_str().is_empty() {
        fs::create_dir_all(&dir).map_err(|e| format!("Could not create output folder: {e}"))?;
    }
    let stem = input_path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("image");
    let output_path = dir.join(format!("{stem}_nobg.png"));
    output_image
        .save_with_format(&output_path, ImageFormat::Png)
        .map_err(|e| format!("Could not save the PNG: {e}"))?;

    // 5) Small preview as a PNG data URL for the panel.
    let preview_image = DynamicImage::ImageRgba8(output_image).resize(360, 360, FilterType::Triangle);
    let mut png: Vec<u8> = Vec::new();
    preview_image
        .write_to(&mut std::io::Cursor::new(&mut png), ImageFormat::Png)
        .map_err(|e| format!("Could not build the preview: {e}"))?;
    let preview = format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&png)
    );

    Ok(BgResult {
        output: output_path.to_string_lossy().to_string(),
        preview,
        ms: started.elapsed().as_millis() as u64,
    })
}
