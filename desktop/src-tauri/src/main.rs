// 发布版不弹出终端窗口（Windows），macOS 上无影响。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    wicket_desktop_lib::run()
}
