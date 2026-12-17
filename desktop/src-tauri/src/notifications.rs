use block2::{DynBlock, RcBlock};
use objc2::DefinedClass;
use objc2::{
    define_class, msg_send,
    rc::Retained,
    runtime::{Bool, ProtocolObject},
    AnyThread,
};
use objc2_foundation::{NSError, NSObject, NSObjectProtocol, NSString};
use objc2_user_notifications::*;
use std::{cell::OnceCell, sync::mpsc, time::Duration};
use tauri::{Emitter, Manager};

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "WicketNotificationDelegate"]
    #[ivars = tauri::AppHandle]
    struct Delegate;
    unsafe impl NSObjectProtocol for Delegate {}
    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn received(
            &self,
            _: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            done: &DynBlock<dyn Fn()>,
        ) {
            let id = response.notification().request().identifier().to_string();
            if let Some(window) = self.ivars().get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
                let _ = window.emit("wicket-notice-click", id);
            }
            done.call(());
        }
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn present(
            &self,
            _: &UNUserNotificationCenter,
            _: &UNNotification,
            done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            done.call((UNNotificationPresentationOptions::Banner
                | UNNotificationPresentationOptions::List
                | UNNotificationPresentationOptions::Sound,));
        }
    }
);

fn packaged() -> bool {
    std::env::current_exe().is_ok_and(|path| {
        path.ancestors()
            .any(|p| p.extension().is_some_and(|s| s == "app"))
    })
}

pub fn install(handle: tauri::AppHandle) {
    if !packaged() {
        return;
    }
    // The center holds its delegate weakly. Keep it for the main thread's lifetime.
    thread_local! { static DELEGATE: OnceCell<Retained<Delegate>> = const { OnceCell::new() }; }
    DELEGATE.with(|slot| {
        let delegate = slot.get_or_init(|| {
            let allocated = Delegate::alloc().set_ivars(handle);
            unsafe { msg_send![super(allocated), init] }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .setDelegate(Some(ProtocolObject::from_ref(&**delegate)));
    });
}

pub fn deliver(notice: Option<(String, String, String)>) -> Result<bool, String> {
    if !packaged() {
        return Err("请在安装版 Wicket 中检查通知".into());
    }
    let center = UNUserNotificationCenter::currentNotificationCenter();
    let (tx, rx) = mpsc::channel();
    let settings = RcBlock::new(move |settings: std::ptr::NonNull<UNNotificationSettings>| {
        // The center supplies a live object for the duration of this callback.
        let _ = tx.send(unsafe { settings.as_ref() }.authorizationStatus());
    });
    center.getNotificationSettingsWithCompletionHandler(&settings);
    let status = rx
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| "无法读取通知权限")?;
    eprintln!("Wicket notification status: {}", status.0);
    if status == UNAuthorizationStatus::Denied {
        return Ok(false);
    }
    if status == UNAuthorizationStatus::NotDetermined {
        let (tx, rx) = mpsc::channel();
        let permission = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            if let Some(error) = unsafe { error.as_ref() } {
                eprintln!(
                    "Wicket notification authorization error: {} {}",
                    error.domain(),
                    error.code()
                );
            }
            let _ = tx.send((granted.as_bool(), error.is_null()));
        });
        center.requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
            &permission,
        );
        let (granted, ok) = rx
            .recv_timeout(Duration::from_secs(90))
            .map_err(|_| "未收到通知授权结果")?;
        if !ok {
            return Err("无法检查通知权限".into());
        }
        if !granted {
            return Ok(false);
        }
    }
    let Some((id, title, body)) = notice else {
        return Ok(true);
    };
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&title));
    content.setBody(&NSString::from_str(&body));
    content.setSound(Some(&UNNotificationSound::defaultSound()));
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&id),
        &content,
        None,
    );
    let (tx, rx) = mpsc::channel();
    let sent = RcBlock::new(move |error: *mut NSError| {
        let _ = tx.send(error.is_null());
    });
    center.addNotificationRequest_withCompletionHandler(&request, Some(&sent));
    match rx.recv_timeout(Duration::from_secs(10)) {
        Ok(true) => Ok(true),
        _ => Err("系统未接受通知".into()),
    }
}
