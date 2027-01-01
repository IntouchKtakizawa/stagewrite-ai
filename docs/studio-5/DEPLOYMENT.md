# Deployment

As of 1 January 2027.

| Where | State |
| --- | --- |
| Branch `feat/studio-5` | On the owner's computer only. Not pushed, no pull request |
| GitHub Pages | Runs version 4. A merge into `main` publishes at once, after lint, unit tests and build |
| Cloudflare | Builds of branches fail. A likely cause is fixed on this branch, and not proven |

## The failing Cloudflare previews

Builds of branches run `wrangler preview`. In CI that command stops when `wrangler.jsonc` has no `previews` entry, because it would have to ask a question. The file has an empty one now, which means "the same settings". A dry run accepts the file. Only a build of a pushed branch can show that nothing else is wrong. The build log is on the Cloudflare dashboard, which needs the owner's sign-in.

"Switch to Worker Previews" on the dashboard cannot be undone, so it should not be pressed just to try.

## Order of steps

1. Push the branch and open a draft pull request. The preview build shows whether the fix works.
2. A person goes through [MANUAL-TESTS.md](MANUAL-TESTS.md), at least the first six points, on the preview or a local build.
3. Merge. GitHub Pages publishes version 5.
4. Open the live page with a song from version 4, and check that it plays and that its kept version is in the history.

## Going back

Revert the merge on `main`. Songs that gained parts of version 5 do not open in version 4 then, see [MIGRATION.md](MIGRATION.md).
