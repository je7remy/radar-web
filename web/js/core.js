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
  mute: 'M9 5.7A6 6 0 0 1 18 11v4M6 9.5V16l-1.5 2H17M10 21h4M4 4l16 16', bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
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
  warn: 'M12 4l9 16H3zM12 10v4M12 17v.01', exit: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9',
  text: 'M4 6h16M4 11h16M4 16h10', file: 'M6 3h8l4 4v14H6zM14 3v4h4M12 17v-6M9.5 13.5L12 11l2.5 2.5', filter: 'M4 6h16M7 12h10M10 18h4', install: 'M12 4v10M8 10.5l4 4 4-4M5 19h14',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8v.01', chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4', spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z', code: 'M9 7l-5 5 5 5M15 7l5 5-5 5', cpu: 'M3 5h18v11H3zM9 20h6M12 16v4', phone: 'M7 3h10v18H7zM11 18h2',
  atom: 'M12 12v.01M12 8c5 0 9 1.8 9 4s-4 4-9 4-9-1.8-9-4 4-4 9-4zM8.5 14c-2.5-4.3-3-8.6-1-9.8s5.5 1.5 8 5.8 3 8.6 1 9.8-5.5-1.5-8-5.8z', cap: 'M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5',
  news: 'M4 5h13v14H4zM17 9h3v10h-3M7 9h7M7 12h7M7 15h4', flag: 'M6 21V4h12l-3 4 3 4H6', coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM14.5 9c-1-1.5-5-1.3-5 .8 0 2.3 5 1.7 5 4.2 0 2.3-4 2.5-5.2.7M12 6.5v11',
  game: 'M7 8h10c3 0 4 3 4 6s-2.5 4-4 2l-1.5-2h-7L7 16c-1.5 2-4 1-4-2s1-6 4-6zM8 11v.01M16 11v.01', star: 'M12 4l2.5 5.2 5.5.8-4 4 1 5.5-5-2.7-5 2.7 1-5.5-4-4 5.5-.8z', film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4',
  eye: 'M2.5 12C5 7.5 8.5 6 12 6s7 1.5 9.5 6c-2.5 4.5-6 6-9.5 6s-7-1.5-9.5-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', note: 'M9 18V5l10-2v13M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  ball: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8l4 3-1.5 4.5h-5L8 11zM12 3v5M16 11l4.5-1.5M14.5 15.5l2.5 4M9.5 15.5l-2.5 4M8 11L3.5 9.5', car: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 19v-3M17 19v-3',
  rocket: 'M12 3c4 3 5 7 4 12H8C7 10 8 6 12 3zM8 12l-3 4 3 1M16 12l3 4-3 1M10 19h4M12 9v.01', people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-7 12-7 12 0M16 5.5a3 3 0 0 1 0 5.5M17.5 14c2.3.6 3.5 2.3 3.5 5', dots: 'M6 12v.01M12 12v.01M18 12v.01',
  candle: 'M12 3v18M7 8h10', moon: 'M19 14.5A8 8 0 0 1 9.5 5 8 8 0 1 0 19 14.5z', book: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14', heart: 'M12 20C5 15 3 12 3 9a4.5 4.5 0 0 1 9-1.5A4.5 4.5 0 0 1 21 9c0 3-2 6-9 11z',
  pan: 'M5 10h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM3 10h18M9 6V4M12 6V4M15 6V4', plane: 'M3 13l18-8-6 16-3-7z', brush: 'M20 4L10 14M10 14c-4 0-3 4-6 5 4 2 9 0 8-3z', leaf: 'M5 19C4 9 11 4 20 4c0 9-5 16-15 15zM5 19L14 10', case: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', shirt: 'M8 4l4 2 4-2 5 4-3 3v9H6v-9L3 8z', close: 'M6 6l12 12M18 6L6 18',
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
/** Consulta al navegador que puede fallar o no responder nunca (modo privado, push desactivado): la pantalla no espera por ella. */
export const soon = (promise, ms = 3000) => Promise.race([promise, new Promise((r) => { setTimeout(r, ms, null); })]).catch(() => null);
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
