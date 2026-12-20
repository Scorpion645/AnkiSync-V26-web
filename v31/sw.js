const prefix='ankisync-web31-',name=prefix+'3';
const root=self.registration.scope;
const shell=['./','index.html','app.webmanifest','192.png','512.png','engine.js?v=31.1','library.js?v=31.1'].map(s=>new URL(s,root).href);
const assets=['https://cdn.tailwindcss.com/','https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css','https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-solid-900.woff2','https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-regular-400.woff2','https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js','https://cdn.jsdelivr.net/npm/sql.js@1.15.1/dist/sql-wasm-inline.js','https://cdn.jsdelivr.net/npm/fzstd@0.1.1/umd/index.js'];
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(name);
 await c.addAll(shell.map(url=>new Request(url,{cache:'reload'})));
 const results=await Promise.allSettled(assets.map(async url=>{
  const signal=AbortSignal.timeout(25000);
  const r=await fetch(url,{credentials:'omit',cache:'reload',signal}).catch(err=>{
    if(url.endsWith('.woff2'))throw err;
    return fetch(url,{credentials:'omit',cache:'reload',mode:'no-cors',signal});
  });
  if(!r.ok&&r.type!=='opaque')throw Error('Offline dependency unavailable');
  await c.put(url,r);
 }));
 if(results[0].status!=='fulfilled')throw Error('Offline styles unavailable');
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==name)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const r=e.request;
 if(r.mode==='navigate'&&[root,root+'index.html'].includes(r.url.split('?')[0])){
   e.respondWith(fetch(r,{cache:'no-cache'}).catch(async()=> (await caches.open(name)).match(root)));
   return;
 }
 if(r.method!=='GET'||r.headers.has('Authorization')||(!shell.includes(r.url)&&!assets.includes(r.url)))return;
 e.respondWith(caches.open(name).then(async c=>await c.match(r.url,{ignoreVary:true})||fetch(r)));
});
