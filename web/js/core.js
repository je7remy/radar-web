// Utilidades compartidas: peticiones, plantillas, fechas e iconos.
import { REPO, staticApi } from './static.js';

export const isStatic = Boolean(document.documentElement.dataset.repo);
export { REPO };
export const state = { overview: null, tz: undefined };

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body } = {}) {
  if (isStatic) return staticApi(path, { method, body });
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: { 'X-Radar': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError('No hay conexión con RADAR', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== 'login') dispatchEvent(new Event('radar:logout'));
    const detail = typeof data.detail === 'string' ? data.detail : 'Revisa los datos e inténtalo de nuevo';
    throw new ApiError(detail, res.status);
  }
  return data;
}

// html`...` escapa todo valor interpolado, salvo otro html`...`.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const render = (v) => {
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  if (v === null || v === undefined || v === false) return '';
  return String(v).replace(/[&<>"']/g, (c) => ESC[c]);
};
export const html = (parts, ...values) => new Safe(parts.reduce((out, p, i) => out + render(values[i - 1]) + p));
export const link = (url) => (/^https?:\/\//.test(url || '') ? url : '#');

export const PLATFORMS = { youtube: 'YouTube', rumble: 'Rumble', x: 'X' };

const PATHS = {
  home: 'M4 5h7v7H4zM15 5h5v4h-5zM15 13h5v6h-5zM4 16h7v3H4z',
  week: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  sources: 'M5 19a1 1 0 1 0 0-.01M4 12a8 8 0 0 1 8 8M4 5a15 15 0 0 1 15 15',
  latest: 'M4 7h16v12H4zM7 4h10M10 10.5v5l4-2.5z',
  save: 'M7 4h10v16l-5-4-5 4z',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4 4',
  plus: 'M12 5v14M5 12h14', left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6',
  done: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l3 3 5-6',
  check: 'M5 13l4 4L19 7', dot: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', open: 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5',
  pause: 'M9 6v12M15 6v12', play: 'M8 5l11 7-11 7z', refresh: 'M19 8a8 8 0 1 0 1 6M20 4v5h-5',
  warn: 'M12 4l9 16H3zM12 10v4M12 17v.01', exit: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9', close: 'M6 6l12 12M18 6L6 18',
};
export const icon = (name) => new Safe(
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`);
export const logo = () => new Safe(
  '<svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true"><path d="M6 26A20 20 0 0 1 26 6M6 26A12 12 0 0 1 18 14"/><circle cx="25" cy="25" r="3.5"/></svg>');

// --- Fechas, siempre en la zona horaria del usuario ---
const cache = new Map();
function fmt(options) {
  const key = state.tz + JSON.stringify(options);
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat('es-DO', { timeZone: state.tz, ...options }));
  return cache.get(key);
}
export const time = (iso) => fmt({ hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: state.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
export function when(iso) {
  if (!iso) return '';
  const date = new Date(iso), mins = Math.round((Date.now() - date) / 60000);
  if (mins < 1) return 'ahora mismo';
  if (mins < 60) return `hace ${mins} min`;
  const key = dayKey(date), today = dayKey(new Date());
  if (key === today) return `hoy, ${time(iso)}`;
  if (key === dayKey(new Date(Date.now() - 864e5))) return `ayer, ${time(iso)}`;
  const year = key.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' };
  return `${fmt({ day: 'numeric', month: 'short', ...year }).format(date)}, ${time(iso)}`;
}
export const full = (iso) => fmt({ dateStyle: 'full', timeStyle: 'short' }).format(new Date(iso));
export function inFuture(iso) {
  const mins = Math.ceil((new Date(iso) - Date.now()) / 60000);
  if (mins <= 0) return 'en unos segundos';
  return mins < 60 ? `en ${mins} min` : `en ${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}`;
}
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Mensajes y diálogos ---
let toastTimer;
/** `action` es { label, run }: un botón dentro del mensaje. */
export function toast(message, action) {
  const el = document.getElementById('toast');
  el.innerHTML = html`<span>${message}</span>${action && html`<button type="button">${action.label}</button>`}`;
  el.className = 'show';
  if (action) el.querySelector('button').onclick = () => { el.className = ''; action.run(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, action ? action.time || 7000 : 4000);
}

export function dialog(content) {
  const el = document.getElementById('dialog');
  el.innerHTML = content;
  if (!el.open) el.showModal();
  return el;
}
export const closeDialog = () => document.getElementById('dialog').close();

export function confirmDialog({ title, text, action }) {
  return new Promise((resolve) => {
    const el = dialog(html`<form method="dialog"><h2>${title}</h2><p class="muted">${text}</p>
      <div class="row end"><button class="btn" value="no">Cancelar</button>
      <button class="btn danger" value="yes">${action}</button></div></form>`);
    el.returnValue = '';
    el.addEventListener('close', () => resolve(el.returnValue === 'yes'), { once: true });
  });
}
