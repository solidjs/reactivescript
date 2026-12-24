// `rx-tsc` (bin/tsc.js) on a copy of examples/shop: a clean program passes; a TypeScript type error, a parse error and a
// checker error each fail it, placed on the .rx. The README's entry (`app.mount(main(app))`) type-checks against the
// runtime's types, and a `.d.rx` in `include` is no file of the program's. Same prerequisites as test/run.js, and the
// runtime built (`npm run build` in runtime/).
//   node test/tsc.js            VERBOSE=1 prints each run's output
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const repo = path.resolve(__dirname, "../../..");
const ws = path.join(__dirname, "../.test/tsc");
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
for (const f of fs.readdirSync(path.join(repo, "examples/shop"))) fs.copyFileSync(path.join(repo, "examples/shop", f), path.join(ws, f));
fs.writeFileSync(path.join(ws, "api.d.ts"), [
  "export declare function checkout(items: { id: number; qty: number }[], coupon: string): Promise<{ id: number }>;",
  "export declare function fetchProducts(): Promise<{ id: number; name: string; price: number }[]>;",
  "export declare function validateCoupon(code: string): Promise<number>;",
  "",
].join("\n"));
const nm = path.join(ws, "node_modules");
fs.mkdirSync(path.join(nm, "@reactivescript"), { recursive: true });
for (const f of fs.readdirSync(path.join(repo, "ref/node_modules")).filter(f => !f.startsWith("."))) fs.symlinkSync(path.join(repo, "ref/node_modules", f), path.join(nm, f), "dir");
fs.symlinkSync(path.join(repo, "runtime"), path.join(nm, "@reactivescript/runtime"), "dir");
const tsconfig = (include, options = {}) => fs.writeFileSync(path.join(ws, "tsconfig.json"), JSON.stringify({
  compilerOptions: { jsx: "preserve", jsxImportSource: "@solidjs/web", strict: true, noImplicitAny: false, target: "ES2022", module: "ESNext", moduleResolution: "Bundler", allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, lib: ["ES2022", "DOM"], types: [], ...options },
  include,
}, null, 2));

const original = Object.fromEntries(fs.readdirSync(ws).filter(f => f.endsWith(".rx")).map(f => [f, fs.readFileSync(path.join(ws, f), "utf8")]));
const added = new Set();
function run(...edits) {
  for (const f of added) fs.rmSync(path.join(ws, f), { recursive: true, force: true });
  added.clear();
  let include = ["*.rx", "*.ts"], options = {};
  tsconfig(include);
  for (const [f, t] of Object.entries(original)) fs.writeFileSync(path.join(ws, f), t);
  for (const edit of edits) {
    if (edit.include || edit.options) { include = edit.include ?? include; options = edit.options ?? options; tsconfig(include, options); continue; }
    if (edit.dir) { added.add(edit.dir); continue; }
    fs.mkdirSync(path.dirname(path.join(ws, edit.file)), { recursive: true });
    if (!(edit.file in original)) added.add(edit.file);
    fs.writeFileSync(path.join(ws, edit.file), edit.text(original[edit.file]));
  }
  const r = spawnSync(process.execPath, [path.join(__dirname, "../bin/tsc.js")], { cwd: ws, encoding: "utf8" });
  return { status: r.status, out: r.stdout + r.stderr };
}

let pass = 0, fail = 0;
function check(name, ok, got) {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${!ok || process.env.VERBOSE ? `\n      ${JSON.stringify(got).slice(0, 2000)}` : ""}`);
}

const clean = run();
check("the shop passes", clean.status === 0 && clean.out.trim() === "", clean);

const type = run({ file: "cart.rx", text: t => t.replace("qtyOf(p.id)", 'qtyOf("x")') });
const typeLine = original["cart.rx"].slice(0, original["cart.rx"].indexOf("qtyOf(p.id)")).split("\n").length;
check("a type error fails, on the .rx line", type.status !== 0 && new RegExp(`cart\\.rx\\(${typeLine},\\d+\\): error TS2345`).test(type.out), type);

const parse = run({ file: "catalog.rx", text: t => t + "\nexport fn broken( {\n" });
check("a parse error fails (no projection, so TypeScript alone would pass it)", parse.status !== 0 && /catalog\.rx:\d+:\d+ - error PARSE/.test(parse.out), parse);

const write = run({ file: "main.rx", text: t => t + "\naction wipe() { products := [] }\n" });
check("a checker error fails, with its rule", write.status !== 0 && /main\.rx:\d+:\d+ - error WRITE_TO_NON_SOURCE: .*\(MO-2\)/.test(write.out), write);

// the README's entry, as written: a compiled entry's default export is `main(__rt)` (spec/11 CP-4a)
const readme = fs.readFileSync(path.join(repo, "README.md"), "utf8").match(/```js\n\/\/ src\/main\.js\n([^]*?)```/)[1].replace("./app.rx", "./main.rx");
const entry = run({ file: "entry.ts", text: () => readme });
check("the README's entry type-checks (the projection's default is the app's main)", entry.status === 0 && entry.out.trim() === "", entry);

const server = run({ file: "entry.ts", text: () => 'import { createApp } from "@reactivescript/runtime/server";\nimport main from "./main.rx";\nconst app = createApp();\napp.stream(main(app), { write() {}, end() {} });\n' });
check("so does the server's (`app.stream(main(app), sink)`)", server.status === 0 && server.out.trim() === "", server);

const uncalled = run({ file: "entry.ts", text: () => readme.replace("main(app)", "main") });
check("the default is typed: mounting `main` uncalled fails", uncalled.status !== 0 && /entry\.ts\(\d+,\d+\): error TS2345/.test(uncalled.out), uncalled);

// MO-8a: a `.d.rx` in `include` (the README's `"include": ["src"]`), with the JS module it declares
const decl = run(
  { include: ["."] },
  { file: "names.d.rx", text: () => "export pure fn shout(s: string): string\n" },
  { file: "names.ts", text: () => "export const shout = (s: string): string => s.toUpperCase();\n" },
  { file: "main.rx", text: t => t.replace('import { Row, Panel } from "./ui.rx"', 'import { Row, Panel } from "./ui.rx"\nimport { shout } from "./names"').replace('title="The shop"', 'title={shout("The shop")}') },
);
check("a .d.rx in include passes", decl.status === 0 && decl.out.trim() === "", decl);

// TY-4b (#144): the .d.rx is the type of its JS module, whatever sits beside it. Dev Agrawal's case (#98): the sibling
// .ts is what the bundler runs, written with accessors; .d.rx says `ref string`, which .rx reads as string.
const strict = { options: { noImplicitAny: true } };
const refWin = run(
  strict,
  { file: "hash.d.rx", text: () => "export pure fn createHash(): ref string\nexport pure fn createDebounced(ref source: string, ms: number): ref string\n" },
  { file: "hash.ts", text: () => "import { type Accessor, createSignal } from 'solid-js';\nexport function createHash(): Accessor<string> { return createSignal('')[0]; }\nexport function createDebounced(source: Accessor<string>, _ms: number): Accessor<string> { return source; }\n" },
  { file: "main.rx", text: () => 'import pure { createHash, createDebounced } from "./hash"\nexport default component App() {\n  source q := ""\n  raw = createHash()\n  h = raw.trim()\n  d = createDebounced(q, 10)\n  <p>{h}{d}</p>\n}\n' },
);
check("a .d.rx wins over the sibling .ts (ref is string, not Accessor)", refWin.status === 0 && refWin.out.trim() === "", refWin);

const plainJs = run(
  strict,
  { file: "media.d.rx", text: () => "export type Clip = { title: string; secs: number }\nexport pure fn clips(): Promise<Clip[]>\nexport pure fn label(c: Clip): string\n" },
  { file: "media.js", text: () => "export const clips = async () => [{ title: 'a', secs: 1 }];\nexport const label = c => c.title;\n" },
  { file: "main.rx", text: t => t.replace('import { Row, Panel } from "./ui.rx"', 'import { Row, Panel } from "./ui.rx"\nimport pure { clips, label, Clip } from "./media"').replace('title="The shop"', 'title={label({ title: "x", secs: 1 })}') },
);
check("a plain .js with a .d.rx under noImplicitAny (no TS7016)", plainJs.status === 0 && plainJs.out.trim() === "", plainJs);

const typed = run(
  strict,
  { file: "media.d.rx", text: () => "export pure fn label(c: { title: string }): string\n" },
  { file: "media.js", text: () => "export const label = c => c.title;\n" },
  { file: "main.rx", text: t => t.replace('import { Row, Panel } from "./ui.rx"', 'import { Row, Panel } from "./ui.rx"\nimport pure { label } from "./media"').replace('title="The shop"', 'title={label(3)}') },
);
check("the .d.rx's types are checked (a wrong argument fails)", typed.status !== 0 && /main\.rx\(\d+,\d+\): error TS2345/.test(typed.out), typed);

// a .d.rx type named in a signature is the namespace's; a property, parameter or method of that name, and a string with
// it, are not (the review's case: `{ User: User, tag: "User" }`)
const names = run(
  strict,
  { file: "media.d.rx", text: () => 'export type User = { id: number, name: string }\nexport pure fn pair(id: number): { User: User, tag: "User", pick(User?: User): User }\n' },
  { file: "media.js", text: () => "export const pair = id => ({ User: { id, name: 'a' }, tag: 'User', pick: u => u });\n" },
  { file: "main.rx", text: t => t.replace('import { Row, Panel } from "./ui.rx"', 'import { Row, Panel } from "./ui.rx"\nimport pure { pair } from "./media"').replace('title="The shop"', 'title={pair(1).User.name + pair(1).tag + pair(1).pick().name}') },
);
check("a .d.rx type's name as a property, parameter, method or string stays as written", names.status === 0 && names.out.trim() === "", names);

const pkg = run(
  strict,
  { dir: "node_modules/fmt-kit" },
  { file: "node_modules/fmt-kit/package.json", text: () => JSON.stringify({ name: "fmt-kit", type: "module", exports: { ".": "./index.js" } }) },
  { file: "node_modules/fmt-kit/index.js", text: () => "export const money = n => '$' + n.toFixed(2);\n" },
  { file: "node_modules/fmt-kit/index.d.rx", text: () => "export pure fn money(n: number): string\n" },
  { file: "main.rx", text: t => t.replace('import { Row, Panel } from "./ui.rx"', 'import { Row, Panel } from "./ui.rx"\nimport pure { money } from "fmt-kit"').replace('title="The shop"', 'title={money(1)}') },
);
check("a package's own .d.rx beside its entry (MO-10c) under noImplicitAny", pkg.status === 0 && pkg.out.trim() === "", pkg);

// examples/router under strict: JS components and factories (MO-11), `inside`, error classes and types from two .d.rx
const routerFiles = fs.readdirSync(path.join(repo, "examples/router")).map(f => ({ file: `router/${f}`, text: () => fs.readFileSync(path.join(repo, "examples/router", f), "utf8") }));
const router = run({ include: ["router/*.rx"], options: { noImplicitAny: true } }, { dir: "router" }, ...routerFiles);
check("examples/router passes under strict", router.status === 0 && router.out.trim() === "", router);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
