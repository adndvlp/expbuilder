import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: "./",
  optimizeDeps: {
    include: [
      "monaco-editor/editor/editor.api.js",
      "monaco-editor/editor/browser/coreCommands.js",
      "monaco-editor/languages/definitions/html/register.js",
      "monaco-editor/languages/definitions/css/register.js",
    ],
  },
  server: {
    // Configure the proxy to forward API requests to your Express server
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
        secure: false,
      },
      "/img": {
        target: "http://localhost:3000",
        changeOrigin: true,
        secure: false,
      },
      "/metadata": {
        target: "http://localhost:3000",
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
