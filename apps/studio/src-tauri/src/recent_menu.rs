//! The recent tables outside the app (#701): in the Mac Dock icon's menu and in the Windows
//! taskbar jump list, the same list Home shows (`Settings::recent`). Choosing one opens it in
//! the editor, as its card on Home does. The list is drawn again whenever it changes.
//!
//! - macOS: the Dock asks the app delegate for `applicationDockMenu:`. Tao's delegate has no such
//!   method, so one is added to its class at start; each item calls `mrsOpenRecent:` back.
//! - Windows: a "Recent tables" category of shell links that start the app with
//!   `--open-table <folder>`. A second start hands that to the first (single instance).

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::Shell;

/// The flag a jump list item starts the app with, followed by the table's folder.
pub(crate) const OPEN_FLAG: &str = "--open-table";

/// A table in the list: its name and its folder.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Recent {
    pub name: String,
    pub path: PathBuf,
}

/// The recent tables that are still there, newest first, named as in their site.json or by the
/// name this computer gives them (#1048, `Settings::names`).
pub(crate) fn recent(paths: &[PathBuf], names: &std::collections::BTreeMap<PathBuf, String>) -> Vec<Recent> {
    paths
        .iter()
        .filter(|p| p.join("site.json").is_file())
        .map(|path| Recent {
            name: names.get(path).filter(|n| !n.trim().is_empty()).cloned().unwrap_or_else(|| name_of(path)),
            path: path.clone(),
        })
        .collect()
}

/// The table's own name, or its folder's when site.json has none.
fn name_of(path: &Path) -> String {
    std::fs::read_to_string(path.join("site.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|site| site["name"].as_str().map(str::trim).filter(|n| !n.is_empty()).map(str::to_owned))
        .unwrap_or_else(|| path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())
}

/// The folder a start with `--open-table <folder>` asks for.
pub(crate) fn asked_for(args: &[String]) -> Option<PathBuf> {
    let at = args.iter().position(|a| a == OPEN_FLAG)?;
    args.get(at + 1).map(PathBuf::from)
}

/// Draws the Dock menu or the jump list again from the saved list. Cheap; call it after the
/// list changes (a table opened, removed or deleted) and once at start.
pub(crate) fn refresh(app: &AppHandle) {
    let settings = app.state::<Shell>().settings();
    let list = recent(&settings.recent, &settings.names);
    #[cfg(target_os = "macos")]
    {
        let app = app.clone();
        let _ = app.clone().run_on_main_thread(move || dock::set(&app, list));
    }
    #[cfg(windows)]
    {
        // COM work off the main thread, so a slow shell never holds up a window.
        std::thread::spawn(move || {
            if let Err(e) = jump_list::set(&list) {
                tracing::warn!("the jump list could not be updated: {e}");
            }
        });
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    let _ = list;
}

/// Opens a table from the Dock menu or the jump list in the editor.
pub(crate) fn open(app: &AppHandle, path: PathBuf) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = crate::commands::open_in_editor(&app, &path, false).await {
            tracing::error!("could not open {}: {e}", path.display());
            *app.state::<Shell>().error.lock() = Some(e);
            crate::report(crate::open_home_window(&app));
        }
    });
}

#[cfg(target_os = "macos")]
mod dock {
    use std::cell::RefCell;
    use std::sync::OnceLock;

    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::{sel, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSApplication, NSMenu, NSMenuItem};
    use objc2_foundation::NSString;
    use tauri::AppHandle;

    use super::Recent;

    thread_local! {
        /// The menu the Dock shows, and the folders its items stand for, by tag.
        static MENU: RefCell<(Option<Retained<NSMenu>>, Vec<std::path::PathBuf>)> = const { RefCell::new((None, Vec::new())) };
    }
    static APP: OnceLock<AppHandle> = OnceLock::new();

    /// `- (NSMenu *)applicationDockMenu:(NSApplication *)sender`
    extern "C-unwind" fn dock_menu(_this: *mut AnyObject, _cmd: Sel, _sender: *mut AnyObject) -> *mut NSMenu {
        MENU.with(|m| m.borrow().0.as_ref().map_or(std::ptr::null_mut(), |menu| Retained::as_ptr(menu).cast_mut()))
    }

    /// `- (void)mrsOpenRecent:(NSMenuItem *)sender`
    extern "C-unwind" fn open_recent(_this: *mut AnyObject, _cmd: Sel, sender: *mut AnyObject) {
        // SAFETY: only the Dock menu's items call this, and they are NSMenuItems.
        let Some(item) = (unsafe { sender.cast::<NSMenuItem>().as_ref() }) else { return };
        let index = usize::try_from(item.tag()).unwrap_or(usize::MAX);
        let path = MENU.with(|m| m.borrow().1.get(index).cloned());
        if let (Some(path), Some(app)) = (path, APP.get()) {
            super::open(app, path);
        }
    }

    /// Gives tao's app delegate the two methods, once, and returns it.
    fn teach_delegate(mtm: MainThreadMarker) -> Option<Retained<AnyObject>> {
        let ns_app = NSApplication::sharedApplication(mtm);
        let delegate = ns_app.delegate()?;
        // SAFETY: every protocol object is an object.
        let object: Retained<AnyObject> = unsafe { Retained::cast_unchecked(delegate.clone()) };
        let class: &AnyClass = object.class();
        if !class.responds_to(sel!(applicationDockMenu:)) {
            // SAFETY: the functions have the signatures their type encodings say, and the class
            // is tao's own, registered once and alive for the whole run.
            unsafe {
                type Menu = extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> *mut NSMenu;
                type Action = extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject);
                let cls = (class as *const AnyClass).cast_mut();
                objc2::ffi::class_addMethod(cls, sel!(applicationDockMenu:), std::mem::transmute::<Menu, Imp>(dock_menu), c"@@:@".as_ptr());
                objc2::ffi::class_addMethod(cls, sel!(mrsOpenRecent:), std::mem::transmute::<Action, Imp>(open_recent), c"v@:@".as_ptr());
            }
            // AppKit may have noted what the delegate answers when it was set: set it again.
            ns_app.setDelegate(Some(&delegate));
        }
        Some(object)
    }

    /// Builds the Dock menu: one item per recent table.
    pub(super) fn set(app: &AppHandle, list: Vec<Recent>) {
        let _ = APP.set(app.clone());
        let Some(mtm) = MainThreadMarker::new() else { return };
        let Some(delegate) = teach_delegate(mtm) else { return };
        let menu = NSMenu::new(mtm);
        for (index, table) in list.iter().enumerate() {
            let item = unsafe {
                NSMenuItem::initWithTitle_action_keyEquivalent(
                    NSMenuItem::alloc(mtm),
                    &NSString::from_str(&table.name),
                    Some(sel!(mrsOpenRecent:)),
                    &NSString::from_str(""),
                )
            };
            item.setTag(isize::try_from(index).unwrap_or(0));
            unsafe { item.setTarget(Some(&delegate)) };
            item.setToolTip(Some(&NSString::from_str(&table.path.to_string_lossy())));
            menu.addItem(&item);
        }
        let paths: Vec<_> = list.into_iter().map(|t| t.path).collect();
        let menu = (!paths.is_empty()).then_some(menu);
        MENU.with(|m| *m.borrow_mut() = (menu, paths));
    }
}

#[cfg(windows)]
mod jump_list {
    use windows::core::{Interface, HSTRING, PCWSTR};
    use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
    use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::System::Variant::VT_LPWSTR;
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{
        DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, SHStrDupW, ShellLink,
    };

    use super::{Recent, OPEN_FLAG};

    /// A shell link that starts this program with `--open-table <folder>`, titled with the table's name.
    unsafe fn link(exe: &HSTRING, icon: &HSTRING, table: &Recent) -> windows::core::Result<IShellLinkW> {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(exe)?;
        link.SetArguments(&HSTRING::from(format!("{OPEN_FLAG} \"{}\"", table.path.display())))?;
        link.SetDescription(&HSTRING::from(table.path.display().to_string()))?;
        link.SetIconLocation(icon, 0)?;
        // The jump list shows the link's title, which is a property, not its description.
        // The PROPVARIANT owns its string: its Drop calls PropVariantClear, which frees it with
        // CoTaskMemFree. So the string must come from the COM allocator (SHStrDupW), never from
        // a Rust buffer, or it is freed twice and the heap is corrupted (#806).
        let title = SHStrDupW(&HSTRING::from(table.name.as_str()))?;
        let value = PROPVARIANT {
            Anonymous: PROPVARIANT_0 {
                Anonymous: std::mem::ManuallyDrop::new(PROPVARIANT_0_0 {
                    vt: VT_LPWSTR,
                    wReserved1: 0,
                    wReserved2: 0,
                    wReserved3: 0,
                    Anonymous: PROPVARIANT_0_0_0 { pwszVal: title },
                }),
            },
        };
        let store: IPropertyStore = link.cast()?;
        // The store copies the value; `value` frees its own string when it goes.
        store.SetValue(&PKEY_Title, &value)?;
        store.Commit()?;
        Ok(link)
    }

    /// Replaces the jump list's "Recent tables" with `list`.
    pub(super) fn set(list: &[Recent]) -> windows::core::Result<()> {
        unsafe {
            let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let result = (|| {
                let exe = HSTRING::from(std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default());
                // The page icon .mrstable files have (#700), beside the program; else the program's own.
                let page = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("mrstable.ico"))).filter(|p| p.is_file());
                let icon = page.map(|p| HSTRING::from(p.display().to_string())).unwrap_or_else(|| exe.clone());
                let destinations: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
                let mut slots = 0u32;
                let removed: IObjectArray = destinations.BeginList(&mut slots)?;
                let gone = removed.GetCount().unwrap_or(0);
                let collection: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
                let mut added = 0;
                for table in list.iter().take(slots.max(1) as usize) {
                    // An item the person removed from the list stays off it until it changes (Windows' rule).
                    if gone > 0 && removed_link(&removed, gone, table) {
                        continue;
                    }
                    collection.AddObject(&link(&exe, &icon, table)?)?;
                    added += 1;
                }
                if added > 0 {
                    let array: IObjectArray = collection.cast()?;
                    destinations.AppendCategory(PCWSTR(HSTRING::from("Recent tables").as_ptr()), &array)?;
                }
                destinations.CommitList()
            })();
            if init.is_ok() {
                CoUninitialize();
            }
            result
        }
    }

    /// Whether `table` is among the links the person removed from the jump list.
    unsafe fn removed_link(removed: &IObjectArray, count: u32, table: &Recent) -> bool {
        let wanted = format!("{OPEN_FLAG} \"{}\"", table.path.display());
        (0..count).any(|i| {
            let Ok(link) = removed.GetAt::<IShellLinkW>(i) else { return false };
            let mut buffer = [0u16; 1024];
            link.GetArguments(&mut buffer).is_ok()
                && String::from_utf16_lossy(&buffer[..buffer.iter().position(|&c| c == 0).unwrap_or(0)]) == wanted
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_folder_comes_after_the_flag() {
        let args = |a: &[&str]| a.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>();
        assert_eq!(asked_for(&args(&["mr-studio", OPEN_FLAG, "/tables/Lindholmen"])), Some(PathBuf::from("/tables/Lindholmen")));
        assert_eq!(asked_for(&args(&["mr-studio", OPEN_FLAG])), None);
        assert_eq!(asked_for(&args(&["mr-studio", "/tables/Lindholmen"])), None);
    }

    #[test]
    fn only_tables_that_are_still_there_are_listed_by_their_name() {
        let root = std::env::temp_dir().join(format!("mrs-recent-{}", std::process::id()));
        let named = root.join("harbour");
        let unnamed = root.join("Old town");
        std::fs::create_dir_all(&named).unwrap();
        std::fs::create_dir_all(&unnamed).unwrap();
        std::fs::write(named.join("site.json"), r#"{ "name": "The harbour" }"#).unwrap();
        std::fs::write(unnamed.join("site.json"), "{}").unwrap();
        let list = recent(&[root.join("gone"), named.clone(), unnamed.clone()], &Default::default());
        assert_eq!(list, vec![Recent { name: "The harbour".into(), path: named }, Recent { name: "Old town".into(), path: unnamed }]);
        std::fs::remove_dir_all(&root).unwrap();
    }
}
