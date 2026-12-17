// macOS 原生能力的薄封装：右键菜单（Tauri menu API）、触控板轻震、系统「降低透明度」。
// 浏览器预览里没有这些：菜单退回到页面里画的 ContextMenu.vue，其余什么也不做。
import { shallowRef } from "vue";
import { inTauri } from "./api";

export interface MenuSpec {
  label?: string;
  action?: () => void;
  disabled?: boolean;
  /** 危险操作：页面菜单里显示成红色；原生菜单没有颜色，靠文案里的「…」和二次确认 */
  danger?: boolean;
  /** 仅显示用，如 "⌘C"；原生菜单里会显示在右侧 */
  accelerator?: string;
  separator?: boolean;
}

/** 浏览器预览用的页面菜单状态，由 ContextMenu.vue 渲染。 */
export const fallbackMenu = shallowRef<{ items: MenuSpec[]; x: number; y: number } | null>(null);

/** 在鼠标位置弹出右键菜单。桌面端是 macOS 原生菜单；浏览器里是页面菜单。 */
export async function popupMenu(items: MenuSpec[], e: MouseEvent | { clientX: number; clientY: number }) {
  if (!inTauri) {
    fallbackMenu.value = { items, x: e.clientX, y: e.clientY };
    return;
  }
  const { Menu, MenuItem, PredefinedMenuItem } = await import("@tauri-apps/api/menu");
  const built = await Promise.all(
    items.map((i) =>
      i.separator
        ? PredefinedMenuItem.new({ item: "Separator" })
        : MenuItem.new({
            text: i.label ?? "",
            enabled: !i.disabled,
            // 只是显示用的提示：真正的快捷键在页面里处理，这里不注册全局快捷键
            accelerator: i.accelerator?.startsWith("⌘") ? i.accelerator.replace("⌘", "CmdOrCtrl+") : undefined,
            action: () => i.action?.(),
          }),
    ),
  );
  const menu = await Menu.new({ items: built });
  await menu.popup();
}

/** 触控板轻震一下（横滑越过阈值时）。 */
export function haptic() {
  if (!inTauri) return;
  import("@tauri-apps/api/core").then(({ invoke }) => invoke("haptic")).catch(() => {});
}

/**
 * 桌面端：标记窗口用了原生毛玻璃，并同步系统「降低透明度」开关。
 * WebKit 不支持 prefers-reduced-transparency，所以问 Rust；窗口重新获得焦点时再问一次（用户可能刚改过设置）。
 */
export function initGlass() {
  if (!inTauri) return;
  const root = document.documentElement;
  root.classList.add("native-glass");
  const sync = () =>
    import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke<boolean>("reduce_transparency"))
      .then((on) => root.classList.toggle("reduce-transparency", on))
      .catch(() => {});
  sync();
  window.addEventListener("focus", sync);
}
