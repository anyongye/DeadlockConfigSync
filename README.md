# Deadlock Config Sync

A Tauri desktop app for syncing Deadlock config folders between Steam accounts on the same PC.

The sync scope is fixed to:

```text
Steam\userdata\[steamid]\1422450
```

## Stack

- Tauri 2
- React
- TypeScript
- Rust
- lucide-react

The React frontend handles the desktop UI. The Rust backend scans Steam account folders, copies config folders, and creates backups before overwriting targets.

## Features

- Detect the Steam install folder
- Scan Steam accounts that contain a `1422450` folder
- Choose one account as the source
- Choose one or more target accounts
- Back up each target account folder before sync
- Show sync status in the app log

## Requirements

Install these before running the app:

- Node.js LTS
- Rust
- Microsoft Visual Studio Build Tools with C++ desktop tools
- WebView2 Runtime, usually already included on Windows 11

## Development

```powershell
npm install
npm run tauri dev
```

## Build

```powershell
npm run tauri build
```

## Backups

Before syncing, the app backs up the original target folder under the same app data directory as `app-settings.json`:

```text
%APPDATA%\DeadlockConfigSync\deadlock-config-backups
```

## Notes

- Close Deadlock and Steam before syncing(tbh u dont really need to).
- The first version copies the entire `1422450` folder.
- The app does not read or sync Steam login credentials.
