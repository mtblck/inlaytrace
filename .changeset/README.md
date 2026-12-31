# Changesets

Each change to the `inlaytrace` package that users would notice gets a
changeset: a small Markdown file saying how to bump the version and what to put
in the changelog. Add one with `npx changeset`, or write it by hand:

```md
---
'inlaytrace': patch
---

Corners at junctions of three colors no longer drift by half a pixel.
```

Pick the bump by the rules in
[docs/package.md § Versions](../docs/package.md#versions): `major` for a
breaking change, `minor` for a new option, preset or export or a change to the
traced output, `patch` for a fix. Changes to the app, the site or the docs don't need one. Write the text
for someone reading release notes: it goes into the changelog and the GitHub
release as written (`changelog.mjs` here formats it).

To release: `npm run version-packages` on a branch (it runs `changeset
version`, which bumps `packages/inlay/package.json` and writes
`packages/inlay/CHANGELOG.md`, copies it to the root `CHANGELOG.md`, then updates
the lockfile to match), and merge that PR. Merging it publishes: the release workflow publishes any version
that isn't on npm yet, tags it and makes the GitHub release (see CONTRIBUTING).
