import { defineConfig } from "vite";

// Lokálně: base "/" (http://localhost:5173/)
// GitHub Pages: VITE_BASE=/night-earth/ (https://matochytil.github.io/night-earth/)
export default defineConfig({
  base: process.env.VITE_BASE || "/",
});
