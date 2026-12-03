import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// "base" must match the GitHub Pages repo name, e.g. /noctaris/.
// For a user site (noctaris.github.io) keep it as "/".
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwindcss()],
});
