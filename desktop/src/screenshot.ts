// 一键截图：工具栏的相机按钮。把当前界面存到本机 ~/Pictures/Wicket，不上传。
// 打码（见 redact.ts）开着时按钮亮起，表示「这张图可以放心分享」；没打码也能拍，只是提示里说明图里是真实地址。
import { ref } from "vue";
import { saveScreenshot } from "./api";
import { flashToast } from "./feedback";
import { L } from "./i18n";
import { redacted } from "./redact";

export const shooting = ref(false);

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export async function takeScreenshot() {
  if (shooting.value) return;
  shooting.value = true;
  try {
    // 先把悬停提示和焦点环收掉，免得拍进图里
    (document.activeElement as HTMLElement | null)?.blur();
    document.documentElement.classList.add("shooting");
    await nextFrame();
    await nextFrame();
    const path = await saveScreenshot().finally(() => document.documentElement.classList.remove("shooting"));
    if (!path) {
      flashToast(L("没截到图，再试一次", "Couldn't capture the window, try again"));
      return;
    }
    const name = path.split("/").pop() ?? path;
    flashToast(
      redacted.value
        ? L(`已保存到 图片/Wicket：${name}`, `Saved to Pictures/Wicket: ${name}`)
        : L(`已保存到 图片/Wicket：${name}（没打码，图里是真实地址）`, `Saved to Pictures/Wicket: ${name} (not redacted, real addresses are visible)`),
    );
  } catch (e) {
    flashToast(L("截图失败：", "Screenshot failed: ") + (e instanceof Error ? e.message : String(e)));
  } finally {
    shooting.value = false;
  }
}
