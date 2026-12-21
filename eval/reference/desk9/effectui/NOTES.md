# Effect UI desk9 reference

`effect/ui` in effect 4.2.1. Queries per thing the API fetches (`idleTimeToLive: 0`, so nothing a page no longer
shows is kept); writes are Commands with `optimistic` patches, label writes store the server's answer (`writes`).

- A rename invalidates the lists and the issue's detail: with two renames out only the server's answer shows which
  landed last (the patches alone left the earlier one's title at rest).
- Rename is disabled until the detail has loaded: a patch over an entry with no answer yet isn't registered (Query.ts,
  silently), so the guess would be lost (Ryan 2026-11-12: disabled while pending is an accepted guard).

Grades (2026-12-21): visible 30/30, hidden 77/77, overlap 36/38, fuzz 0/20 (and 0/40 on seeds 21-60). The two overlap failures are consistent
holds (Effect UI runs no stored fetch under a live patch, so a load asked while the write is out waits for it; screen
keeps what it showed and settles right): ../../results/effectui-prep/holds9-effectui.mjs passes both.
