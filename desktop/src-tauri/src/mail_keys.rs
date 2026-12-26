//! 焦点在邮件正文里时的键盘。
//!
//! 正文是不给脚本、不同源的 sandbox iframe：点进去之后按键全归它，界面收不到，也没法替它翻页。
//! 隔离不能放松，所以在原生层补：应用自己的快捷键截下来转给界面，
//! 空格、方向键、⌘C 这些照旧留给正文；从界面按空格时，让 WKWebView 执行系统自带的翻页动作。
use std::sync::atomic::{AtomicBool, Ordering};

static IN_MAIL: AtomicBool = AtomicBool::new(false);

/// 界面告诉我们焦点在不在正文里
#[tauri::command]
pub fn mail_focus(inside: bool) {
    IN_MAIL.store(inside, Ordering::Relaxed);
}

/// 焦点所在的那一层（界面已先把焦点交给正文）翻一页
#[tauri::command]
pub fn mail_page(window: tauri::WebviewWindow, up: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    window
        .with_webview(move |webview| unsafe {
            use objc2::{msg_send, runtime::AnyObject};
            let view = &*(webview.inner() as *const AnyObject);
            let sender: Option<&AnyObject> = None;
            if up {
                let _: () = msg_send![view, scrollPageUp: sender];
            } else {
                let _: () = msg_send![view, scrollPageDown: sender];
            }
        })
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "macos"))]
    let _ = (window, up);
    Ok(())
}

#[derive(Clone, Copy, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Mods {
    meta_key: bool,
    ctrl_key: bool,
    alt_key: bool,
    shift_key: bool,
}

#[derive(Clone, serde::Serialize)]
struct Key {
    key: String,
    #[serde(flatten)]
    mods: Mods,
}

/// 只截应用自己的快捷键（和 App.vue 的 onKeydown 对应），其余一律留给正文
fn is_shortcut(key: &str, m: Mods) -> bool {
    let key = key.to_lowercase();
    match (m.meta_key, m.ctrl_key, m.alt_key, m.shift_key) {
        (false, false, false, _) => matches!(key.as_str(), "j" | "k" | "r" | "a" | "f" | "u" | "c" | "t" | "d" | "/" | "?"),
        (true, false, false, false) => matches!(key.as_str(), "n" | "k" | "r"),
        (true, false, false, true) => key == "h",
        (true, true, false, false) => matches!(key.as_str(), "s" | "l"),
        _ => false,
    }
}

#[cfg(target_os = "macos")]
pub fn install(handle: tauri::AppHandle) {
    use block2::RcBlock;
    use objc2::{msg_send, runtime::AnyObject};
    use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags};
    use std::ptr::NonNull;
    use tauri::{Emitter, Manager};

    let block = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        let untouched = event.as_ptr();
        if !IN_MAIL.load(Ordering::Relaxed) {
            return untouched;
        }
        let event = unsafe { event.as_ref() };
        let flags = event.modifierFlags();
        let mods = Mods {
            meta_key: flags.contains(NSEventModifierFlags::Command),
            ctrl_key: flags.contains(NSEventModifierFlags::Control),
            alt_key: flags.contains(NSEventModifierFlags::Option),
            shift_key: flags.contains(NSEventModifierFlags::Shift),
        };
        let Some(key) = event.charactersIgnoringModifiers().map(|s| s.to_string()) else { return untouched };
        if !is_shortcut(&key, mods) {
            return untouched;
        }
        // 只管主窗口；系统的打开 / 保存面板里打字不受影响
        let Some(window) = handle.get_webview_window("main") else { return untouched };
        let Ok(ns_window) = window.ns_window() else { return untouched };
        let number: isize = unsafe { msg_send![&*(ns_window as *const AnyObject), windowNumber] };
        if event.windowNumber() != number || window.emit("wicket-mail-key", Key { key, mods }).is_err() {
            return untouched;
        }
        std::ptr::null_mut()
    });
    // 监听跟着应用活到退出，不需要移除
    let monitor = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::KeyDown, &block) };
    std::mem::forget(monitor);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_app_shortcuts_are_taken_from_the_mail() {
        let none = Mods::default();
        let cmd = Mods { meta_key: true, ..none };
        let shift = Mods { shift_key: true, ..none };
        for (key, mods, taken) in [
            ("j", none, true), ("J", shift, true), ("?", shift, true), ("/", none, true),
            ("k", cmd, true), ("r", cmd, true), ("n", cmd, true),
            ("H", Mods { shift_key: true, ..cmd }, true), ("l", Mods { ctrl_key: true, ..cmd }, true),
            // 翻页、复制、全选、隐藏窗口留给正文和系统
            (" ", none, false), (" ", shift, false), ("\u{f701}", none, false), ("c", cmd, false), ("a", cmd, false),
            ("h", cmd, false), ("q", cmd, false), ("j", Mods { alt_key: true, ..none }, false), ("x", none, false),
        ] {
            assert_eq!(is_shortcut(key, mods), taken, "{key:?}");
        }
    }
}
