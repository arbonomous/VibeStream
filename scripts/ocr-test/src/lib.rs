#[cfg(test)]
#[path = "../../../apps/desktop-companion/src-tauri/src/ocr.rs"]
mod ocr;
#[cfg(test)]
#[path = "../../../apps/desktop-companion/src-tauri/src/redact.rs"]
mod redact;

#[test]
fn burns_fake_key_in_fixture_before_transport() {
    let png = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/fixture.png")).unwrap();
    let mut frame = image::load_from_memory(&png).unwrap().into_rgba8();
    let original = frame.clone();
    let count =
        ocr::burn_redactions(&mut frame, &png).expect("install tesseract before running OCR tests");
    assert!(count > 0, "test key must be detected");
    let sample = |im: &image::RgbaImage| {
        (70..128)
            .flat_map(|y| (24..575).map(move |x| (x, y)))
            .filter(|&(x, y)| im.get_pixel(x, y)[0] == 0)
            .count()
    };
    assert!(sample(&frame) > sample(&original) + 3000);
    for y in 0..55 {
        for x in 0..650 {
            assert_eq!(frame.get_pixel(x, y), original.get_pixel(x, y));
        }
    }
    if let Some(path) = std::env::var_os("VS_TEST_MASKED_OUTPUT") {
        frame.save(path).unwrap();
    }
}
