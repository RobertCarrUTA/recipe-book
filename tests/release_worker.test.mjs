import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {sha256,readWorkerTemplate} from '../scripts/build-contract.mjs';
import {test} from './test_helpers.mjs';

const template=await readWorkerTemplate();
const scope='https://example.test/recipe-book/';
const prefix=`rb-release-v1-${encodeURIComponent(scope)}-`;
const release='a'.repeat(24);
const config={release,document:'complete shell',shell:[{path:'index.html',sha256:sha256('complete shell')},{path:'assets/app-hash.js',sha256:sha256('complete app')}]};
const recipe={id:'chili',title:'Chili',ingredients:['Beans'],instructions:['Simmer.'],groceryIngredients:[{item:'Beans',quantity:1,unit:'cup'}]};
const recipes=()=>new Response(JSON.stringify([recipe]),{headers:{'content-type':'application/json'}});
function harness(fetcher=async url=>String(url).endsWith('recipes.json')?recipes():new Response(String(url).endsWith('.js')?'complete app':'complete shell'),releaseConfig=config){
  const stores=new Map(),listeners=new Map(),deleted=[];
  const caches={async keys(){return [...stores.keys()];},async delete(name){deleted.push(name);return stores.delete(name);},async open(name){if(!stores.has(name))stores.set(name,new Map());const map=stores.get(name);return{async put(url,response){map.set(typeof url==='string'?url:url.url,response.clone());},async match(url){return map.get(typeof url==='string'?url:url.url)?.clone();}};}};
  const clients=[];let claimed=0,skipped=0;
  const self={registration:{scope},clients:{async claim(){claimed++;},async matchAll(){return clients;}},addEventListener(type,listener){listeners.set(type,listener);},async skipWaiting(){skipped++;}};
  const context=vm.createContext({self,caches,fetch:fetcher,Response,Request,URL,crypto:webcrypto,Uint8Array,console});
  vm.runInContext(template.replace('/*__RELEASE_CONFIG__*/null',JSON.stringify(releaseConfig)),context);
  return{context,caches,stores,deleted,listeners,clients,registration:self.registration,get claimed(){return claimed;},get skipped(){return skipped;}};
}
test('release worker precaches the complete verified shell without activating itself',async()=>{
  const h=harness(async url=>{assert.ok(!String(url).endsWith('.html'),'Canonical HTML must come from the worker, not a transformed navigation response.');return String(url).endsWith('recipes.json')?recipes():new Response('complete app');});await h.context.installRelease();
  assert.equal(h.skipped,0);assert.equal(h.claimed,0);
  const shell=await h.caches.open(`${prefix}shell-${release}`);
  assert.equal(await(await shell.match(`${scope}assets/app-hash.js`)).text(),'complete app');
  assert.equal(await(await shell.match(`${scope}index.html`)).text(),'complete shell');
});
test('a wrong successful response rejects the entire release without deleting other caches',async()=>{
  const h=harness(async()=>new Response('incorrect body'));
  await h.caches.open('unrelated-app');await h.caches.open('rb-release-v1-other-scope-shell-a');
  await assert.rejects(h.context.installRelease(),/Incomplete release/);
  assert.deepEqual(h.deleted,[`${prefix}shell-${release}`]);
  assert.equal(h.stores.has('unrelated-app'),true);
});
test('a failed legacy upgrade restores only its matching pristine cached navigation',async()=>{
  const h=harness(async()=>new Response('missing',{status:503}));
  const legacy=await h.caches.open('recipe-book-shell-20261008-4');
  await legacy.put(scope,new Response('<body><script src="./js/app.js"></script></body>'));
  await legacy.put(`${scope}index.html`,new Response('<meta name="recipe-book-release" content="new">'));
  const unrelated=await h.caches.open('recipe-book-shell-20261007-1');
  await unrelated.put('https://example.test/other/',new Response('other'));
  await assert.rejects(h.context.installRelease());
  assert.match(await(await legacy.match(`${scope}index.html`)).text(),/js\/app.js/);
  assert.match(await(await legacy.match(`${scope}index.html`)).text(),/Previous offline version/);
  assert.equal(await(await unrelated.match('https://example.test/other/')).text(),'other');
});

test('legacy recovery never treats a newer bootstrap document as pristine legacy HTML',async()=>{
  const h=harness();const cache=await h.caches.open('recipe-book-shell-20261008-4');
  const next='<body><meta name="recipe-book-release" content="new"><script>const legacyPath="js/app.js";</script></body>';
  await cache.put(scope,new Response(next));await cache.put(`${scope}index.html`,new Response(next));
  assert.equal(await h.context.recoverLegacyNavigation(scope),false);
  assert.equal(await(await cache.match(`${scope}index.html`)).text(),next);
});
test('recipe requests keep the validated collection across invalid network responses',async()=>{
  const h=harness(async()=>new Response('<html>error</html>',{headers:{'content-type':'text/html'}}));
  const cache=await h.caches.open(`${prefix}recipes-schema1`);await cache.put(`${scope}data/recipes.json`,recipes());
  const response=await h.context.recipeResponse(new Request(`${scope}data/recipes.json?load=1`));
  assert.equal((await response.json())[0].id,'chili');
  assert.equal((await(await cache.match(`${scope}data/recipes.json`)).json())[0].id,'chili');
});

test('malformed structured groceries cannot replace a validated cached collection',async()=>{
  const malformed={...recipe,groceryIngredients:['8 oz beans']};
  const h=harness(async()=>new Response(JSON.stringify([malformed]),{headers:{'content-type':'application/json'}}));
  const cache=await h.caches.open(`${prefix}recipes-schema1`);await cache.put(`${scope}data/recipes.json`,recipes());
  const response=await h.context.recipeResponse(new Request(`${scope}data/recipes.json?bad-groceries=1`));
  assert.deepEqual((await response.json())[0].groceryIngredients,recipe.groceryIngredients);
  assert.deepEqual((await(await cache.match(`${scope}data/recipes.json`)).json())[0].groceryIngredients,recipe.groceryIngredients);
});

test('an invalid older data-cache entry is never treated as validated fallback',async()=>{
  const h=harness(async()=>{throw new Error('offline');});
  const cache=await h.caches.open(`${prefix}recipes-schema1`);
  await cache.put(`${scope}data/recipes.json`,new Response(JSON.stringify([{...recipe,groceryIngredients:['bad']}]),{headers:{'content-type':'application/json'}}));
  assert.equal((await h.context.recipeResponse(new Request(`${scope}data/recipes.json`))).status,503);
});

test('recipe cache validation preserves optional nulls and additive fields but rejects malformed recognized data',async()=>{
  const h=harness();
  const valid={...recipe,author:null,equipment:null,notes:null,tags:null,rating:null,nutrition:null,link:null,extra:{future:true}};
  const response=value=>new Response(JSON.stringify([value]),{headers:{'content-type':'application/json'}});
  assert.equal(await h.context.validRecipes(response(valid)),true);
  for(const malformed of [
    {groceryIngredients:null}, {groceryIngredients:[{item:'beans',quantity:'not a quantity'}]},
    {groceryIngredients:[{item:'beans',quantity:{min:3,max:1}}]}, {groceryIngredients:[{item:'beans',optional:'yes'}]},
    {ingredients:['Beans',7]}, {notes:{text:'note'}}, {tags:{difficulty:42}},
    {nutrition:{calories:[]}}, {rating:{count:-1}}, {link:'javascript:alert(1)'},
  ]) assert.equal(await h.context.validRecipes(response({...recipe,...malformed})),false,JSON.stringify(malformed));
  const catalog=JSON.parse(await fs.readFile(new URL('../data/recipes.json',import.meta.url),'utf8'));
  assert.equal(await h.context.validRecipes(new Response(JSON.stringify(catalog),{headers:{'content-type':'application/json'}})),true);
});
test('recipe validation rejects duplicate IDs and malformed content',async()=>{
  const h=harness();
  assert.equal(await h.context.validRecipes(new Response('[{"id":"chili","title":"Chili"},{"id":"chili","title":"Duplicate"}]',{headers:{'content-type':'application/json'}})),false);
  assert.equal(await h.context.validRecipes(new Response('[]',{headers:{'content-type':'application/json'}})),false);
  assert.equal(await h.context.validRecipes(new Response('[{"id":"chili","title":"Chili"}]',{headers:{'content-type':'application/json'}})),false);
});
test('old tabs retain their release assets and unknown clients prevent cleanup',async()=>{
  const h=harness();const old='b'.repeat(24),unused='c'.repeat(24);
  for(const name of [`${prefix}shell-${release}`,`${prefix}shell-${old}`,`${prefix}shell-${unused}`,'unrelated-cache'])await h.caches.open(name);
  h.clients.push({id:'old-tab'},{id:'new-tab'});
  await h.context.cleanupUnusedShells();assert.deepEqual(h.deleted,[]);
  vm.runInContext(`clientReleases.set('old-tab','${old}');clientReleases.set('new-tab','${release}');`,h.context);
  await h.context.cleanupUnusedShells();assert.deepEqual(h.deleted,[`${prefix}shell-${unused}`]);
  const oldCache=await h.caches.open(`${prefix}shell-${old}`);await oldCache.put(`${scope}assets/old-only.js`,new Response('old chunk'));
  assert.equal(await(await h.context.shellResponse(new Request(`${scope}assets/old-only.js`),'old-tab')).text(),'old chunk');
});
test('shell requests cannot replace cached release bytes with network content',async()=>{
  let fetches=0;const h=harness(async()=>{fetches++;return new Response('new incompatible app');});
  const cache=await h.caches.open(`${prefix}shell-${release}`);await cache.put(`${scope}assets/app-hash.js`,new Response('old complete app'));
  assert.equal(await(await h.context.shellResponse(new Request(`${scope}assets/app-hash.js?x=1`),'tab')).text(),'old complete app');assert.equal(fetches,0);
});

const target=input=>typeof input==='string'?input:input.url;
function dispatch(h,type,init){
  const waits=[];let responded;
  h.listeners.get(type)({...init,respondWith(promise){responded=promise;},waitUntil(promise){waits.push(promise);}});
  return{response:()=>responded,settled:async()=>{await responded;await Promise.all(waits);}};
}
const navigate=(h,url)=>dispatch(h,'fetch',{request:{method:'GET',url,mode:'navigate'},clientId:''});
async function deleteEveryCache(h){for(const name of await h.caches.keys())await h.caches.delete(name);}

test('a deleted offline copy loads pages from the network and restores the verified shell',async()=>{
  const requests=[];
  const h=harness(async input=>{const url=target(input);requests.push(url);if(url.endsWith('recipes.json'))return recipes();if(url.endsWith('.js'))return new Response('complete app');return new Response('network page',{status:404});});
  await h.context.installRelease();
  // Filtering software that injects code into service workers deletes every cache but its own.
  await deleteEveryCache(h);
  const first=navigate(h,`${scope}chicken-fried-steak`),second=navigate(h,`${scope}`);
  const page=await first.response();
  assert.equal(page.status,404);assert.equal(await page.text(),'network page');
  await first.settled();await second.settled();
  assert.equal(requests.filter(url=>url.endsWith('app-hash.js')).length,2,'Concurrent navigations share one repair.');
  const shell=await h.caches.open(`${prefix}shell-${release}`);
  assert.equal(await(await shell.match(`${scope}index.html`)).text(),'complete shell');
  assert.equal(await(await shell.match(`${scope}assets/app-hash.js`)).text(),'complete app');
  const cached=navigate(h,`${scope}`);
  assert.equal(await(await cached.response()).text(),'complete shell');
  assert.equal(requests.filter(url=>!url.endsWith('app-hash.js')&&!url.endsWith('recipes.json')).length,2);
});
test('a different deployment on the network is shown but never cached as this release',async()=>{
  const h=harness(async input=>new Response(target(input).endsWith('.js')?'newer app':'newer page'));
  const visit=navigate(h,`${scope}`);
  assert.equal(await(await visit.response()).text(),'newer page');
  await visit.settled();
  const shell=await h.caches.open(`${prefix}shell-${release}`);
  assert.equal(await shell.match(`${scope}index.html`),undefined);
  assert.equal(await shell.match(`${scope}assets/app-hash.js`),undefined);
});
test('another deployment on the network costs the repair one small request',async()=>{
  const requests=[];const info='{"release":"aaaaaaaaaaaaaaaaaaaaaaaa"}';
  const withInfo={...config,shell:[...config.shell,{path:'build-info.json',sha256:sha256(info)}]};
  const h=harness(async input=>{const url=target(input);requests.push(url);return new Response(url.endsWith('build-info.json')?'{"release":"bbbbbbbbbbbbbbbbbbbbbbbb"}':'newer page');},withInfo);
  const visit=navigate(h,`${scope}`);await visit.settled();
  assert.deepEqual(requests.filter(url=>!url.endsWith('recipes.json')).sort(),[`${scope}`,`${scope}build-info.json`]);
  const same=harness(async input=>{const url=target(input);return new Response(url.endsWith('build-info.json')?info:url.endsWith('.js')?'complete app':'network page');},withInfo);
  await navigate(same,`${scope}`).settled();
  assert.equal(await(await(await same.caches.open(`${prefix}shell-${release}`)).match(`${scope}build-info.json`)).text(),info);
});
test('a client report restores a deleted shell and recipes before the next offline visit',async()=>{
  const h=harness();
  const report=dispatch(h,'message',{data:{type:'CLIENT_RELEASE',release},source:{id:'tab'}});
  await report.settled();
  const shell=await h.caches.open(`${prefix}shell-${release}`);
  assert.equal(await(await shell.match(`${scope}index.html`)).text(),'complete shell');
  assert.equal(await(await shell.match(`${scope}assets/app-hash.js`)).text(),'complete app');
  const data=await h.caches.open(`${prefix}recipes-schema1`);
  assert.equal((await(await data.match(`${scope}data/recipes.json`)).json())[0].id,'chili');
});
test('repair never stores an invalid recipe collection',async()=>{
  const h=harness(async input=>target(input).endsWith('recipes.json')?new Response('<html>portal</html>',{headers:{'content-type':'text/html'}}):new Response(target(input).endsWith('.js')?'complete app':'complete shell'));
  await dispatch(h,'message',{data:{type:'CLIENT_RELEASE',release},source:{id:'tab'}}).settled();
  assert.equal(await(await h.caches.open(`${prefix}recipes-schema1`)).match(`${scope}data/recipes.json`),undefined);
  assert.equal(await(await(await h.caches.open(`${prefix}shell-${release}`)).match(`${scope}index.html`)).text(),'complete shell');
});
test('a client report during activation checks the shell after activation ends',async()=>{
  const h=harness();const changes=[];
  h.context.self.serviceWorker={state:'activating',addEventListener(type,listener){if(type==='statechange')changes.push(listener);}};
  await h.context.installRelease();
  const report=dispatch(h,'message',{data:{type:'CLIENT_RELEASE',release},source:{id:'tab'}});
  await new Promise(resolve=>setTimeout(resolve,0));
  // Injected code deletes caches inside its own activate handler, after the report.
  await deleteEveryCache(h);
  h.context.self.serviceWorker.state='activated';changes.forEach(listener=>listener());
  await report.settled();
  const shell=await h.caches.open(`${prefix}shell-${release}`);
  assert.equal(await(await shell.match(`${scope}index.html`)).text(),'complete shell');
});
test('shell assets use the network only when no cached shell holds them',async()=>{
  const online=harness(async()=>new Response('network chunk'));
  assert.equal(await(await online.context.shellResponse(new Request(`${scope}assets/next-hash.js`),'tab')).text(),'network chunk');
  const offline=harness(async()=>{throw new TypeError('offline');});
  assert.equal((await offline.context.shellResponse(new Request(`${scope}assets/next-hash.js`),'tab')).status,503);
});

test('the active worker never prunes a newer installing or waiting release',async()=>{
  for(const phase of ['installing','waiting']){
    const h=harness();const next='d'.repeat(24);
    h.registration[phase]={state:phase};
    await h.caches.open(`${prefix}shell-${next}`);
    h.clients.push({id:'tab'});vm.runInContext(`clientReleases.set('tab','${release}');`,h.context);
    await h.context.cleanupUnusedShells();assert.deepEqual(h.deleted,[]);
  }
});
