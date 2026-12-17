import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// Tauri 期望固定端口；浏览器预览时可用 --port 覆盖。
export default defineConfig({
  plugins: [vue()],
  clearScreen: false,
  // 发件人名单和命令行共用 ../scripts/sender-rules.json：开发服务器要允许读仓库根目录
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] }, fs: { allow: [".."] } },
  build: { target: "safari15", outDir: "dist" },
});
