import { defineConfig } from "vite";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../..");
export default defineConfig({
  root: import.meta.dirname,
  publicDir: path.join(root, "client", "public"),
  base: "./",
  resolve: { alias: { "@": path.join(root, "client", "src"), "@shared": path.join(root, "shared") } },
  css: { postcss: root },
  build: { outDir: process.env.HALL_STAND_OUT ?? path.join(root, "dist", "hall-stand"), emptyOutDir: true },
});
