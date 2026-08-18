import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".");
  return { plugins: [react()], server: { host: "127.0.0.1", port: 5175, strictPort: true, proxy: { "/v1": { target: env.VITE_QUEUE_API_URL ?? "http://voicechat-live:7860", changeOrigin: true, ws: true, timeout: 3_600_000, proxyTimeout: 3_600_000 } } } };
});
