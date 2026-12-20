# Changesets

ReactiveScript's packages are released together, at one version: `@reactivescript/compiler` (and its six platform
packages), `@reactivescript/runtime`, `@reactivescript/language-server` and the VS Code extension (the `fixed` group
in `config.json`; `lerna.json` lists where they are, for Changesets only: there is no workspace install).

## With a change

A pull request that changes what a package ships adds a changeset (the `changesets` workflow checks it):

```sh
npm install          # once, at the repository root
npx changeset        # pick the packages and the bump, then write the entry
```

The file it writes, `.changeset/<name>.md`, is the CHANGELOG entry, written as `CHANGELOG.md` is: what a user sees,
with rule IDs and issue numbers.

```md
---
"@reactivescript/compiler": patch
---

Fixed: a `"\n"` in a template literal lost its backslash (07 §3, #73).
```

The entry goes under the heading its first word names (`Breaking:`, `Changed:`, `New:`, `Fixed:`); without one, a
major bump is Breaking, a minor Changed and a patch Fixed. While ReactiveScript is 0.x, a minor can break code.

A change that ships nothing a user would notice takes the PR label `no changeset` instead.

## Releasing

On `main`, the `changesets` workflow keeps a "Version packages" pull request open while changesets are waiting. It runs
`npm run version` (`scripts/version.mjs`): `changeset version` bumps the group, the script brings along the crate
(`compiler/Cargo.toml`, `Cargo.lock`), each package's lock, the `.vsix` name in the extension's README, and writes the
release's section of `CHANGELOG.md` from the changesets. Merging that pull request is the release: the `compiler`,
`runtime` and `editor` workflows publish each version that is new, as they did before.
