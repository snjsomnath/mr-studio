//! Pictures and video for slideshow steps (#197). A site keeps them under `data/media/`,
//! stored as they came (never converted), and a `media` layer names its file by that path.
//! Only formats every browser shows are taken: PNG, JPEG, WebP and GIF pictures, MP4 and
//! WebM video.

use std::path::Path;

use crate::sound::file_name;

/// The folder pictures and video live in, relative to the site folder.
pub const MEDIA_DIR: &str = "data/media";
/// The largest picture or video a site takes: a few minutes of video, not a film.
pub const MAX_MEDIA_BYTES: usize = 200 * 1024 * 1024;

const EXTENSIONS: [&str; 6] = ["png", "jpg", "webp", "gif", "mp4", "webm"];

/// The format of `bytes`, by its first bytes, as a file extension.
pub fn kind(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("jpg"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        // MP4 and QuickTime share the ISO box format; browsers play the H.264 ones either way.
        [_, _, _, _, b'f', b't', b'y', b'p', ..] => Some("mp4"),
        [0x1A, 0x45, 0xDF, 0xA3, ..] => Some("webm"),
        _ => None,
    }
}

/// Saves a picture or video into the site and returns its path relative to the site folder.
pub fn save(site_dir: &Path, name: &str, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_MEDIA_BYTES {
        return Err(format!(
            "This file is {} MB; a site takes pictures and video up to {} MB.",
            bytes.len() / 1_048_576,
            MAX_MEDIA_BYTES / 1_048_576
        ));
    }
    let extension =
        kind(bytes).ok_or("This file is not a picture or video MR Studio can show. Use PNG, JPEG, WebP or GIF, or MP4 or WebM video.")?;
    let file = file_name(name, extension).replacen("sound.", "media.", 1);
    let file = free_name(&site_dir.join(MEDIA_DIR), &file, bytes);
    let relative = format!("{MEDIA_DIR}/{file}");
    let path = site_dir.join(&relative);
    std::fs::create_dir_all(path.parent().expect("inside data/")).map_err(|e| e.to_string())?;
    let partial = path.with_extension(format!("{extension}.part"));
    std::fs::write(&partial, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&partial, &path).map_err(|e| e.to_string())?;
    Ok(relative)
}

/// The site's SVG drawings and pictograms (#763): `data/media/*.svg` and
/// `data/media/icons/*.svg`, sorted. Not in `list`, which is pictures and video for slides.
pub fn drawings(site_dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    for folder in [MEDIA_DIR.to_string(), format!("{MEDIA_DIR}/icons")] {
        let Ok(entries) = std::fs::read_dir(site_dir.join(&folder)) else { continue };
        out.extend(
            entries
                .filter_map(|e| e.ok())
                .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
                .filter_map(|e| e.file_name().to_str().map(str::to_string))
                .filter(|n| n.to_ascii_lowercase().ends_with(".svg"))
                .map(|n| format!("{folder}/{n}")),
        );
    }
    out.sort();
    out
}

/// The most a drawing or pictogram may weigh; the same as the panels' safe list (#673).
pub const MAX_DRAWING_BYTES: usize = 200_000;

/// Saves an SVG drawing for a Drawing panel under `data/media/`, or a pictogram under
/// `data/media/icons/` (#763), and returns its path relative to the site folder. The editor
/// checks it against the drawings' safe list first, and every page checks it again before it
/// draws it; this refuses what is plainly not a drawing.
pub fn save_drawing(site_dir: &Path, name: &str, bytes: &[u8], icon: bool) -> Result<String, String> {
    if bytes.len() > MAX_DRAWING_BYTES {
        return Err(format!("This drawing is {} kB; a drawing may be {} kB.", bytes.len() / 1000, MAX_DRAWING_BYTES / 1000));
    }
    let text = std::str::from_utf8(bytes).map_err(|_| "This file is not an SVG drawing (it is not text).".to_string())?;
    let lower = text.to_ascii_lowercase();
    if !lower.contains("<svg") {
        return Err("This file is not an SVG drawing.".into());
    }
    if lower.contains("<script") || lower.contains("<foreignobject") {
        return Err("This drawing has a script or embedded page in it, which MR Studio does not show.".into());
    }
    let folder = if icon { format!("{MEDIA_DIR}/icons") } else { MEDIA_DIR.to_string() };
    let file = file_name(name, "svg").replacen("sound.", if icon { "pictogram." } else { "drawing." }, 1);
    let file = free_name(&site_dir.join(&folder), &file, bytes);
    let relative = format!("{folder}/{file}");
    let path = site_dir.join(&relative);
    std::fs::create_dir_all(path.parent().expect("inside data/")).map_err(|e| e.to_string())?;
    let partial = path.with_extension("svg.part");
    std::fs::write(&partial, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&partial, &path).map_err(|e| e.to_string())?;
    Ok(relative)
}

/// The name `file` is saved under in `folder` (#512): its own while that is free or already
/// holds exactly these bytes, else the next free one (`street-2.jpg`). A picture a slide
/// shows is never replaced by another that happens to have its name.
pub(crate) fn free_name(folder: &Path, file: &str, bytes: &[u8]) -> String {
    let (stem, extension) = file.rsplit_once('.').unwrap_or((file, ""));
    let mut candidate = file.to_string();
    let mut n = 1;
    loop {
        let path = folder.join(&candidate);
        let taken = path.exists();
        let same = taken
            && std::fs::metadata(&path).is_ok_and(|m| m.len() == bytes.len() as u64)
            && std::fs::read(&path).is_ok_and(|b| b == bytes);
        if !taken || same {
            return candidate;
        }
        n += 1;
        candidate = if extension.is_empty() { format!("{stem}-{n}") } else { format!("{stem}-{n}.{extension}") };
    }
}

/// The pictures and video a site has, as paths relative to the site folder, sorted.
pub fn list(site_dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(site_dir.join(MEDIA_DIR)) else { return Vec::new() };
    let mut out: Vec<String> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().to_str().map(str::to_string))
        .filter(|n| {
            Path::new(n).extension().and_then(|e| e.to_str()).is_some_and(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        })
        .map(|n| format!("{MEDIA_DIR}/{n}"))
        .collect();
    out.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drawings_and_pictograms_go_to_their_folders() {
        let dir = std::env::temp_dir().join(format!("mrs-drawings-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="4"/></svg>"#;
        assert_eq!(save_drawing(&dir, "Bänk.svg", svg, true).unwrap(), "data/media/icons/bank.svg");
        assert_eq!(save_drawing(&dir, "Dial.svg", svg, false).unwrap(), "data/media/dial.svg");
        assert_eq!(save_drawing(&dir, "Dial.svg", svg, false).unwrap(), "data/media/dial.svg", "the same file again is the same file");
        assert!(dir.join("data/media/icons/bank.svg").is_file());
        assert!(save_drawing(&dir, "x.svg", b"<html></html>", false).unwrap_err().contains("not an SVG"));
        assert!(save_drawing(&dir, "x.svg", b"<svg><script>alert(1)</script></svg>", false).is_err());
        assert!(save_drawing(&dir, "x.svg", &vec![b' '; MAX_DRAWING_BYTES + 1], false).unwrap_err().contains("kB"));
        // Not a picture for slides: the media list stays pictures and video.
        assert!(list(&dir).is_empty());
        assert_eq!(drawings(&dir), ["data/media/dial.svg", "data/media/icons/bank.svg"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn knows_pictures_and_video_by_their_first_bytes() {
        assert_eq!(kind(b"\x89PNG\r\n\x1a\n"), Some("png"));
        assert_eq!(kind(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpg"));
        assert_eq!(kind(b"RIFF\x24\x00\x00\x00WEBPVP8 "), Some("webp"));
        assert_eq!(kind(b"GIF89a"), Some("gif"));
        assert_eq!(kind(b"\x00\x00\x00\x20ftypisom"), Some("mp4"));
        assert_eq!(kind(&[0x1A, 0x45, 0xDF, 0xA3, 0x9F]), Some("webm"));
        assert_eq!(kind(b"RIFF\x24\x00\x00\x00WAVEfmt "), None);
        assert_eq!(kind(b"{\"type\":\"FeatureCollection\"}"), None);
    }

    #[test]
    fn saves_and_lists_media() {
        let dir = std::env::temp_dir().join(format!("mrs-media-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(save(&dir, "Satellit (nu).PNG", b"\x89PNG\r\n\x1a\n").unwrap(), "data/media/satellit-nu.png");
        assert_eq!(save(&dir, "???", b"\x00\x00\x00\x20ftypisom").unwrap(), "data/media/media.mp4");
        assert!(save(&dir, "notes.txt", b"hello").is_err());
        // Another picture with a name that is taken is saved beside it (#512); the same picture again is the same file.
        assert_eq!(save(&dir, "satellit-nu.png", b"\x89PNG\r\n\x1a\nother").unwrap(), "data/media/satellit-nu-2.png");
        assert_eq!(save(&dir, "satellit-nu.png", b"\x89PNG\r\n\x1a\n").unwrap(), "data/media/satellit-nu.png");
        assert_eq!(std::fs::read(dir.join("data/media/satellit-nu.png")).unwrap(), b"\x89PNG\r\n\x1a\n");
        std::fs::remove_file(dir.join("data/media/satellit-nu-2.png")).unwrap();
        assert_eq!(list(&dir), vec!["data/media/media.mp4".to_string(), "data/media/satellit-nu.png".to_string()]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
