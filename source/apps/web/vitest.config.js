import { defineConfig } from "vitest/config";
import { transformWithEsbuild } from "vite";
import { fileURLToPath } from "node:url";

// Next.js allows JSX in .js route pages (app/*.js). Vite deliberately does NOT
// run its esbuild transform on plain .js, so those files reach import-analysis
// with raw JSX and fail to parse. This plugin transforms just those files with
// esbuild's jsx loader (automatic runtime → no explicit React import needed).
// .jsx components are handled by Vite's default esbuild path.
function jsxInJs() {
  return {
    name: "aqp:jsx-in-js",
    async transform(code, id) {
      if (!/\/app\/.*\.js$/.test(id)) return null;
      return transformWithEsbuild(code, id, { loader: "jsx", jsx: "automatic" });
    },
  };
}

// Component tier: hooks + components under jsdom. No browser, no API, no DB.
// E2E (Playwright, ./e2e) is a separate runner and is excluded here.
export default defineConfig({
  plugins: [jsxInJs()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test/setup.js"],
    include: ["test/**/*.test.{js,jsx}"],
  },
});
