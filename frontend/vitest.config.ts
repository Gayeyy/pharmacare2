import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Vitest yapılandırması: jsdom + Testing Library + jest-dom eşleştiricileri.
// (Uygulama derlemesi vite.config.ts'ten, testler buradan çalışır.)
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
