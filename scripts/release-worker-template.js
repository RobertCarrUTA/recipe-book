// Generated with the complete production asset graph by finalize-build.mjs.
const RELEASE = /*__RELEASE_CONFIG__*/null;
const SCOPE = self.registration.scope;
const PREFIX = `rb-release-v1-${encodeURIComponent(SCOPE)}-`;
const SHELL = `${PREFIX}shell-${RELEASE.release}`;
const DATA = `${PREFIX}recipes-schema1`;
const INDEX = new URL('index.html', SCOPE).href;
const RECIPE_URL = new URL('data/recipes.json', SCOPE).href;
const RELEASE_INFO = new URL('build-info.json', SCOPE).href;
const ASSETS = new Map(RELEASE.shell.map((entry) => [new URL(entry.path, SCOPE).href, entry]));
const HTML = new Set(['index.html', '404.html']);
const clientReleases = new Map();
let offlineRepair = null;
/*__RECIPE_VALIDATION__*/
/*__LEGACY_RECOVERY__*/

async function digest(response) {
  const bytes = await response.clone().arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, '0')).join('');
}
async function validRecipes(response) {
  if (!response?.ok || response.redirected || !response.headers.get('content-type')?.toLowerCase().includes('json')) return false;
  try {
    return validRecipeCollection(await response.clone().json());
  } catch { return false; }
}
async function verifiedShell(cacheMode) {
  return Promise.all(Array.from(ASSETS, async ([url, entry]) => {
    // The worker carries its canonical HTML, so navigation proxies cannot bind
    // modified HTML or a different deployment's HTML to this release's chunks.
    const response = HTML.has(entry.path)
      ? new Response(RELEASE.document, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      : await fetch(url, { cache: cacheMode, redirect: 'error' });
    if (!response.ok || response.redirected || await digest(response) !== entry.sha256) throw new Error(`Incomplete release: ${entry.path}`);
    return [url, response];
  }));
}
async function storeShell(responses) {
  const cache = await caches.open(SHELL);
  const isHtml = ([url]) => HTML.has(ASSETS.get(url).path);
  // Navigation treats cached HTML as the sign of a complete shell, so it goes in last.
  await Promise.all(responses.filter((item) => !isHtml(item)).map(([url, response]) => cache.put(url, response)));
  await Promise.all(responses.filter(isHtml).map(([url, response]) => cache.put(url, response)));
}
async function installRelease() {
  try {
    const responses = await verifiedShell('reload');
    let recipeResponse;
    try { recipeResponse = await fetch(RECIPE_URL, { cache: 'no-store' }); } catch { /* A previous validated collection may be available. */ }
    const data = await caches.open(DATA);
    if (!(await validRecipes(recipeResponse)) && !(await validRecipes(await data.match(RECIPE_URL)))) throw new Error('No validated recipe collection is available.');
    await storeShell(responses);
    if (await validRecipes(recipeResponse)) await data.put(RECIPE_URL, recipeResponse);
  } catch (error) {
    console.error('Recipe Book offline installation failed:', error);
    await caches.delete(SHELL);
    await recoverLegacyNavigation(SCOPE);
    throw error;
  }
}
async function networkServesRelease() {
  // One small request rules out another deployment before the full download.
  const entry = ASSETS.get(RELEASE_INFO);
  if (!entry) return true;
  const response = await fetch(RELEASE_INFO, { cache: 'no-store', redirect: 'error' });
  return response.ok && !response.redirected && await digest(response) === entry.sha256;
}
async function shellIndex() {
  return (await caches.open(SHELL)).match(INDEX);
}
async function restoreShell() {
  // Restore the shell only while the network still serves this exact release. The
  // reporting page has just loaded most of these files, so revalidate them instead
  // of downloading them again; the hashes still decide what is stored.
  if (!(await shellIndex()) && await networkServesRelease()) await storeShell(await verifiedShell('no-cache'));
}
async function restoreRecipes() {
  const data = await caches.open(DATA);
  if (await data.match(RECIPE_URL)) return;
  const response = await fetch(RECIPE_URL, { cache: 'no-store' });
  if (await validRecipes(response)) await data.put(RECIPE_URL, response);
}
function repairOfflineCopy() {
  // Cache Storage can be deleted while this worker stays active: filtering software
  // that injects code into service workers does this, and so can browser tools.
  // The shell and the recipes are restored independently, so one failing keeps the other.
  offlineRepair ||= (async () => {
    try {
      for (const result of await Promise.allSettled([restoreShell(), restoreRecipes()])) {
        if (result.status === 'rejected') console.warn('Recipe Book could not restore its offline copy:', result.reason);
      }
    } finally { offlineRepair = null; }
  })();
  return offlineRepair;
}
function activationSettled() {
  // Code injected ahead of this worker can delete caches inside its own activate
  // handler, after a client has already reported. Check once activation is over.
  // Firefox lacks self.serviceWorker; while this worker activates it is registration.active.
  const worker = self.serviceWorker ?? self.registration.active;
  if (!worker || ['activated', 'redundant'].includes(worker.state)) return Promise.resolve();
  return new Promise((resolve) => worker.addEventListener('statechange', () => {
    if (['activated', 'redundant'].includes(worker.state)) resolve();
  }));
}
async function ensureOfflineCopy() {
  await activationSettled();
  await repairOfflineCopy();
}
async function cleanupUnusedShells() {
  // An active older worker must never prune the complete waiting release.
  if (self.registration.installing || self.registration.waiting) return;
  const clients = await self.clients.matchAll({ type: 'window' });
  if (clients.some((client) => !clientReleases.has(client.id))) return;
  const required = new Set([SHELL, ...clients.map((client) => `${PREFIX}shell-${clientReleases.get(client.id)}`)]);
  for (const name of await caches.keys()) {
    if (self.registration.installing || self.registration.waiting) return;
    if (name.startsWith(`${PREFIX}shell-`) && !required.has(name)) await caches.delete(name);
  }
}
async function recipeResponse(request) {
  const cache = await caches.open(DATA);
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (await validRecipes(response)) { await cache.put(RECIPE_URL, response.clone()); return response; }
  } catch { /* Use only the last validated collection. */ }
  const cached = await cache.match(RECIPE_URL);
  return await validRecipes(cached) ? cached : new Response('Recipes unavailable offline.', { status: 503 });
}
async function navigationResponse(request) {
  const cached = await shellIndex();
  if (cached) return cached;
  // Without its offline copy this worker must not fail every page load. The page's
  // release report restores the copy once the page has loaded its own files.
  try { return await fetch(request); }
  catch {
    // Say why instead of the browser's generic ERR_FAILED page.
    return new Response('Recipe Book is offline and this browser no longer has its saved copy. Reconnect and refresh.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}
async function shellResponse(request, clientId) {
  const url = new URL(request.url); url.search = ''; url.hash = '';
  const preferred = clientReleases.get(clientId);
  const names = [preferred ? `${PREFIX}shell-${preferred}` : SHELL, SHELL, ...await caches.keys()];
  for (const name of new Set(names)) {
    if (!name.startsWith(`${PREFIX}shell-`)) continue;
    const cached = await (await caches.open(name)).match(url.href);
    if (cached) return cached;
  }
  // Cached bytes always win; the network is used only when no shell holds the file.
  try { return await fetch(request); }
  catch { return new Response('This release is unavailable. Reconnect and refresh.', { status: 503 }); }
}
self.addEventListener('install', (event) => event.waitUntil(installRelease()));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING' && event.source?.id) event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'CLIENT_RELEASE' && event.source?.id && /^[a-f0-9]{24}$/.test(event.data.release)) {
    clientReleases.set(event.source.id, event.data.release);
    event.waitUntil(Promise.all([cleanupUnusedShells(), ensureOfflineCopy()]));
  }
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== new URL(SCOPE).origin || !url.pathname.startsWith(new URL(SCOPE).pathname)) return;
  if (url.pathname === new URL(RECIPE_URL).pathname) event.respondWith(recipeResponse(request));
  // Published files such as the license notices open as themselves, not as the app.
  else if (request.mode === 'navigate' && (HTML.has(ASSETS.get(`${url.origin}${url.pathname}`)?.path) || !ASSETS.has(`${url.origin}${url.pathname}`))) event.respondWith(navigationResponse(request));
  else if (ASSETS.has(`${url.origin}${url.pathname}`) || url.pathname.startsWith(new URL('assets/', SCOPE).pathname)) event.respondWith(shellResponse(request, event.clientId));
});
