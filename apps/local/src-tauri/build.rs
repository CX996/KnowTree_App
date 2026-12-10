use std::path::PathBuf;

fn main() {
    // windres（MinGW）无法打开含非 ASCII 字符的路径，先把图标复制到 ASCII 的
    // OUT_DIR 再交给 tauri-build。MSVC 的 rc.exe 不受影响。
    let icon = ascii_window_icon();
    let windows = tauri_build::WindowsAttributes::new().window_icon_path(icon);
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows))
        .expect("failed to run tauri-build");
}

fn ascii_window_icon() -> PathBuf {
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let source = manifest_dir.join("icons").join("icon.ico");
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let destination = if out_dir.to_string_lossy().is_ascii() {
        out_dir.join("window-icon.ico")
    } else {
        std::env::temp_dir().join("knowtree-window-icon.ico")
    };
    match std::fs::copy(&source, &destination) {
        Ok(_) => destination,
        Err(_) => source,
    }
}
