// Suscripción de este navegador a los avisos push.
import { api } from './core.js';

export const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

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
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

function register(sub) {
  const { endpoint, keys } = sub.toJSON();
  return api('push/devices', { method: 'POST', body: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, label: label() } });
}

export async function enable() {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('El navegador tiene bloqueadas las notificaciones de RADAR. Permítelas en los permisos del sitio.');
  }
  const key = bytes((await api('push/key')).key);
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null; }
  try {
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    throw new Error('El navegador no pudo conectar con su servicio de avisos. Inténtalo otra vez.');
  }
  await register(sub);
}

export async function disable(devices) {
  const sub = await current();
  if (!sub) return;
  const mine = devices.find((d) => d.endpoint === sub.endpoint);
  if (mine) await api(`push/devices/${mine.id}`, { method: 'DELETE' });
  await sub.unsubscribe();
}

// El navegador puede renovar la suscripción por su cuenta: se registra de nuevo al abrir la app.
export async function sync() {
  const sub = await current().catch(() => null);
  if (sub) await register(sub).catch(() => {});
}
