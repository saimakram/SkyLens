// Production build: bundles src/main.jsx with esbuild into dist/ (hashed assets + index.html + public/ files).
import { build, context } from "esbuild";
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

const watch = process.argv.includes("--watch");
const apiBase = process.env.SKYLENS_API_BASE || ""; // set when the API is hosted on another origin

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/assets", { recursive: true });

const options = {
  entryPoints: { app: "src/main.jsx" },
  bundle: true,
  minify: !watch,
  sourcemap: watch,
  outdir: "dist/assets",
  entryNames: "[name]-[hash]",
  jsx: "automatic",
  target: ["es2020"],
  define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production"), __API_BASE__: JSON.stringify(apiBase) },
  loader: { ".svg": "dataurl" },
  external: ["/fonts/*", "/images/*"],   // fonts are copied from public/ as-is
  metafile: true,
  logLevel: "info",
};

function writeIndex() {
  const files = readdirSync("dist/assets");
  const js = files.find((f) => f.endsWith(".js"));
  const css = files.find((f) => f.endsWith(".css"));
  let html = readFileSync("src/index.html", "utf8");
  html = html.replace("<!--CSS-->", css ? `<link rel="stylesheet" href="/assets/${css}">` : "")
             .replace("<!--JS-->", `<script type="module" src="/assets/${js}"></script>`);
  writeFileSync("dist/index.html", html);
  cpSync("public", "dist", { recursive: true });
}

if (watch) {
  const ctx = await context({ ...options, plugins: [{ name: "index", setup(b) { b.onEnd(writeIndex); } }] });
  await ctx.watch();
  console.log("watching…");
} else {
  await build(options);
  writeIndex();
}
