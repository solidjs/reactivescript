// Builds an app and runs a test file against it, one fresh page per test.
// Usage: node harness/test.mjs <dir> <tests.mjs> [--json]
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "./build.mjs";
import { launch, runTest, serve } from "./driver.mjs";

export async function runFile(dir, file) {
  const b = await build(dir);
  const tests = (await import(pathToFileURL(path.resolve(file)).href + `?t=${Date.now()}`)).default;
  if (!b.ok) return { build: b, results: tests.map(t => ({ name: t.name, ok: false, error: `build failed (${b.stage})` })) };
  const server = await serve(b.dist); const browser = await launch();
  const results = [];
  try { for (const t of tests) results.push({ name: t.name, ...(await runTest(browser, server.url, t)) }); }
  finally { await browser.close(); server.close(); }
  return { build: b, results };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, file] = process.argv.slice(2);
  const { build: b, results } = await runFile(dir, file);
  if (process.argv.includes("--json")) { console.log(JSON.stringify({ build: b.ok, results })); process.exit(0); }
  if (!b.ok) console.log(`build failed (${b.stage}):\n${b.output}\n`);
  // [serial]: the test waited for a write the app had not sent while another write was out (a serial write queue;
  // excused for apps that pass probe-serial, Ryan 2026-12-22)
  const isWrite = k => !/^(fetch|search|load)/.test(k);
  const serial = e => { const m = String(e).match(/no flight in the air for ([^;]+); in the air: (.*)|expected a request (\S+) in flight; in flight: (\[.*\])|expected one (\S+) request in flight, found \[\]; in flight: (\[.*\])/);
    if (!m) return false; const want = m[1] ?? m[3] ?? m[5]; const air = m[2] ? m[2].split(" | ") : JSON.parse(m[4] ?? m[6]);
    return isWrite(want) && air.some(isWrite); };
  for (const r of results) console.log(`${r.ok ? "✓" : "✗"} ${r.name}${!r.ok && serial(r.error) ? " [serial]" : ""}${r.ok ? "" : `\n    ${r.error}`}`);
  const pass = results.filter(r => r.ok).length;
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
}
