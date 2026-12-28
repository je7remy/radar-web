// Suscripción de este navegador a los avisos push del servidor.
import { api, soon } from './core.js';

export const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const MEMORY = 'radar-push'; // última dirección registrada: permite saber si este dispositivo dejó de recibir avisos
const last = () => { try { return localStorage.getItem(MEMORY); } catch { return null; } };
const remember = (endpoint) => { try { if (endpoint) localStorage.setItem(MEMORY, endpoint); else localStorage.removeItem(MEMORY); } catch { /* sin almacenamiento */ } };
export const wasEnabled = () => Boolean(last());

const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (buffer, key) => buffer && new Uint8Array(buffer).every((b, i) => b === key[i]);

function label() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /OPR\//.test(ua) ? 'Opera'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const system = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows'
    : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return system ? `${browser} en ${system}` : browser;
}

export async function current() {
  if (!supported) return null;
  return soon(navigator.serviceWorker.getRegistration().then((reg) => reg?.pushManager.getSubscription() || null));
}

async function register(sub) {
  const { endpoint, keys } = sub.toJSON(), previous = last();
  const res = await api('push/devices', { method: 'POST', body: {
    endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, label: label(), ...(previous && previous !== endpoint && { replaces: previous }),
  } });
  remember(endpoint);
  return res;
}

export async function enable() {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('El navegador tiene bloqueadas las notificaciones de RADAR. Permítelas en los permisos del sitio.');
  }
  const key = bytes((await api('push/key')).key);
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Tras un rechazo o un cambio de claves, la suscripción vieja no sirve: se pide otra.
  if (sub && (!same(sub.options.applicationServerKey, key) || sub.endpoint === last())) { await sub.unsubscribe(); sub = null; }
  try {
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    throw new Error('El navegador no pudo conectar con su servicio de avisos. Inténtalo otra vez.');
  }
  return register(sub);
}

export async function disable(devices) {
  const sub = await current();
  remember(null);
  if (!sub) return;
  const mine = devices.find((d) => d.endpoint === sub.endpoint);
  if (mine) await api(`push/devices/${mine.id}`, { method: 'DELETE' });
  await sub.unsubscribe();
}

/** Al abrir RADAR: devuelve false si este dispositivo recibía avisos y dejó de hacerlo. */
export async function healthy() {
  if (!supported || !wasEnabled()) return true;
  if (Notification.permission !== 'granted') return false;
  const sub = await current().catch(() => null);
  if (!sub) return false;
  if (sub.endpoint !== last()) { await register(sub); return true; } // el navegador la renovó
  const { devices } = await api('preferences');
  return !devices || devices.some((d) => d.endpoint === sub.endpoint && d.active);
}
