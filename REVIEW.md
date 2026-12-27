# Reviewing Inlay

Rules for reviews of this repo, on top of `CLAUDE.md`.

- **Project type.** `apps/app` and `apps/site` are web apps. `packages/inlay` is a library with a command line.
- **Size.** 400 lines a file (`npm run lint` checks it). A file already over, in `scripts/check-file-length.mjs`'s list, never gains lines in a PR.
- **Being split.** `useWorkspace.ts` is still the place where everything the page shares meets. New state goes in its own hook in `state/`, not in `useWorkspace.ts`.
- **Exempt from the size limit.** `scripts/verify/`, the end-to-end browser checks.
- **Budget.** The app's main script stays under 200 KB gzipped.
- **Loading on use.** Every part loaded late goes through `onDemand()` (`components/onDemand.tsx`), never plain `lazy()`, so a chunk that fails to load shows a message instead of blanking the page.
