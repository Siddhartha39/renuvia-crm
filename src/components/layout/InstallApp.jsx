import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Download, CheckCircle2, X } from 'lucide-react';

// The install event can arrive before login or while the mobile drawer is closed.
const display = window.matchMedia('(display-mode: standalone)');
let promptEvent;
let installed = display.matches || navigator.standalone === true;
const listeners = new Set();
function notify() {
  listeners.forEach(fn => fn());
}
function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event;
  installed = false;
  notify();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  promptEvent = null;
  notify();
});
display.addEventListener('change', () => {
  installed = display.matches;
  notify();
});

function instructions() {
  if (!window.isSecureContext) return 'Open the secure HTTPS version of Renuvia CRM to install it.';
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
    return 'Open this site in Safari. Tap Share, choose Add to Home Screen, then tap Add.';
  if (/Android/.test(navigator.userAgent))
    return 'Open this site in Chrome. Tap ⋮ and choose Install app or Add to Home screen.';
  return 'In Chrome or Edge, use the install icon in the address bar or the browser’s Apps menu. In Safari on Mac, choose File → Add to Dock. If already installed, open Renuvia CRM from your apps.';
}

export function InstallApp({ expanded = true }) {
  const state = useSyncExternalStore(subscribe, () => installed ? 'installed' : promptEvent ? 'ready' : 'manual');
  const [busy, setBusy] = useState(false);
  const dialog = useRef(null);
  const label = state === 'installed' ? 'App installed' : 'Install App';
  const Icon = installed ? CheckCircle2 : Download;
  useEffect(() => {
    if (state === 'installed') dialog.current.close();
  }, [state]);

  async function install() {
    if (!promptEvent) return dialog.current.showModal();
    const event = promptEvent;
    promptEvent = null;
    notify();
    setBusy(true);
    try {
      await event.prompt();
      await event.userChoice;
    } catch {
      dialog.current?.showModal();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" aria-label={label} title={label} disabled={installed || busy} onClick={install}
        className={`flex min-h-11 items-center gap-2.5 rounded-2xl text-sm font-bold text-accent shadow-neu-flat-sm hover:shadow-neu-pressed-sm focus-visible:ring-2 focus-visible:ring-accent ${expanded ? 'px-3 w-full' : 'w-11 mx-auto justify-center'}`}>
        <Icon size={19} aria-hidden="true" />
        {expanded && label}
      </button>
      <dialog ref={dialog} aria-label="Install Renuvia CRM" className="m-auto rounded-3xl w-[min(90vw,24rem)] p-6 bg-background text-foreground shadow-xl backdrop:bg-black/50">
        <button type="button" aria-label="Close" className="float-right p-2" onClick={() => dialog.current.close()}><X size={20} /></button>
        <img src="/icon-192.png" width="56" height="56" className="rounded-2xl shadow-sm" alt="" />
        <h2 className="font-display text-xl font-bold mt-4">Install Renuvia CRM</h2>
        <p className="my-3 text-sm leading-6">{instructions()}</p>
        <p className="text-xs leading-5 text-muted">Use your existing account. The app and website share live CRM data. An internet connection is required.</p>
      </dialog>
    </>
  );
}
