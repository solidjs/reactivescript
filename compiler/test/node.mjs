// The Node-API build loads on this platform and compiles a program for every target: what CI checks on each binary
// before it is published. Then the Vite front end's cache over it (vite.mjs).
// Usage: node test/node.mjs (after `npm run build`)
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const { app } = createRequire(import.meta.url)("../index.js");
const examples = fileURLToPath(new URL("../../examples/", import.meta.url));
let fail = 0;
// the last: a client-only build (08 CN-3d), as the Vite front end asks for one
for (const [entry, target, spa] of [["todo.rx", "dom"], ["todo.rx", "ssr"], ["shop/main.rx", "universal"], ["shop/main.rx", "dom", true]]) {
  const out = JSON.parse(app(path.join(examples, entry), target, null, spa));
  const modules = Object.keys(out.modules ?? {});
  const ok = modules.length > 0 && !out.error && !out.diagnostics;
  if (!ok) fail++;
  console.log(`${ok ? "✓" : "✗"} ${entry} (${target}${spa ? ", client-only" : ""}): ${ok ? `${modules.length} modules` : JSON.stringify(out).slice(0, 300)}`);
}
const bad = JSON.parse(app(path.join(examples, "missing.rx")));
if (!bad.error) { fail++; console.log("✗ a missing entry is not an error"); } else console.log("✓ a missing entry is an error");
// a relative JS import is the app's own file (MO-8): it stays an ES import, no package.json `#imports` needed; `./api`
// stays the injected API (CP-4)
const dir = mkdtempSync(path.join(tmpdir(), "rx-import-"));
writeFileSync(path.join(dir, "util.js"), "export const greet = n => `hi ${n}`;\n");
writeFileSync(path.join(dir, "main.rx"), [
  'import pure { greet } from "./util.js"',
  'import { save } from "./api"',
  'export default component App() {',
  '  source n := 1',
  '  <p onClick={() => { save(n) }}>{greet(n)}</p>',
  '}',
].join("\n"));
const rel = JSON.parse(app(path.join(dir, "main.rx"), "dom", null, true));
const code = Object.values(rel.modules ?? {}).map(m => m.code).join("\n");
const relOk = !rel.error && !rel.diagnostics && /from "\.\/util\.js"/.test(code) && !/from "\.\/api"/.test(code);
if (!relOk) fail++;
console.log(`${relOk ? "✓" : "✗"} a relative JS import stays an ES import${relOk ? "" : `: ${JSON.stringify(rel).slice(0, 300)}`}`);
// MO-8: a JS import named like a built-in (`fetch`, `map`, `log`) binds the module's export, not the prelude's (#74);
// only `./prelude` is the language's
writeFileSync(path.join(dir, "lib.js"), "export const fetch = k => `lib.js got ${k}`; export const map = 1;\n");
writeFileSync(path.join(dir, "named.rx"), [
  'import { fetch, map as m } from "./lib.js"',
  'import pure { len } from "./prelude"',
  'export default component App() {',
  '  source out := "-"',
  '  <p onClick={() => { out := fetch("x") }}>{out}{len(out)}{m}</p>',
  '}',
].join("\n"));
const named = JSON.parse(app(path.join(dir, "named.rx"), "dom", null, true));
const namedCode = Object.values(named.modules ?? {}).map(m => m.code).join("\n");
const namedOk = !named.error && !named.diagnostics && /import \{ fetch as w\$fetch, map as w\$m \} from "\.\/lib\.js"/.test(namedCode) && /v\$fetch = w\$fetch/.test(namedCode) && /v\$len = __B\.len/.test(namedCode) && !/__B\.fetch/.test(namedCode);
if (!namedOk) fail++;
console.log(`${namedOk ? "✓" : "✗"} a JS import named like a built-in binds the import${namedOk ? "" : `: ${namedCode.slice(0, 600)}`}`);
// MO-8d: a name the .d.rx declares `export type` binds no value and is not imported (#78)
writeFileSync(path.join(dir, "kinds.d.rx"), 'export type Outcome = { kind: "idle" } | { kind: "sent" }\nexport fn post(body: object)\n');
writeFileSync(path.join(dir, "kinds.js"), "export function post(_b) {}\n");
writeFileSync(path.join(dir, "typed.rx"), [
  'import { Outcome, post } from "./kinds"',
  'export default component App() {',
  '  source o: Outcome := { kind: "idle" }',
  '  <p onClick={() => { post({}) }}>{o.kind}</p>',
  '}',
].join("\n"));
const typed = JSON.parse(app(path.join(dir, "typed.rx"), "dom", null, true));
const typedCode = Object.values(typed.modules ?? {}).map(m => m.code).join("\n");
const typedOk = !typed.error && !typed.diagnostics && /import \{ post as w\$post \} from "\.\/kinds"/.test(typedCode) && !/Outcome/.test(typedCode);
if (!typedOk) fail++;
console.log(`${typedOk ? "✓" : "✗"} a declared type import binds nothing${typedOk ? "" : `: ${JSON.stringify(typed).slice(0, 600)}`}`);
// the Vite front end (vite.mjs) does not keep a failed build: a program that failed on an import compiles once the import
// is back (#84). The diagnostic names the importer and a rename keeps the file's mtime, so nothing it stamped changes
const { default: rx } = await import(pathToFileURL(fileURLToPath(new URL("../vite.mjs", import.meta.url))).href);
const root = mkdtempSync(path.join(tmpdir(), "rx-recover-"));
const main = path.join(root, "main.rx"), part = path.join(root, "part.rx"), away = path.join(root, "part.away");
writeFileSync(main, 'import { Part } from "./part.rx"\n\nexport default component App() {\n  <Part label="hello" />\n}\n');
writeFileSync(part, 'export component Part(props: { label: string }) {\n  <span>{props.label}</span>\n}\n');
const ctx = (id, moduleId) => ({ id, moduleId, root, solid: { generate: "dom" }, addWatchFile() {} });
const entry = front => front.compile("", ctx(main, main)).code, dep = front => front.compile("", ctx(part, `${part}?rx-dep`)).code;
const lost = compile => { try { compile(); } catch (e) { return /main\.rx:\d+(:\d+)?: error MODULE_NOT_FOUND/.test(e.message); } return false; };
let recovered;
try {
  const warm = rx(), want = { entry: entry(warm), dep: dep(warm) };
  renameSync(part, away); const failed = lost(() => entry(warm)); renameSync(away, part);
  if (!failed) throw new Error("a missing import is not MODULE_NOT_FOUND at its importer");
  if (entry(warm) !== want.entry || dep(warm) !== want.dep) throw new Error("the program compiled after its import came back differs from the first");
  // and a program whose first compile failed, then asked for by its dependency (the cold path)
  const cold = rx();
  renameSync(part, away); lost(() => entry(cold)); renameSync(away, part);
  if (dep(cold) !== want.dep) throw new Error("the dependency of a program that had failed differs from the first");
} catch (e) { recovered = e.message.split("\n")[0]; }
if (recovered) fail++;
console.log(`${recovered ? "✗" : "✓"} the Vite front end compiles a program again once its missing import is back${recovered ? `: ${recovered}` : ""}`);
// CP-4c: an app build registers nothing in the harness's registry (#80), and ties an equation's hoisted flights to it
// for `refresh`; an element's ref is read once, untracked (07 §4, #79)
writeFileSync(path.join(dir, "attach.js"), "export const attach = el => { el.textContent = 'x' };\n");
writeFileSync(path.join(dir, "built.rx"), [
  'import pure { attach } from "./attach.js"',
  'component Row({ label }: { label: string }) {',
  '  upper = label + "!"',
  '  <li ref={attach}>{upper}</li>',
  '}',
  'export default component App() {',
  '  source items := ["a", "b"]',
  '  q = str(await fetch(items[0])) + "?"',
  '  o = { f: attach }',
  '  <ul>{for item in items { <Row label={item} /> }}</ul>',
  '  errored fallback(e) { <p>x</p> } {',
  '    {loading fallback { <p>l</p> } { <p ref={o.f}>{q}</p> }}',
  '  }',
  '  <button onClick={() => { refresh q }}>r</button>',
  '}',
].join("\n"));
const built = JSON.parse(app(path.join(dir, "built.rx"), "dom", null, true));
const builtCode = Object.values(built.modules ?? {}).map(m => m.code).join("\n");
const builtOk = !built.error && !built.diagnostics && !/__rt\.reg\(/.test(builtCode) && /__rt\.hoistedOf\(v\$q, \[a\$q\$0\]\)/.test(builtCode) && /__rt\.untrack\(\(\) => v\$o\(\)\?\.f\)/.test(builtCode);
if (!builtOk) fail++;
console.log(`${builtOk ? "✓" : "✗"} an app build registers nothing and reads a ref once${builtOk ? "" : `: ${(builtCode || JSON.stringify(built)).slice(0, 900)}`}`);
process.exit(fail ? 1 : 0);
