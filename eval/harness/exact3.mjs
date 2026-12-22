// The exact3 arm: an Exact 3 app (https://github.com/expo/exact, main after the Exact 3 rewrite), `app.contract` for
// the interface and `app.ts` for its TypeScript sources, which import the task's `src/api.js`. EXACT3 names the Exact 3
// checkout (default `../../exact-new` beside the rx repo); its installed `exact` command is EXACT3_BIN (default `<EXACT3>/.inst/bin/exact`). The app opts into
// trusted browser sources (`"modules": ["app-sources"]`), so `app.ts` runs in the page's realm and `src/flights.js`
// puts `__flights` on the page as in every other arm. The build is the static web publication
// (`exact --static-web build . --out <dir>`).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const env = () => ({ ...process.env, EXACT_FEEDBACK: "0", NO_COLOR: "1" });

export function exact3() {
  const dir = process.env.EXACT3 ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../exact-new");
  if (!dir || !existsSync(path.join(dir, "docs/site/pages/start.md"))) throw new Error("EXACT3 must name an Exact 3 checkout");
  return path.resolve(dir);
}
export const exact3Bin = () => process.env.EXACT3_BIN ?? path.join(exact3(), ".inst/bin/exact");
export const contract3Bin = () => process.env.CONTRACT3_BIN ?? path.join(exact3(), "target/release/contract");

/** `<dir>/.build/dist`; a compile error is the `compile` stage's output */
export function buildExact3(dir) {
  const dist = path.join(dir, ".build", "dist");
  rmSync(path.join(dir, ".build"), { recursive: true, force: true });
  const r = spawnSync(exact3Bin(), ["--static-web", "build", ".", "--out", dist], { cwd: dir, env: env(), encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) return { ok: false, stage: "compile", output: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
  return { ok: true, dist };
}

/** the compiler's diagnostics for the web host, warnings included, as the agent's `./check` shows them */
export function checkExact3(dir) {
  const r = spawnSync(exact3Bin(), ["check", "web", "app.contract"], { cwd: dir, env: env(), encoding: "utf8", maxBuffer: 64 << 20 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.split("\n").filter(l => !/^(receipt|input):/.test(l)).join("\n").trim();
  return { ok: r.status === 0, out: out || "ok" };
}

/** a desk starts as a copy of the Hello example, with the web host's trusted sources turned on */
export function newExact3Desk(dir, name) {
  if (existsSync(dir)) throw new Error(`${dir} exists`);
  cpSync(path.join(exact3(), "apps/hello"), dir, { recursive: true });
  rmSync(path.join(dir, "data"), { recursive: true, force: true });
  const id = `com.example.${path.basename(dir).replace(/[^a-z0-9]+/gi, "").toLowerCase()}`;
  writeFileSync(path.join(dir, "app.json"), JSON.stringify({ name, app: { id, name }, modules: ["app-sources"] }, null, 2) + "\n");
  writeFileSync(path.join(dir, "app.ts"), "import * as api from './src/api.js';\n");
}

/** the Markdown from heading `from` up to heading `to` (exclusive), or to the end */
const section = (file, from, to) => {
  const md = readFileSync(path.join(exact3(), file), "utf8");
  const a = md.indexOf(from), b = to ? md.indexOf(to, a + 1) : -1;
  if (a < 0 || (to && b < 0)) throw new Error(`${file}: no section ${from}..${to}`);
  return md.slice(a, b < 0 ? undefined : b).trim();
};

/** Exact 3's guides for the prompt's inline docs: Contract, TypeScript sources up to the native-only sections, and
 * the web's trusted browser sources (what `"modules": ["app-sources"]` gives `app.ts`) */
export const startHere3 = () => [
  readFileSync(path.join(exact3(), "docs/site/pages/contract.md"), "utf8").trim(),
  section("docs/site/pages/typescript.md", "# Write app logic in TypeScript", "## Share TypeScript state across calls"),
  section("web/DATA.md", "### Trusted browser sources", "### Offline data on the web"),
].join("\n\n---\n\n");

export function copyExact3Reference(from, dir) {
  for (const f of ["app.contract", "app.ts"]) cpSync(path.join(from, f), path.join(dir, f));
}
