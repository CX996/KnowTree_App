//! 数据目录管理：默认位置、自定义位置、迁移数据库文件。

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

pub const DATABASE_FILE: &str = "knowtree.sqlite3";
const CONFIG_FILE: &str = "storage.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageLocation {
    pub default_dir: String,
    pub current_dir: String,
    pub custom: bool,
    pub database_file: String,
}

#[derive(Debug, Default, Deserialize, Serialize)]
struct StorageConfig {
    #[serde(default)]
    data_dir: Option<String>,
}

fn database_variants(dir: &Path) -> [PathBuf; 3] {
    let name = DATABASE_FILE;
    [
        dir.join(name),
        dir.join(format!("{name}-wal")),
        dir.join(format!("{name}-shm")),
    ]
}

fn read_config(path: &Path) -> StorageConfig {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_config(path: &Path, config: &StorageConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("无法创建配置目录：{error}"))?;
    }
    let text =
        serde_json::to_string_pretty(config).map_err(|error| format!("无法序列化配置：{error}"))?;
    fs::write(path, text).map_err(|error| format!("无法写入配置：{error}"))
}

/// 把数据库及 WAL/SHM 附属文件移动到新目录。
/// 目标目录已有数据库时拒绝覆盖，失败时清理已复制的一半文件。
fn move_database(from: &Path, to: &Path) -> Result<(), String> {
    if paths_equal(from, to) {
        return Ok(());
    }
    if to.join(DATABASE_FILE).exists() {
        return Err(format!(
            "目标目录已有知树数据文件（{DATABASE_FILE}），请换一个空目录。"
        ));
    }
    fs::create_dir_all(to).map_err(|error| format!("无法创建目标目录：{error}"))?;

    let sources = database_variants(from);
    let targets = database_variants(to);
    let mut copied: Vec<PathBuf> = Vec::new();

    for (source, target) in sources.iter().zip(targets.iter()) {
        if !source.exists() {
            continue;
        }
        if let Err(error) = fs::copy(source, target) {
            for path in &copied {
                let _ = fs::remove_file(path);
            }
            return Err(format!("复制数据文件失败：{error}"));
        }
        copied.push(target.clone());
    }

    for source in &sources {
        if source.exists() {
            fs::remove_file(source)
                .map_err(|error| format!("已复制到新目录，但无法删除旧文件：{error}"))?;
        }
    }

    Ok(())
}

fn paths_equal(a: &Path, b: &Path) -> bool {
    if let (Ok(a), Ok(b)) = (fs::canonicalize(a), fs::canonicalize(b)) {
        return a == b;
    }
    a == b
}

fn display(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

fn default_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| format!("无法定位默认数据目录：{error}"))
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join(CONFIG_FILE))
        .map_err(|error| format!("无法定位配置目录：{error}"))
}

fn current_dir(app: &AppHandle) -> Result<(PathBuf, PathBuf, bool), String> {
    let default = default_dir(app)?;
    let config = read_config(&config_path(app)?);
    let custom = config
        .data_dir
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from);

    match custom {
        Some(dir) => Ok((default, dir, true)),
        None => Ok((default.clone(), default, false)),
    }
}

fn location(default: &Path, current: &Path, custom: bool) -> StorageLocation {
    StorageLocation {
        default_dir: display(default),
        current_dir: display(current),
        custom,
        database_file: DATABASE_FILE.to_string(),
    }
}

#[tauri::command]
pub fn storage_location(app: AppHandle) -> Result<StorageLocation, String> {
    let (default, current, custom) = current_dir(&app)?;
    Ok(location(&default, &current, custom))
}

#[tauri::command]
pub fn set_storage_dir(
    app: AppHandle,
    dir: Option<String>,
    move_data: bool,
) -> Result<StorageLocation, String> {
    let (default, current, _) = current_dir(&app)?;

    let target = match dir {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return Err("数据目录不能为空".to_string());
            }
            let path = PathBuf::from(trimmed);
            if !path.is_absolute() {
                return Err("请选择一个绝对路径目录".to_string());
            }
            path
        }
        None => default.clone(),
    };

    let is_default = paths_equal(&target, &default);
    let target = if is_default { default.clone() } else { target };

    if move_data {
        if !paths_equal(&target, &current) {
            move_database(&current, &target)?;
        }
    } else if !target.exists() {
        fs::create_dir_all(&target).map_err(|error| format!("无法创建数据目录：{error}"))?;
    }

    let config = StorageConfig {
        data_dir: if is_default {
            None
        } else {
            Some(display(&target))
        },
    };
    write_config(&config_path(&app)?, &config)?;

    Ok(location(&default, &target, !is_default))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "knowtree-storage-{}-{name}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn moves_database_and_sidecar_files() {
        let root = temp_dir("move");
        let from = root.join("from");
        let to = root.join("to");
        fs::create_dir_all(&from).unwrap();
        fs::write(from.join(DATABASE_FILE), b"db").unwrap();
        fs::write(from.join(format!("{DATABASE_FILE}-wal")), b"wal").unwrap();
        fs::write(from.join(format!("{DATABASE_FILE}-shm")), b"shm").unwrap();

        move_database(&from, &to).unwrap();

        assert_eq!(fs::read(to.join(DATABASE_FILE)).unwrap(), b"db");
        assert_eq!(fs::read(to.join(format!("{DATABASE_FILE}-wal"))).unwrap(), b"wal");
        assert_eq!(fs::read(to.join(format!("{DATABASE_FILE}-shm"))).unwrap(), b"shm");
        assert!(!from.join(DATABASE_FILE).exists());
        assert!(!from.join(format!("{DATABASE_FILE}-wal")).exists());
        assert!(!from.join(format!("{DATABASE_FILE}-shm")).exists());

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_to_overwrite_an_existing_database() {
        let root = temp_dir("conflict");
        let from = root.join("from");
        let to = root.join("to");
        fs::create_dir_all(&from).unwrap();
        fs::create_dir_all(&to).unwrap();
        fs::write(from.join(DATABASE_FILE), b"db").unwrap();
        fs::write(to.join(DATABASE_FILE), b"existing").unwrap();

        let error = move_database(&from, &to).unwrap_err();

        assert!(error.contains("已有"), "unexpected error: {error}");
        assert_eq!(fs::read(from.join(DATABASE_FILE)).unwrap(), b"db");
        assert_eq!(fs::read(to.join(DATABASE_FILE)).unwrap(), b"existing");

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn round_trips_the_config_file() {
        let root = temp_dir("config");
        let path = root.join(CONFIG_FILE);
        let config = StorageConfig {
            data_dir: Some("E:/knowtree".to_string()),
        };

        write_config(&path, &config).unwrap();
        let read = read_config(&path);

        assert_eq!(read.data_dir.as_deref(), Some("E:/knowtree"));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn missing_or_broken_config_falls_back_to_default() {
        let root = temp_dir("broken-config");
        let missing = root.join("missing.json");
        assert_eq!(read_config(&missing).data_dir, None);

        let broken = root.join(CONFIG_FILE);
        fs::write(&broken, b"{not json").unwrap();
        assert_eq!(read_config(&broken).data_dir, None);

        fs::remove_dir_all(root).unwrap();
    }
}
