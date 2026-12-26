// 快捷键清单：快捷键面板、空态提示和按钮 tooltip 共用这一份，改键只改这里。
import { L } from "./i18n";

export const KEYS = {
  compose: "⌘N",
  refresh: "⌘R",
  search: "/",
  help: "?",
  reply: "R",
  replyAll: "A",
  forward: "F",
  toggleRead: "U",
  copyCode: "C",
  next: "J",
  prev: "K",
  authenticator: "T",
  digest: "D",
  redact: "⇧⌘H",
  sidebar: "⌃⌘S",
  list: "⌃⌘L",
} as const;

/** 渲染时调用，文案随语言切换。 */
export const shortcutGroups = (): { title: string; items: { keys: string[]; label: string }[] }[] => [
  {
    title: L("常用", "Common"),
    items: [
      { keys: ["⌘", "K"], label: L("命令面板：搜邮件、跳转、复制动态码、换色板", "Command palette: search mail, jump, copy codes, change palette") },
      { keys: ["⌘", "N"], label: L("写信", "New message") },
      { keys: ["⌘", "R"], label: L("刷新", "Refresh") },
      { keys: ["⌃", "⌘", "S"], label: L("收起 / 展开侧栏（也可以拖侧栏右边缘调宽度，双击恢复）", "Hide / show the sidebar (drag its right edge to resize, double-click to reset)") },
      { keys: ["⌃", "⌘", "L"], label: L("收起 / 展开邮件列表，收起后用 J / K 换信", "Hide / show the message list; use J / K to switch messages") },
      { keys: ["/"], label: L("搜索邮件 / 搜索身份验证器", "Search mail / search authenticator") },
      { keys: ["T"], label: L("打开身份验证器", "Open authenticator") },
      { keys: ["D"], label: L("打开邮件日报", "Open mail digest") },
      { keys: ["⇧", "⌘", "H"], label: L("打码 / 取消打码：截图分享前遮住邮箱和验证码", "Redact / unredact: hide addresses and codes before screenshots") },
      { keys: ["?"], label: L("打开这个面板", "Open this panel") },
    ],
  },
  {
    title: L("邮件列表", "Message list"),
    items: [
      { keys: ["↑", "↓"], label: L("移动选择", "Move selection") },
      { keys: ["Enter"], label: L("打开选中的邮件", "Open selected message") },
      { keys: [L("空格", "Space")], label: L("打开选中的邮件；已打开时往下翻页（⇧ 往回翻）", "Open selected message; page down when open (⇧ to page up)") },
      { keys: ["Home", "End"], label: L("跳到第一封 / 最后一封", "Jump to first / last message") },
      { keys: [L("双指左滑", "Swipe left")], label: L("标为已读 / 未读（触控板）", "Mark as read / unread (two-finger trackpad swipe)") },
      { keys: [L("双指右滑", "Swipe right")], label: L("复制验证码（触控板）", "Copy code (two-finger trackpad swipe)") },
      { keys: ["J"], label: L("打开下一封", "Open next message") },
      { keys: ["K"], label: L("打开上一封", "Open previous message") },
    ],
  },
  {
    title: L("正在看的邮件", "Open message"),
    items: [
      { keys: ["R"], label: L("回复", "Reply") },
      { keys: ["A"], label: L("回复全部", "Reply all") },
      { keys: ["F"], label: L("转发", "Forward") },
      { keys: ["U"], label: L("标为已读 / 未读", "Mark as read / unread") },
      { keys: ["C"], label: L("复制验证码", "Copy code") },
    ],
  },
  {
    title: L("弹窗", "Dialogs"),
    items: [
      { keys: ["Esc"], label: L("关闭弹窗、清空搜索", "Close dialog, clear search") },
    ],
  },
];
