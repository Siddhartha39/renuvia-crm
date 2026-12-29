import { toast } from 'sonner';

// Offer a reload when a new Vite entry is deployed. Never discard an open form.
export function watchRelease() {
  const selector = 'script[type="module"][src]';
  const current = document.querySelector(selector)?.getAttribute('src');
  let checking = false;
  async function check() {
    if (checking || document.hidden || !navigator.onLine || !current) return;
    checking = true;
    try {
      const response = await fetch('/index.html', { cache: 'no-store' });
      if (!response.ok) return;
      const html = new DOMParser().parseFromString(await response.text(), 'text/html');
      const next = html.querySelector(selector)?.getAttribute('src');
      if (next && next !== current) offerReload();
    } catch {
      // Retry on the next resume or reconnect.
    } finally {
      checking = false;
    }
  }
  function offerReload() {
    toast('Renuvia CRM has an update', {
      id: 'crm-release',
      description: 'Save your work before reloading.',
      duration: Infinity,
      action: { label: 'Reload', onClick: () => location.reload() },
    });
  }
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  setInterval(check, 15 * 60 * 1000);
}
