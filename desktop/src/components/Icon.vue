<script setup lang="ts">
// 内联 SVG 图标，统一 16 网格、1.5 线宽、继承文字颜色。装饰性，朗读交给外层按钮的 aria-label。
export type IconName =
  | "clip" | "compose" | "search" | "refresh" | "reply" | "replyAll" | "forward" | "markRead" | "markUnread" | "copy" | "up" | "down"
  | "inbox" | "key" | "shield" | "plus" | "more" | "close" | "command" | "check" | "at" | "chevron" | "palette"
  | "authenticator" | "eye" | "eyeOff" | "scan" | "image" | "import" | "digest" | "trash" | "send" | "route" | "lang" | "star" | "bell" | "flask" | "sidebar" | "listPane" | "camera" | "sound" | "soundOff" | "play" | "settings";

defineProps<{ name: IconName; size?: number }>();

const PATHS: Record<IconName, string> = {
  clip: "M5 8.6l4.9-5a2.6 2.6 0 013.7 3.7l-6.4 6.4a3.6 3.6 0 01-5.1-5.1l6.6-6.5M5 8.6a1.4 1.4 0 002 2l4.2-4.3",
  compose: "M11.6 2.4l2 2L7 11l-2.8.8L5 9zM10 4l2 2M2.5 14h11",
  search: "M7 11.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM10.4 10.4L14 14",
  refresh: "M13.5 8a5.5 5.5 0 11-1.6-3.9M13.5 2.5v3h-3",
  reply: "M6.5 3.5L2.5 7.5l4 4M2.8 7.5h6.7c2.5 0 4 1.6 4 4.5",
  replyAll: "M5.2 3.5l-4 4 4 4M8.8 3.5l-4 4 4 4M5.1 7.5h5.2c2.3 0 3.7 1.6 3.7 4.5",
  forward: "M9.5 3.5l4 4-4 4M13.2 7.5H6.5c-2.5 0-4 1.6-4 4.5",
  markRead: "M2 6.2L8 2.5l6 3.7V13a1 1 0 01-1 1H3a1 1 0 01-1-1zM2.3 6.5L8 10l5.7-3.5",
  markUnread: "M2 4.5h7M2 4.5v8a1 1 0 001 1h10a1 1 0 001-1V8M2.3 4.8L8 9l2.2-1.6M13 6.5a2 2 0 100-4 2 2 0 000 4z",
  copy: "M5.5 5.5V3.2a.7.7 0 01.7-.7h6.6a.7.7 0 01.7.7v6.6a.7.7 0 01-.7.7H10.5M3.2 5.5h6.6a.7.7 0 01.7.7v6.6a.7.7 0 01-.7.7H3.2a.7.7 0 01-.7-.7V6.2a.7.7 0 01.7-.7z",
  up: "M3.5 10l4.5-4.5 4.5 4.5",
  down: "M3.5 6l4.5 4.5L12.5 6",
  inbox: "M2 9.5V13a1 1 0 001 1h10a1 1 0 001-1V9.5M2 9.5l1.6-6a1 1 0 011-.8h6.8a1 1 0 011 .8l1.6 6M2 9.5h3.5l1 1.5h3l1-1.5H14",
  key: "M3.5 7h9a1 1 0 011 1v4.5a1 1 0 01-1 1h-9a1 1 0 01-1-1V8a1 1 0 011-1zM5.2 7V5a2.8 2.8 0 015.6 0v2M8 9.6v1.4",
  shield: "M8 1.8l5 1.9v4c0 3.1-2.1 5.4-5 6.5-2.9-1.1-5-3.4-5-6.5v-4zM5.8 8.1l1.6 1.6 2.9-3",
  plus: "M8 3v10M3 8h10",
  // 盾牌里一只钟：身份验证器（动态码按时间变）
  authenticator: "M8 1.8l5 1.9v4c0 3.1-2.1 5.4-5 6.5-2.9-1.1-5-3.4-5-6.5v-4zM10.7 7.7a2.7 2.7 0 11-5.4 0 2.7 2.7 0 015.4 0zM8 6.3v1.5l1 .8",
  camera: "M2.5 5.5h2l1-1.8h5l1 1.8h2a1 1 0 011 1v6a1 1 0 01-1 1h-11a1 1 0 01-1-1v-6a1 1 0 011-1zM10.2 9a2.2 2.2 0 11-4.4 0 2.2 2.2 0 014.4 0z",
  sidebar: "M2.5 3.5h11a1 1 0 011 1v7a1 1 0 01-1 1h-11a1 1 0 01-1-1v-7a1 1 0 011-1zM6 3.5v9M3.3 6h1.2M3.3 8h1.2",
  // 三栏窗口，中间那栏画着几行字：邮件列表
  listPane: "M2.5 3.5h11a1 1 0 011 1v7a1 1 0 01-1 1h-11a1 1 0 01-1-1v-7a1 1 0 011-1zM4.7 3.5v9M10 3.5v9M6.5 6h1.7M6.5 8h1.7M6.5 10h1.7",
  flask: "M6 1.8h4M6.6 1.8v4.1L2.9 12.2a1.2 1.2 0 001 1.9h8.2a1.2 1.2 0 001-1.9L9.4 5.9V1.8M4.5 9.6h7",
  eye: "M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8zM9.8 8a1.8 1.8 0 11-3.6 0 1.8 1.8 0 013.6 0z",
  eyeOff: "M2.5 2.5l11 11M6.6 4C7 3.9 7.5 3.8 8 3.8c4 0 6.2 4.2 6.2 4.2a11 11 0 01-1.6 2.1M10.6 11.7c-.8.3-1.6.5-2.6.5-4 0-6.2-4.2-6.2-4.2a11 11 0 012.4-2.9M6.8 6.8a1.8 1.8 0 002.4 2.4",
  scan: "M2.5 5.5v-2a1 1 0 011-1h2M10.5 2.5h2a1 1 0 011 1v2M13.5 10.5v2a1 1 0 01-1 1h-2M5.5 13.5h-2a1 1 0 01-1-1v-2M5 8h6",
  import: "M8 2.5v7M5 6.5l3 3 3-3M2.5 10.5V13a1 1 0 001 1h9a1 1 0 001-1v-2.5",
  image: "M3.5 2.5h9a1 1 0 011 1v9a1 1 0 01-1 1h-9a1 1 0 01-1-1v-9a1 1 0 011-1zM2.5 11l3.2-3.2 2.8 2.8 1.6-1.6 3.4 3.4M10.2 6.2a1 1 0 100-2 1 1 0 000 2z",
  palette: "M8 2a6 6 0 100 12c.9 0 1.3-.6 1.3-1.2 0-.8-.6-1-.6-1.7 0-.6.5-1.1 1.1-1.1H11a3 3 0 003-3C14 4.3 11.3 2 8 2zM5.2 8.6a.8.8 0 100-1.6.8.8 0 000 1.6zM6.8 5.4a.8.8 0 100-1.6.8.8 0 000 1.6zM10 5.4a.8.8 0 100-1.6.8.8 0 000 1.6z",
  // 一张带折角的纸，上面三行字：邮件日报
  digest: "M4 1.8h5.5l3 3V13a1 1 0 01-1 1H4a1 1 0 01-1-1V2.8a1 1 0 011-1zM9.5 1.8v3h3M5.5 8h5M5.5 10.5h5M5.5 5.5h2",
  trash: "M2.5 4.5h11M6.5 4.5V3a.8.8 0 01.8-.8h1.4a.8.8 0 01.8.8v1.5M4 4.5l.6 8.6a1 1 0 001 .9h4.8a1 1 0 001-.9l.6-8.6M6.7 7v4.5M9.3 7v4.5",
  send: "M14 2L7.2 8.8M14 2L9.8 14l-2.6-5.2L2 6.2z",
  // 两条线汇成一个箭头：转发地址（几个地址的信转进同一个邮箱）
  route: "M2.5 4.5H5c1.6 0 2.2 1 2.8 2s1.2 1.5 2.7 1.5h3M2.5 11.5H5c1.6 0 2.2-1 2.8-2M11.5 6l2 2-2 2",
  more: "",
  close: "M4 4l8 8M12 4l-8 8",
  command: "M6 6V4.5A1.5 1.5 0 104.5 6zM6 6h4M6 6v4M10 6V4.5A1.5 1.5 0 1111.5 6zM10 6v4M6 10v1.5A1.5 1.5 0 114.5 10zM6 10h4M10 10v1.5a1.5 1.5 0 101.5-1.5z",
  check: "M3.5 8.5l3 3 6-7",
  // 喇叭加两道声波：音效；soundOff 是喇叭加一个叉
  sound: "M2.5 6.2h2.2L8 3.4v9.2L4.7 9.8H2.5zM10.6 6a2.8 2.8 0 010 4M12.3 4.3a5.2 5.2 0 010 7.4",
  soundOff: "M2.5 6.2h2.2L8 3.4v9.2L4.7 9.8H2.5zM10.5 6.3l3 3.4M13.5 6.3l-3 3.4",
  play: "M5.5 3.8v8.4L12 8z",
  bell: "M4 11.5V7.2a4 4 0 018 0v4.3l1.2 1.3H2.8zM6.6 14a1.5 1.5 0 002.8 0",
  at: "M10.5 8a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM10.5 8v1a1.8 1.8 0 003.5.5V8a6 6 0 10-2.4 4.8",
  chevron: "M4.5 6.5L8 10l3.5-3.5",
  star: "M8 2.2l1.75 3.6 3.95.55-2.87 2.78.69 3.94L8 11.2l-3.52 1.87.69-3.94L2.3 6.35l3.95-.55z",
  lang: "M1.8 3.4h6.4M5 1.8v1.6M6.8 3.4c-.5 2.6-2 4.5-4.5 5.6M3.4 5.2c.8 1.6 2.1 2.8 3.8 3.5M8.6 14.2l2.6-6.4 2.6 6.4M9.5 12.1h3.4",
  // 三条滑杆：设置
  settings: "M2.5 4.2h11M2.5 8h11M2.5 11.8h11M5.5 2.6v3.2M10.5 6.4v3.2M6.8 10.2v3.2",
};
</script>

<template>
  <svg
    class="ic"
    :width="size ?? 16"
    :height="size ?? 16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="name === 'more'">
      <circle cx="3.5" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1.1" fill="currentColor" stroke="none" />
    </template>
    <path v-else :d="PATHS[name]" />
  </svg>
</template>

<style scoped>
.ic { flex: none; display: block; }
</style>
