import { ref, watch } from "vue";

// 邮件列表（第二栏）收起 / 展开：⌃⌘L 或工具栏上的列表按钮，记在本机。和侧栏的收起互不影响。
const STORE = "wicket.list";

function load(): boolean {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}")?.collapsed === true;
  } catch {
    return false;
  }
}

export const listCollapsed = ref(load());

watch(listCollapsed, (collapsed) => {
  try { localStorage.setItem(STORE, JSON.stringify({ collapsed })); } catch { /* 存不了就只管这次 */ }
});

export function toggleList() {
  listCollapsed.value = !listCollapsed.value;
}
