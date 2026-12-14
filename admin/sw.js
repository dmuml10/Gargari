self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/'))) return;

  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="ka">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#fff9ed">
<title>ადმინისტრირება · ბაბუს გარგარი</title>
<style>
  body { margin: 3rem auto; padding: 0 1rem; max-width: 28rem; font: 1rem/1.6 system-ui, sans-serif; background: #fff9ed; color: #25352a; }
  a { color: #285141; }
</style>
<main>
  <h1>კავშირი ვერ დამყარდა</h1>
  <p>ღონისძიებების სამართავად შეამოწმეთ ინტერნეტთან კავშირი.</p>
  <a href="/admin">ხელახლა ცდა</a>
</main>
</html>`, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  })));
});
