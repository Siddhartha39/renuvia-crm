// Only handle navigations. Never cache private records, auth requests or API responses.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate' ||
      new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request, { cache: 'no-store' }).catch(() => new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Renuvia CRM · Offline</title>
    <style>body{display:grid;place-content:center;min-height:95vh;background:#e0e5ec;color:#213a37;font:1rem system-ui;text-align:center;padding:1rem}a{color:#06674c;font-weight:bold}</style>
    <main><h1>Renuvia CRM</h1><p>You're offline. Reconnect to access your workspace.</p>
    <a href="">Try again</a></main></html>`,
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )));
});
