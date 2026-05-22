#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    deadlock_config_sync_lib::run();
}
