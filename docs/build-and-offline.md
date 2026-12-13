# Built releases, offline behavior, and Pages cutover

The new application remains a static site. Vite builds `frontend/` into `dist/`;
`prepare-public.mjs` copies the generated recipes and essential public assets. The
finalizer records every output file and generates the worker from
`scripts/release-worker-template.js`. The former root UI is retired after the
preservation review; root entry points are generated release files. Actual old
workers remain available through pinned Git fixtures. Do not hand-edit workers.

## Commands

```powershell
npm.cmd ci
npm.cmd run build
node scripts/verify-build.mjs
node scripts/serve-build.mjs
```

The default preview is `http://127.0.0.1:4183/`. For the production subpath:

```powershell
$env:RECIPE_BOOK_BASE = '/recipe-book/'
npm.cmd run build
node scripts/verify-build.mjs
node scripts/serve-build.mjs --pages-404
```

The expected URL becomes `http://127.0.0.1:4183/recipe-book/`. `--pages-404`
models Pages' custom-404 response for first visits to direct recipe paths. Its
404 status is expected; the shell and relative-to-base assets still load. Once
controlled, navigation uses the cached release shell. Query and legacy hash
recipe links remain supported by the application route adapter.

Use `npm run set-asset-version -- YYYYMMDD-N`. This writes `app-version.json`.
Rebuild and verify afterward. Vite content hashes and the finalized release ID
replace manually maintained module URL lists.

## Integrity and provenance

`build-info.json` contains the full checked-out `sourceCommit`, a dirty-source
flag, app version, base path, content hash, and release ID. A clean preview build
at the final integration commit identifies that exact commit. A dirty build is
explicitly labeled; it must not be presented as a clean commit artifact.

`release-manifest.json` lists all file hashes and byte lengths and the complete
shell precache. Every built chunk, stylesheet, theme initializer, icon, manifest,
and local notice is included. Recipe JSON is independent. The worker and release
manifest are not precached: the browser updates the worker independently, and
the manifest is a verification artifact. `verify-build.mjs` checks all bytes,
the complete file set, HTML fallback, local startup assets, base path, generated
worker configuration, and reproducible content hash. The finalizer canonicalizes
generated text assets and the worker template to LF line endings before hashing;
binary assets are preserved. This prevents Windows checkout line endings from
changing a release relative to Linux CI. Every canonical output byte is still
compared, with no asset exclusions.

## Offline lifecycle

Each release installs only after every shell response matches its SHA-256 hash.
The generated worker embeds the exact canonical HTML and creates its cached HTML
responses from those bytes. This binds the document and its CSP to the release's
bundle references without fetching a second, potentially transformed navigation
response. Other shell assets are fetched and verified. Local testing observed
AdGuard rewriting network HTML and injecting scripts even with `no-transform`;
its settings were not changed. Canonical HTML transport preserves the original
production CSP and the integrity check instead of accepting modified bytes.
Installation failure discards only that release's partial shell. Navigation and
shell assets are immutable cache-first within a release; network requests never
replace its HTML with a different release's HTML. Recipes use a separate
scope-specific schema-v1 cache and validated network-first requests, falling back
only to a previously validated nonempty collection with unique IDs, titles,
ingredients, instructions, and structured grocery entries. The wire validator
checks recognized optional field shapes and grocery quantities before replacing
the cache; a tolerant UI normalizer alone would silently discard malformed data.
Optional null values and additional fields remain compatible. If any recipe has
malformed recognized data, the entire incoming collection is rejected and the
previous complete collection remains available.

Cache names include the complete registration scope and use `rb-release-v1-`,
which also avoids the old worker's broad `recipe-book-` cleanup. New code does
not delete unrelated caches. Prior release shells remain available for existing
tabs and their chunks. Cleanup requires every controlled window to identify its
release; unknown or suspended windows cause conservative retention. Installing
and waiting releases also suspend pruning. A future
worker activation or client report can complete deferred cleanup.

The shell cache can disappear while its worker stays active. AdGuard's HTTPS
filtering adds a "content-script service worker" prefix to every worker script.
That prefix deletes every cache except its own when the worker activates and after
AdGuard restarts. Browser storage tools can do the same. A worker that rejected
navigation without its cache made the deployed site fail with `ERR_FAILED` on every
reload until site data was cleared. Now, when the active release's HTML is missing,
navigation loads from the network. Shell assets missing from every cached shell
also use the network, and cached bytes always win. Each client release report,
which every page sends once the app has started, runs one shared repair, and only
after the worker finishes activating, because the injected prefix deletes caches
during activation. Firefox has no `self.serviceWorker`, so the worker then waits
on `registration.active`. The repair restores a missing shell and, independently,
a missing recipe collection through the normal validation. For the shell it first
checks the release's `build-info.json`, so while another deployment is live each
report costs one small request instead of a download. It revalidates the files
the page has just loaded rather than downloading them again, and stores the
release only when every file matches its hash, HTML last, so neither another
deployment's files nor a partial shell is cached as this release. While offline,
a missing shell still needs a connection, as with eviction; navigation then
answers with a 503 explanation instead of a network error. AdGuard's settings
were not changed.

The React `useOffline(flush)` hook registers only in a secure production context.
It exposes `updateReady`, `updating`, `error`, and `refresh()`. A waiting worker
stays waiting until the user chooses Refresh. The requesting tab flushes durable
state first; failed persistence prevents activation. Other tabs keep their views
and receive their own refresh opportunity. They are never force-reloaded.

Legacy workers kept their pristine scope-root HTML but overwrote cached
`index.html` on successful online navigation. Generated HTML therefore contains
a small recovery bootstrap before the application entry module. Its exact
SHA-256 hash is added to `script-src 'self'`; arbitrary inline scripts and eval
remain prohibited. This follows the browser's
[hash-source CSP mechanism](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src).
An external recovery file would itself fail when new worker and asset downloads
are interrupted, so recovery must travel with the complete navigation response.
Build integrity checks require the exact bootstrap hash in the policy.

The bootstrap restores pristine HTML only in a recognized legacy shell cache
containing this exact registration scope's entries. Recovery therefore runs even
when `sw.js` cannot download or parse and its install handler never starts. The
worker also uses the same recovery function when a later install step fails.
An unavailable entry module shows a retry message; if an already-poisoned document
is opened offline, recovery can reload the repaired cached shell. Only entry-load
failure before the new app runs permits this automatic recovery reload. Normal
application updates still require the explicit Refresh action.

The restored older page displays an interrupted-update notice and directs the
user to reconnect and reload while retaining site data. If the newer app has
already migrated storage to v7, old v6 code cannot display the newer snapshot and
the version fence prevents it from overwriting that snapshot. The older page is
a temporary viewing fallback, not a current editable copy of v7 data. The new
snapshot is retained byte for byte through old-app interactions and reloads.
Completing the update restores the compatible reader. Legacy data and unrelated
cache contents are retained. Normal browser cache eviction and an uncached first
visit still require a connection.

## Existing GitHub Pages publishing contract

GitHub Pages uses branch-based publishing from `main:/` at
`https://robertcarruta.github.io/recipe-book/`. GitHub's official
[publishing-source documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
requires explicitly enabling Actions publishing before using a custom build
workflow. Adding a deployment workflow alone is not a complete cutover.

The chosen no-settings-change strategy is reviewed, tracked root release
artifacts. After full parity and offline review, build from a clean source commit
with `/recipe-book/`, run all gates, then deliberately run:

```powershell
node scripts/stage-pages-release.mjs --stage
node scripts/check-staged-release.mjs
```

Staging copies only verified allowlisted outputs to the root and removes only
obsolete assets identified by the prior release manifest. It does not deploy,
commit, push, or change Pages settings. Merging a reviewed release PR into `main`
lets the existing Pages publisher serve those files. `.nojekyll` prevents Jekyll
from rewriting the bundle. Review and verify complete artifacts before merging.

Generated artifacts cannot embed the SHA of the later commit containing those
same artifacts without a circular self-reference. Tracked output therefore
records its explicit clean **source commit plus content hash**. The reproducibility
check rebuilds current source using only those provenance fields and compares
every generated byte/hash; it does not ignore chunks or arbitrary metadata.
Do not claim the embedded source SHA is the artifact-containing commit.

Rollback requires compatible state handling: version-7 storage fences version-6
writers. A code revert does not restore current user data. Preserve backups and
the current snapshot; release a compatible recovery reader rather than lowering
the fence. Service-worker rollback must itself be a complete new hashed release.

## Verification

`node scripts/smoke-offline-build.mjs` builds isolated fixture releases and runs
Chromium against loopback servers. It covers `/` and `/recipe-book/`, direct
navigation/back/reload, all shell entries, offline reload, explicit waiting-worker
activation, multiple tabs, malformed recipe responses, interrupted installation,
unavailable or invalid worker scripts alongside unavailable entry assets,
caches deleted under an active worker and their verified repair,
malformed structured grocery data, v7 snapshot retention during legacy fallback,
and upgrades from actual Git objects `3117d47` and `aec6001`. It also stages and
rebuilds an isolated Pages artifact fixture to prove byte-for-byte reproducibility
without replacing the checkout's root files. Fixture output and
synthetic browser data stay local. The result report records the browser version,
source commit, fixture commits, and scenario outcomes in
`test-results/offline-lifecycle.json`. This is browser emulation, not physical
device or hosted-production testing.

Worker unit regressions run with `npm test`; explicit refresh controller tests
run with `npx vitest run frontend/offline.test.ts`. Built-output checks replace
the retired legacy HTML/module integrity tests. CI runs core verification,
types, components, build integrity, exact staged-release reproduction,
browser UI parity, Linux visual comparisons and production lifecycle tests.
The lifecycle CI checkout must use `fetch-depth: 0` so both historical Git fixture
commits remain available. The staging allowlist includes the generated
`THIRD_PARTY_NOTICES.txt` dependency notices.
