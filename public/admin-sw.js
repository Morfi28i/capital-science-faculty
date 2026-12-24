// Service worker of the installed dashboard (scope /admin). It stores nothing from the site: pages, code and
// admin data always come from the network, and only a "no connection" page is shown when that fails.
const OFFLINE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>مفيش نت · Capital Science</title><style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:light-dark(#f6f4ec,#0f1612);color:light-dark(#17241c,#e8eee5);font:16px/1.7 system-ui,sans-serif;text-align:center}
h1{margin:0 0 6px;font-size:24px}p{margin:0 0 20px;color:light-dark(#5c665f,#96a394)}
button{min-height:48px;padding:0 28px;border:0;border-radius:99px;background:light-dark(#1d4632,#9fd6b0);color:light-dark(#fffdf8,#0d1611);font:600 16px system-ui,sans-serif;cursor:pointer}
</style></head><body><main><h1>مفيش نت دلوقتي</h1><p>الداشبورد محتاجة نت عشان تفتح. هترجع لوحدها أول ما النت يرجع.</p><button type="button">جرّب تاني</button></main><script>
document.querySelector('button').onclick=()=>location.reload();addEventListener('online',()=>location.reload());
// The online event is not reliable everywhere, so also try the site itself every few seconds.
setInterval(()=>fetch('/admin.webmanifest',{cache:'no-store'}).then((r)=>r.ok&&location.reload()).catch(()=>{}),5000);
</script></body></html>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    ),
  );
});
