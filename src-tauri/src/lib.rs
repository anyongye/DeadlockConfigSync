use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const APP_ID: &str = "1422450";
const BACKUP_ROOT: &str = "deadlock-config-backups";
const SETTINGS_FILE: &str = "app-settings.json";

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct SteamAccount {
    steam_id: String,
    persona_name: Option<String>,
    path: String,
    has_deadlock_config: bool,
    file_count: u64,
    folder_size: u64,
    modified_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncResult {
    target_steam_id: String,
    backup_path: Option<String>,
    copied_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BackupEntry {
    name: String,
    target_steam_id: String,
    path: String,
    created_at: Option<String>,
    file_count: u64,
    folder_size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppSettings {
    pinned_source_id: Option<String>,
    cached_accounts: Vec<SteamAccount>,
    backup_retention_limit: Option<u64>,
}

#[tauri::command]
fn load_settings() -> Result<AppSettings, String> {
    let settings_path = settings_path()?;
    let Ok(content) = fs::read_to_string(settings_path) else {
        return Ok(AppSettings {
            pinned_source_id: None,
            cached_accounts: Vec::new(),
            backup_retention_limit: None,
        });
    };

    Ok(AppSettings {
        pinned_source_id: read_json_string_field(&content, "pinnedSourceId"),
        cached_accounts: read_cached_accounts(&content),
        backup_retention_limit: read_json_u64_field(&content, "backupRetentionLimit").filter(|limit| *limit > 0),
    })
}

#[tauri::command]
fn save_pinned_source_id(steam_id: String) -> Result<(), String> {
    validate_steam_id(&steam_id)?;
    let mut settings = load_settings()?;
    settings.pinned_source_id = Some(steam_id);
    write_settings(&settings)
}

#[tauri::command]
fn save_cached_accounts(accounts: Vec<SteamAccount>) -> Result<(), String> {
    let mut settings = load_settings()?;
    settings.cached_accounts = accounts;
    write_settings(&settings)
}

#[tauri::command]
fn save_backup_retention_limit(limit: Option<u64>) -> Result<(), String> {
    let normalized_limit = limit.filter(|value| *value > 0);
    let mut settings = load_settings()?;
    settings.backup_retention_limit = normalized_limit;
    write_settings(&settings)?;

    if let Some(limit) = normalized_limit {
        prune_old_backups(limit)?;
    }

    Ok(())
}

#[tauri::command]
fn list_backups() -> Result<Vec<BackupEntry>, String> {
    let backup_root = backup_root_path()?;
    if !backup_root.is_dir() {
        return Ok(Vec::new());
    }

    let mut backups = Vec::new();
    for entry in fs::read_dir(&backup_root).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let metadata = entry.metadata().map_err(|error| error.to_string())?;
        if !metadata.is_dir() {
            continue;
        }

        let name = entry.file_name().to_string_lossy().to_string();
        let target_steam_id = name.split('-').next().unwrap_or("").to_string();
        let (file_count, folder_size, _) = folder_stats(&entry.path())?;
        let created_at = metadata
            .created()
            .or_else(|_| metadata.modified())
            .ok()
            .and_then(system_time_to_secs);

        backups.push(BackupEntry {
            name,
            target_steam_id,
            path: entry.path().to_string_lossy().to_string(),
            created_at,
            file_count,
            folder_size,
        });
    }

    sort_backups_newest_first(&mut backups);
    Ok(backups)
}

#[tauri::command]
fn clear_backups() -> Result<(), String> {
    let backup_root = backup_root_path()?;
    if backup_root.exists() {
        fs::remove_dir_all(&backup_root).map_err(|error| error.to_string())?;
    }
    fs::create_dir_all(&backup_root).map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_backups(names: Vec<String>) -> Result<(), String> {
    let backup_root = backup_root_path()?;

    for name in names {
        if !is_safe_backup_name(&name) {
            return Err(format!("Invalid backup name: {name}"));
        }

        let backup_path = backup_root.join(name);
        if backup_path.is_dir() {
            fs::remove_dir_all(backup_path).map_err(|error| error.to_string())?;
        }
    }

    Ok(())
}

#[tauri::command]
fn open_backups_folder() -> Result<(), String> {
    let backup_root = backup_root_path()?;
    fs::create_dir_all(&backup_root).map_err(|error| error.to_string())?;
    open_folder_path(&backup_root)
}

fn is_safe_backup_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('\\')
        && !name.contains('/')
        && !name.contains("..")
}

#[tauri::command]
async fn locate_steam_path() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(locate_steam_path_blocking)
        .await
        .map_err(|error| error.to_string())?
}

fn locate_steam_path_blocking() -> Result<String, String> {
    let mut candidates = steam_path_candidates();

    if let Ok(current_dir) = std::env::current_dir() {
        candidates.push(current_dir);
    }

    candidates
        .into_iter()
        .filter_map(|path| normalize_userdata_path(&path))
        .next()
        .map(|path| path.to_string_lossy().to_string())
        .ok_or_else(|| "Steam userdata folder was not found. Enter it manually.".to_string())
}

#[tauri::command]
async fn scan_deadlock_accounts(steam_path: String) -> Result<Vec<SteamAccount>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_deadlock_accounts_blocking(steam_path))
        .await
        .map_err(|error| error.to_string())?
}

fn scan_deadlock_accounts_blocking(steam_path: String) -> Result<Vec<SteamAccount>, String> {
    let userdata = normalize_userdata_path(Path::new(&steam_path))
        .ok_or_else(|| format!("userdata folder was not found: {}", steam_path))?;
    let persona_names = read_persona_names(&userdata);

    let mut accounts = Vec::new();
    for entry in fs::read_dir(&userdata).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        if !file_type.is_dir() {
            continue;
        }

        let steam_id = entry.file_name().to_string_lossy().to_string();
        let deadlock_path = entry.path().join(APP_ID);
        if deadlock_path.is_dir() {
            let (file_count, folder_size, modified_at) = folder_stats(&deadlock_path)?;
            let persona_name = persona_name_for_userdata_id(&persona_names, &steam_id);
            accounts.push(SteamAccount {
                steam_id,
                persona_name,
                path: deadlock_path.to_string_lossy().to_string(),
                has_deadlock_config: true,
                file_count,
                folder_size,
                modified_at,
            });
        }
    }

    accounts.sort_by(|a, b| a.steam_id.cmp(&b.steam_id));
    Ok(accounts)
}

fn persona_name_for_userdata_id(persona_names: &HashMap<String, String>, userdata_id: &str) -> Option<String> {
    if let Some(name) = persona_names.get(userdata_id) {
        return Some(name.clone());
    }

    let account_id = userdata_id.parse::<u64>().ok()?;
    let steam_id_64 = 76_561_197_960_265_728u64 + account_id;
    persona_names.get(&steam_id_64.to_string()).cloned()
}

fn read_persona_names(userdata: &Path) -> HashMap<String, String> {
    let Some(steam_root) = userdata.parent() else {
        return HashMap::new();
    };
    let login_users = steam_root.join("config").join("loginusers.vdf");
    let Ok(content) = fs::read_to_string(login_users) else {
        return HashMap::new();
    };

    let mut names = HashMap::new();
    let mut current_steam_id: Option<String> = None;

    for line in content.lines() {
        let values = quoted_values(line);
        if values.len() == 1 && values[0].chars().all(|character| character.is_ascii_digit()) {
            current_steam_id = Some(values[0].clone());
            continue;
        }

        if values.len() >= 2 && values[0] == "PersonaName" {
            if let Some(steam_id) = &current_steam_id {
                names.insert(steam_id.clone(), values[1].clone());
            }
        }
    }

    names
}

fn quoted_values(line: &str) -> Vec<String> {
    let mut values = Vec::new();
    let mut chars = line.chars().peekable();

    while let Some(character) = chars.next() {
        if character != '"' {
            continue;
        }

        let mut value = String::new();
        for next in chars.by_ref() {
            if next == '"' {
                break;
            }
            value.push(next);
        }
        values.push(value);
    }

    values
}

fn settings_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(SETTINGS_FILE))
}

fn app_data_dir() -> Result<PathBuf, String> {
    let base_dir = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .ok_or_else(|| "APPDATA folder was not found.".to_string())?;

    let app_dir = base_dir.join("DeadlockConfigSync");
    fs::create_dir_all(&app_dir).map_err(|error| error.to_string())?;
    Ok(app_dir)
}

fn read_json_string_field(content: &str, field: &str) -> Option<String> {
    let key = format!("\"{field}\"");
    let key_index = content.find(&key)?;
    let after_key = &content[key_index + key.len()..];
    let colon_index = after_key.find(':')?;
    let after_colon = after_key[colon_index + 1..].trim_start();
    let value = after_colon.strip_prefix('"')?;
    let end_index = value.find('"')?;
    Some(value[..end_index].to_string())
}

fn read_cached_accounts(content: &str) -> Vec<SteamAccount> {
    let Some(array_content) = read_json_array_field(content, "cachedAccounts") else {
        return Vec::new();
    };

    split_json_objects(&array_content)
        .into_iter()
        .filter_map(|object| {
            let steam_id = read_json_string_field(&object, "steamId")?;
            Some(SteamAccount {
                persona_name: read_json_string_field(&object, "personaName"),
                path: read_json_string_field(&object, "path")?,
                has_deadlock_config: read_json_bool_field(&object, "hasDeadlockConfig").unwrap_or(true),
                file_count: read_json_u64_field(&object, "fileCount").unwrap_or(0),
                folder_size: read_json_u64_field(&object, "folderSize").unwrap_or(0),
                modified_at: read_json_string_field(&object, "modifiedAt"),
                steam_id,
            })
        })
        .collect()
}

fn read_json_array_field(content: &str, field: &str) -> Option<String> {
    let key = format!("\"{field}\"");
    let key_index = content.find(&key)?;
    let after_key = &content[key_index + key.len()..];
    let colon_index = after_key.find(':')?;
    let after_colon = after_key[colon_index + 1..].trim_start();
    let mut depth = 0usize;
    let mut start = None;

    for (index, character) in after_colon.char_indices() {
        if character == '[' {
            if start.is_none() {
                start = Some(index + 1);
            }
            depth += 1;
        } else if character == ']' {
            depth = depth.saturating_sub(1);
            if depth == 0 {
                let start_index = start?;
                return Some(after_colon[start_index..index].to_string());
            }
        }
    }

    None
}

fn split_json_objects(content: &str) -> Vec<String> {
    let mut objects = Vec::new();
    let mut depth = 0usize;
    let mut start = None;
    let mut in_string = false;
    let mut escaped = false;

    for (index, character) in content.char_indices() {
        if in_string {
            if escaped {
                escaped = false;
            } else if character == '\\' {
                escaped = true;
            } else if character == '"' {
                in_string = false;
            }
            continue;
        }

        if character == '"' {
            in_string = true;
        } else if character == '{' {
            if depth == 0 {
                start = Some(index);
            }
            depth += 1;
        } else if character == '}' {
            depth = depth.saturating_sub(1);
            if depth == 0 {
                if let Some(start_index) = start {
                    objects.push(content[start_index..=index].to_string());
                }
                start = None;
            }
        }
    }

    objects
}

fn read_json_u64_field(content: &str, field: &str) -> Option<u64> {
    read_json_raw_field(content, field)?.parse().ok()
}

fn read_json_bool_field(content: &str, field: &str) -> Option<bool> {
    match read_json_raw_field(content, field)?.as_str() {
        "true" => Some(true),
        "false" => Some(false),
        _ => None,
    }
}

fn read_json_raw_field(content: &str, field: &str) -> Option<String> {
    let key = format!("\"{field}\"");
    let key_index = content.find(&key)?;
    let after_key = &content[key_index + key.len()..];
    let colon_index = after_key.find(':')?;
    let value = after_key[colon_index + 1..].trim_start();
    let end = value
        .find(|character: char| character == ',' || character == '}' || character.is_whitespace())
        .unwrap_or(value.len());
    Some(value[..end].trim().to_string())
}

fn write_settings(settings: &AppSettings) -> Result<(), String> {
    let settings_path = settings_path()?;
    let mut content = String::new();
    content.push_str("{\n");
    match &settings.pinned_source_id {
        Some(id) => content.push_str(&format!("  \"pinnedSourceId\": \"{}\",\n", json_escape(id))),
        None => content.push_str("  \"pinnedSourceId\": null,\n"),
    }
    match settings.backup_retention_limit {
        Some(limit) => content.push_str(&format!("  \"backupRetentionLimit\": {limit},\n")),
        None => content.push_str("  \"backupRetentionLimit\": null,\n"),
    }
    content.push_str("  \"cachedAccounts\": [\n");
    for (index, account) in settings.cached_accounts.iter().enumerate() {
        if index > 0 {
            content.push_str(",\n");
        }
        content.push_str(&format!(
            "    {{ \"steamId\": \"{}\", \"personaName\": {}, \"path\": \"{}\", \"hasDeadlockConfig\": {}, \"fileCount\": {}, \"folderSize\": {}, \"modifiedAt\": {} }}",
            json_escape(&account.steam_id),
            json_option_string(&account.persona_name),
            json_escape(&account.path),
            account.has_deadlock_config,
            account.file_count,
            account.folder_size,
            json_option_string(&account.modified_at),
        ));
    }
    content.push_str("\n  ]\n}\n");

    fs::write(settings_path, content).map_err(|error| error.to_string())
}

fn json_option_string(value: &Option<String>) -> String {
    value
        .as_ref()
        .map(|text| format!("\"{}\"", json_escape(text)))
        .unwrap_or_else(|| "null".to_string())
}

fn json_escape(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"")
}

#[tauri::command]
async fn sync_deadlock_config(
    steam_path: String,
    source_steam_id: String,
    target_steam_ids: Vec<String>,
) -> Result<Vec<SyncResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        sync_deadlock_config_blocking(steam_path, source_steam_id, target_steam_ids)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn sync_deadlock_config_blocking(
    steam_path: String,
    source_steam_id: String,
    target_steam_ids: Vec<String>,
) -> Result<Vec<SyncResult>, String> {
    if target_steam_ids.is_empty() {
        return Err("Choose at least one target account.".to_string());
    }
    validate_steam_id(&source_steam_id)?;
    for target_id in &target_steam_ids {
        validate_steam_id(target_id)?;
    }

    let userdata = normalize_userdata_path(Path::new(&steam_path))
        .ok_or_else(|| format!("userdata folder was not found: {}", steam_path))?;
    let source_path = userdata.join(&source_steam_id).join(APP_ID);
    if !source_path.is_dir() {
        return Err(format!("Source config folder does not exist: {}", source_path.display()));
    }

    let mut results = Vec::new();
    for target_id in target_steam_ids {
        if target_id == source_steam_id {
            continue;
        }

        let target_path = userdata.join(&target_id).join(APP_ID);
        let backup_path = if target_path.exists() {
            Some(backup_folder(&target_path, &target_id)?)
        } else {
            None
        };

        fs::create_dir_all(&target_path).map_err(|error| error.to_string())?;
        clear_dir_contents(&target_path)?;
        copy_dir_contents(&source_path, &target_path)?;
        touch_dir_files(&target_path)?;

        results.push(SyncResult {
            target_steam_id: target_id,
            backup_path: backup_path.map(|path| path.to_string_lossy().to_string()),
            copied_path: target_path.to_string_lossy().to_string(),
        });
    }

    if let Some(limit) = load_settings()?.backup_retention_limit {
        prune_old_backups(limit)?;
    }

    Ok(results)
}

fn normalize_userdata_path(path: &Path) -> Option<PathBuf> {
    if path.is_dir()
        && path
            .file_name()
            .is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case("userdata"))
    {
        return Some(path.to_path_buf());
    }

    let userdata = path.join("userdata");
    if userdata.is_dir() {
        return Some(userdata);
    }

    None
}

fn steam_path_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();

    for env_name in ["PROGRAMFILES(X86)", "PROGRAMFILES"] {
        if let Ok(value) = std::env::var(env_name) {
            candidates.push(Path::new(&value).join("Steam"));
        }
    }

    candidates.push(PathBuf::from("C:\\Program Files (x86)\\Steam"));
    candidates.push(PathBuf::from("C:\\Program Files\\Steam"));

    for drive in 'C'..='Z' {
        let root = format!("{drive}:\\");
        if Path::new(&root).exists() {
            candidates.push(PathBuf::from(format!("{drive}:\\Steam")));
            candidates.push(PathBuf::from(format!("{drive}:\\Games\\Steam")));
            candidates.push(PathBuf::from(format!("{drive}:\\Program Files (x86)\\Steam")));
            candidates.push(PathBuf::from(format!("{drive}:\\Program Files\\Steam")));
        }
    }

    candidates
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let folder = Path::new(&path);
    if !folder.is_dir() {
        return Err(format!("Folder does not exist: {}", folder.display()));
    }

    open_folder_path(folder)
}

fn open_folder_path(folder: &Path) -> Result<(), String> {
    if !folder.is_dir() {
        return Err(format!("Folder does not exist: {}", folder.display()));
    }

    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(folder)
            .spawn()
            .map_err(|error| error.to_string())?;
        return Ok(());
    }

    #[cfg(not(windows))]
    {
        Err("Open folder is only implemented for Windows.".to_string())
    }
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Only http and https URLs can be opened.".to_string());
    }

    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(url)
            .spawn()
            .map_err(|error| error.to_string())?;
        return Ok(());
    }

    #[cfg(not(windows))]
    {
        Err("Open URL is only implemented for Windows.".to_string())
    }
}

fn validate_steam_id(steam_id: &str) -> Result<(), String> {
    if steam_id.is_empty() || !steam_id.chars().all(|character| character.is_ascii_digit()) {
        return Err(format!("Invalid Steam account id: {steam_id}"));
    }

    Ok(())
}

fn backup_folder(target_path: &Path, target_id: &str) -> Result<PathBuf, String> {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_secs();

    let backup_root = backup_root_path()?;
    fs::create_dir_all(&backup_root).map_err(|error| error.to_string())?;

    let backup_path = backup_root.join(format!("{target_id}-{APP_ID}-{timestamp}"));
    copy_dir_contents(target_path, &backup_path)?;
    Ok(backup_path)
}

fn backup_root_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(BACKUP_ROOT))
}

fn sort_backups_newest_first(backups: &mut [BackupEntry]) {
    backups.sort_by(|a, b| {
        b.created_at
            .cmp(&a.created_at)
            .then_with(|| b.name.cmp(&a.name))
    });
}

fn prune_old_backups(limit: u64) -> Result<(), String> {
    if limit == 0 {
        return Ok(());
    }

    let mut backups = list_backups()?;
    if backups.len() <= limit as usize {
        return Ok(());
    }

    sort_backups_newest_first(&mut backups);
    for backup in backups.into_iter().skip(limit as usize) {
        let backup_path = PathBuf::from(backup.path);
        if backup_path.is_dir() {
            fs::remove_dir_all(backup_path).map_err(|error| error.to_string())?;
        }
    }

    Ok(())
}

fn folder_stats(path: &Path) -> Result<(u64, u64, Option<String>), String> {
    let mut file_count = 0;
    let mut folder_size = 0;
    let mut latest_modified = None;

    collect_stats(path, &mut file_count, &mut folder_size, &mut latest_modified)?;

    let modified_at = latest_modified.and_then(system_time_to_secs);

    Ok((file_count, folder_size, modified_at))
}

fn system_time_to_secs(time: SystemTime) -> Option<String> {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .map(|duration| duration.as_secs().to_string())
}

fn collect_stats(
    path: &Path,
    file_count: &mut u64,
    folder_size: &mut u64,
    latest_modified: &mut Option<SystemTime>,
) -> Result<(), String> {
    for entry in fs::read_dir(path).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let metadata = entry.metadata().map_err(|error| error.to_string())?;

        if metadata.is_dir() {
            collect_stats(&entry.path(), file_count, folder_size, latest_modified)?;
            continue;
        }

        *file_count += 1;
        *folder_size += metadata.len();

        if let Ok(modified) = metadata.modified() {
            if latest_modified.map_or(true, |current| modified > current) {
                *latest_modified = Some(modified);
            }
        }
    }

    Ok(())
}

fn clear_dir_contents(path: &Path) -> Result<(), String> {
    if !path.is_dir() {
        return Ok(());
    }

    for entry in fs::read_dir(path).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let entry_path = entry.path();
        let file_type = entry.file_type().map_err(|error| error.to_string())?;

        if file_type.is_dir() {
            fs::remove_dir_all(&entry_path).map_err(|error| error.to_string())?;
        } else {
            fs::remove_file(&entry_path).map_err(|error| error.to_string())?;
        }
    }

    Ok(())
}

fn copy_dir_contents(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|error| error.to_string())?;

    for entry in fs::read_dir(source).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        let next_destination = destination.join(entry.file_name());

        if file_type.is_dir() {
            copy_dir_contents(&entry.path(), &next_destination)?;
        } else {
            fs::copy(entry.path(), next_destination).map_err(|error| error.to_string())?;
        }
    }

    Ok(())
}

fn touch_dir_files(path: &Path) -> Result<(), String> {
    for entry in fs::read_dir(path).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        let entry_path = entry.path();

        if file_type.is_dir() {
            touch_dir_files(&entry_path)?;
        } else {
            let content = fs::read(&entry_path).map_err(|error| error.to_string())?;
            fs::write(&entry_path, content).map_err(|error| error.to_string())?;
        }
    }

    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_pinned_source_id,
            save_cached_accounts,
            save_backup_retention_limit,
            list_backups,
            clear_backups,
            delete_backups,
            open_backups_folder,
            locate_steam_path,
            scan_deadlock_accounts,
            sync_deadlock_config,
            open_folder,
            open_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
