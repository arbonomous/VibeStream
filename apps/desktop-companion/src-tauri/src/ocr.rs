use std::io::Cursor;

struct OcrBox {
    left: u32,
    top: u32,
    width: u32,
    height: u32,
    text: String,
}

#[cfg(target_os = "macos")]
static BUNDLED_OCR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

#[cfg(target_os = "macos")]
pub fn set_bundled_ocr(path: std::path::PathBuf) {
    let _ = BUNDLED_OCR.set(path);
}

fn ocr_program() -> (std::path::PathBuf, bool) {
    if let Some(path) = std::env::var_os("VS_OCR_BIN") {
        return (path.into(), true);
    }
    #[cfg(target_os = "macos")]
    if let Some(path) = BUNDLED_OCR.get() {
        return (path.clone(), false);
    }
    let tesseract = ["/opt/homebrew/bin/tesseract", "/usr/local/bin/tesseract"]
        .into_iter()
        .map(std::path::PathBuf::from)
        .find(|p| p.is_file())
        .unwrap_or_else(|| "tesseract".into());
    (tesseract, true)
}

/// OCR reads only local pixels over stdin. EOF or failed subprocess means
/// an unavailable scan, not a clean result.
fn ocr_words(png: &[u8]) -> Option<Vec<OcrBox>> {
    use std::io::{Read, Write};
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    let (program, tesseract) = ocr_program();
    let mut command = Command::new(program);
    if tesseract {
        command.args(["stdin", "stdout", "tsv"]);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;
    let started = Instant::now();
    let data = png.to_vec();
    let writer = std::thread::spawn(move || stdin.write_all(&data));
    let reader = std::thread::spawn(move || {
        let mut result = Vec::new();
        stdout.take(2 * 1024 * 1024).read_to_end(&mut result)?;
        Ok::<_, std::io::Error>(result)
    });
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() < Duration::from_secs(6) => {
                std::thread::sleep(Duration::from_millis(15))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    if !status.success() {
        return None;
    }
    writer.join().ok()?.ok()?;
    let raw = reader.join().ok()?.ok()?;
    let tsv = std::str::from_utf8(&raw).ok()?;
    if !tsv.starts_with("level\tpage_num\t") {
        return None;
    }
    let mut boxes = Vec::new();
    for line in tsv.lines().skip(1) {
        let f: Vec<&str> = line.split('\t').collect();
        if f.len() < 12 || f[0] != "5" {
            continue; // level 5 = word
        }
        let text = f[11].trim();
        if text.is_empty() {
            continue;
        }
        let (Ok(left), Ok(top), Ok(width), Ok(height)) = (
            f[6].parse::<u32>(),
            f[7].parse::<u32>(),
            f[8].parse::<u32>(),
            f[9].parse::<u32>(),
        ) else {
            continue;
        };
        boxes.push(OcrBox {
            left,
            top,
            width,
            height,
            text: text.to_string(),
        });
    }
    Some(boxes)
}

/// Build a second OCR view that amplifies faint text relative to its local
/// background. Normalizing polarity by background brightness also makes
/// light text on dark UI panels look like dark text on white paper. The
/// transform does not affect the frame sent to the viewer.
fn contrast_ocr_input(original: &image::RgbaImage) -> Option<Vec<u8>> {
    let (width, height) = (original.width() as usize, original.height() as usize);
    // Refuse pathological window dimensions rather than skip the extra scan.
    if width == 0 || height == 0 || width.checked_mul(height)? > 3_000_000 {
        return None;
    }
    let gray = image::DynamicImage::ImageRgba8(original.clone()).into_luma8();
    let stride = width + 1;
    let mut summed = vec![0u32; stride * (height + 1)];
    for y in 0..height {
        let mut row = 0u32;
        for x in 0..width {
            row += u32::from(gray.get_pixel(x as u32, y as u32)[0]);
            summed[(y + 1) * stride + x + 1] = summed[y * stride + x + 1] + row;
        }
    }
    let normalized = image::GrayImage::from_fn(width as u32, height as u32, |x, y| {
        let (x, y) = (x as usize, y as usize);
        let (x0, y0) = (x.saturating_sub(9), y.saturating_sub(9));
        let (x1, y1) = ((x + 10).min(width), (y + 10).min(height));
        let sum = summed[y1 * stride + x1] + summed[y0 * stride + x0]
            - summed[y0 * stride + x1]
            - summed[y1 * stride + x0];
        let background = sum as f32 / ((x1 - x0) * (y1 - y0)) as f32;
        let delta = f32::from(gray.get_pixel(x as u32, y as u32)[0]) - background;
        let signed = if background > 127.0 { delta } else { -delta };
        image::Luma([(255.0 + 18.0 * signed).clamp(0.0, 255.0) as u8])
    });
    let scaled = image::imageops::resize(
        &normalized,
        (width * 2) as u32,
        (height * 2) as u32,
        image::imageops::FilterType::CatmullRom,
    );
    let mut output = Cursor::new(Vec::new());
    image::DynamicImage::ImageLuma8(scaled)
        .write_to(&mut output, image::ImageFormat::Png)
        .ok()?;
    Some(output.into_inner())
}

/// Burn an opaque rectangle from the union of the ordinary OCR pass and the
/// local-contrast OCR pass. Both must complete; an unavailable pass drops the
/// frame. Successful OCR still cannot guarantee detection of every secret.
pub fn burn_redactions(img: &mut image::RgbaImage, png: &[u8]) -> Option<u32> {
    let words = ocr_words(png)?;
    let contrast = contrast_ocr_input(img)?;
    let more_words = ocr_words(&contrast)?;
    let rules = crate::redact::rules();
    let (fw, fh) = (img.width(), img.height());
    let mut burned = 0u32;
    for (w, scale) in words
        .into_iter()
        .map(|w| (w, 1u32))
        .chain(more_words.into_iter().map(|w| (w, 2u32)))
    {
        // Be conservative about common OCR errors in email-like tokens. An
        // ambiguous '@' is better over-redacted than left partially readable.
        let hit = w.text.contains('@')
            || rules.iter().any(|r| r.pattern.is_match(&w.text))
            || (w.text.len() >= 20 && crate::redact::shannon_entropy(&w.text) >= 4.5);
        if !hit {
            continue;
        }
        // Round right and bottom bounds outward, then cover glyph edges.
        let pad = 3;
        let x0 = (w.left / scale).saturating_sub(pad).min(fw);
        let y0 = (w.top / scale).saturating_sub(pad).min(fh);
        let x1 = w
            .left
            .saturating_add(w.width)
            .div_ceil(scale)
            .saturating_add(pad)
            .min(fw);
        let y1 = w
            .top
            .saturating_add(w.height)
            .div_ceil(scale)
            .saturating_add(pad)
            .min(fh);
        if x0 >= x1 || y0 >= y1 {
            continue;
        }
        for y in y0..y1 {
            for x in x0..x1 {
                img.put_pixel(x, y, image::Rgba([0, 0, 0, 255]));
            }
        }
        burned += 1;
    }
    Some(burned)
}
