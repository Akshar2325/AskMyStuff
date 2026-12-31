/** Copies what pdf.js loads while it runs into public/, so it comes from our own address.
 *
 * The files belong to the installed version, so they are copied at every build and never committed.
 * The version is in the path, so browsers may keep them for ever. No WebAssembly: the content policy
 * does not allow it, and pdf.js brings the same decoders in JavaScript.
 */
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../node_modules/pdfjs-dist/", import.meta.url));
const { version } = JSON.parse(await readFile(`${from}package.json`, "utf8"));
const root = fileURLToPath(new URL("../public/pdfjs/", import.meta.url));
const to = `${root}${version}/`;

await rm(root, { recursive: true, force: true });
await mkdir(to, { recursive: true });
await Promise.all([
  cp(`${from}legacy/build/pdf.worker.min.mjs`, `${to}pdf.worker.min.mjs`),
  cp(`${from}cmaps`, `${to}cmaps`, { recursive: true }),
  cp(`${from}standard_fonts`, `${to}standard_fonts`, { recursive: true }),
  cp(`${from}wasm`, `${to}decoders`, {
    recursive: true,
    filter: (path) => !path.endsWith(".wasm") && !path.includes("quickjs"),
  }),
]);
