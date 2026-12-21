// `npm run version` (the changesets workflow's version step): `changeset version` bumps every package of the fixed
// group (.changeset/config.json) to one version; this brings along what Changesets does not know about, and writes the
// release's section of CHANGELOG.md from the changesets it consumed.
//
// - compiler/Cargo.toml and compiler/Cargo.lock (the crate's version);
// - the root version of each package's package-lock.json;
// - the .vsix name in tooling/vscode-rx/README.md;
// - CHANGELOG.md: a `## <version>` section, each changeset an entry under **Breaking**, **Changed**, **New** or
//   **Fixed**. A changeset's first line may name its heading (`Fixed:`, `New:`, ...); otherwise a major bump is
//   Breaking, a minor Changed, a patch Fixed. An `## Unreleased` section written by hand is folded into the release.
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const at = (f) => root + f;
const read = (f) => readFileSync(at(f), "utf8");
const write = (f, s) => writeFileSync(at(f), s);

// the changesets, before `changeset version` deletes them
const HEADINGS = ["Breaking", "Changed", "New", "Fixed"];
const BY_BUMP = { major: "Breaking", minor: "Changed", patch: "Fixed" };
const entries = [];
for (const f of readdirSync(at(".changeset")).sort()) {
  if (!f.endsWith(".md") || f === "README.md") continue;
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(`.changeset/${f}`).replace(/\r\n/g, "\n"));
  if (!m) throw new Error(`.changeset/${f}: no front matter`);
  const bumps = [...m[1].matchAll(/:\s*(major|minor|patch)\s*$/gm)].map((b) => b[1]);
  const bump = ["major", "minor", "patch"].find((b) => bumps.includes(b));
  let text = m[2].trim();
  if (!text) continue;
  let heading = BY_BUMP[bump] ?? "Changed";
  const named = /^(Breaking|Changed|New|Fixed):\s*/.exec(text);
  if (named) {
    heading = named[1];
    text = text.slice(named[0].length);
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }
  entries.push({ heading, text });
}

execSync("npx changeset version", { cwd: root, stdio: "inherit" });
const version = JSON.parse(read("compiler/package.json")).version;

// the crate
write("compiler/Cargo.toml", read("compiler/Cargo.toml").replace(/^(\[package\]\nname = "reactivescript"\nversion = )"[^"]*"/m, `$1"${version}"`));
write("compiler/Cargo.lock", read("compiler/Cargo.lock").replace(/(\[\[package\]\]\nname = "reactivescript"\nversion = )"[^"]*"/, `$1"${version}"`));

// the locks' own entries
for (const dir of ["compiler", "runtime", "tooling/rx-language-server", "tooling/vscode-rx"]) {
  const f = `${dir}/package-lock.json`;
  const lock = JSON.parse(read(f));
  lock.version = version;
  if (lock.packages?.[""]) lock.packages[""].version = version;
  write(f, JSON.stringify(lock, null, 2) + "\n");
}

// the extension's install line
write("tooling/vscode-rx/README.md", read("tooling/vscode-rx/README.md").replace(/reactivescript-\d+\.\d+\.\d+[\w.-]*\.vsix/g, `reactivescript-${version}.vsix`));

// CHANGELOG.md
let log = read("CHANGELOG.md");
let unreleased = "";
const u = /^## Unreleased\n([\s\S]*?)(?=^## )/m.exec(log);
if (u) {
  unreleased = u[1].trim();
  log = log.slice(0, u.index) + log.slice(u.index + u[0].length);
}
const indent = (t) => t.split("\n").map((l, i) => (i === 0 ? `- ${l}` : l ? `  ${l}` : "")).join("\n");
let section = `## ${version}\n\n`;
for (const h of HEADINGS) {
  const es = entries.filter((e) => e.heading === h);
  if (es.length) section += `**${h}**\n\n${es.map((e) => indent(e.text)).join("\n")}\n\n`;
}
if (unreleased) section += `${unreleased}\n\n`;
const first = log.search(/^## /m);
log = first < 0 ? `${log.trimEnd()}\n\n${section}` : log.slice(0, first) + section + log.slice(first);
write("CHANGELOG.md", log.replace(/\n{3,}/g, "\n\n"));
console.log(`version ${version}: ${entries.length} changeset(s) in CHANGELOG.md`);
