// Arranque, sesión, navegación y refresco.
import { addSources } from './add.js';
import { categories } from './categories.js';
import { api, html, icon, isStatic, logo, state, toast, when } from './core.js';
import { home } from './home.js';
import { latest } from './latest.js';
import { all, notifications, saved } from './lists.js';
import * as push from './push.js';
import { install, settings } from './settings.js';
import { source, sources } from './sources.js';
import * as cloud from './cloud.js';
import { checkNews, tellNotices } from './static-settings.js';
import { askCompleted, play, publicationAction } from './ui.js';

const root = document.getElementById('root');
const NAV = [
  ['', 'home', 'Inicio'], ['ultimos', 'latest', 'Últimos videos', { short: 'Publicaciones' }], ['notificaciones', 'bell', 'Notificaciones', { count: 'pending', wide: true }], ['fuentes', 'sources', 'Mis fuentes', { short: 'Fuentes' }],
  ['categorias', 'tag', 'Categorías'], ['guardados', 'save', 'Guardados', { count: 'saved', wide: true }], ['configuracion', 'gear', 'Configuración'],
];
const SAME_TAB = { publicaciones: 'ultimos', guardados: 'ultimos', agregar: 'fuentes' }; // en el teléfono comparten pestaña
const ROUTES = {
  '': home, ultimos: latest, notificaciones: notifications, publicaciones: all, fuentes: sources,
  guardados: saved, configuracion: settings, categorias: categories, agregar: addSources,
};
let refresh = null, routeRun = 0;

function layout() {
  root.innerHTML = html`<nav class="side" aria-label="Principal"><a class="brand" href="#/" aria-label="RADAR, inicio">${logo()}<b>RADAR</b></a>
      <div class="nav">${NAV.map(([path, ic, label, { short, count, wide } = {}]) => html`<a href="#/${path}" data-nav="${path}" class="${wide && 'desk'}" title="${label}" aria-label="${short || label}">${icon(ic)}<span>${short ? html`<b class="wide">${label}</b><b class="slim">${short}</b>` : label}</span>${count && html`<em data-count="${count}" hidden></em>`}</a>`)}</div>
      <p class="worker" id="worker"></p></nav>
    <div class="shell"><header class="top"><a class="brand" href="#/" aria-label="RADAR, inicio">${logo()}</a>
      <form role="search" id="search">${icon('search')}<input type="search" name="q" aria-label="Buscar publicaciones" placeholder="Buscar publicaciones"></form>
      <button class="btn primary" data-act="add">${icon('plus')}<span>Agregar fuentes</span></button>
      <a class="act bell" href="#/notificaciones" aria-label="Notificaciones">${icon('bell')}<em data-count="pending" hidden></em></a></header>
      <p class="banner" id="banner" role="status" hidden></p><main id="main" tabindex="-1"></main></div>
      <button class="fab" id="fab" data-act="add" aria-label="Agregar fuentes">${icon('plus')}</button>`;
  document.getElementById('search').onsubmit = (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    if (q) location.hash = `#/publicaciones?q=${encodeURIComponent(q)}`;
  };
}

async function loadOverview() {
  const o = state.overview = await api('overview');
  state.tz = o.timezone;
  const counts = { pending: o.pending, saved: o.saved };
  document.querySelectorAll('[data-count]').forEach((el) => {
    const n = counts[el.dataset.count];
    el.hidden = !n;
    el.textContent = n > 99 ? '99+' : n;
  });
  document.title = o.pending ? `(${o.pending}) RADAR` : 'RADAR';
  if (o.pending) navigator.setAppBadge?.(o.pending).catch(() => {}); else navigator.clearAppBadge?.().catch(() => {});
  const w = document.getElementById('worker');
  if (w) {
    const ok = o.worker.alive && o.notifier.alive;
    w.className = `worker ${ok ? '' : 'bad'}`;
    w.innerHTML = html`<i class="pulse"></i><span>${ok ? (isStatic ? 'Canales leídos' : 'Supervisando') : o.worker.alive ? 'Notificador detenido' : isStatic ? 'Lectura atrasada' : 'Supervisor detenido'}<small>${o.worker.at ? when(o.worker.at) : 'nunca'}</small></span>`;
  }
}
const recount = () => loadOverview().catch(() => {});

async function route() {
  const main = document.getElementById('main');
  if (!main) return;
  const run = ++routeRun;
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, id] = path.split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => {
    a.classList.toggle('near', a.dataset.nav === SAME_TAB[name]);
    if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.getElementById('fab').hidden = name === 'agregar' || name === 'configuracion';
  const view = name === 'fuentes' && /^\d+$/.test(id || '') ? source : ROUTES[name] || home;
  // Cada visita pinta en un contenedor propio: una respuesta tardía no pisa la pantalla siguiente.
  const page = document.createElement('div');
  page.className = 'page';
  main.replaceChildren(page);
  if (name === 'configuracion') document.getElementById('banner').hidden = true;
  refresh = null;
  scrollTo(0, 0);
  try {
    const again = await view(page, id, new URLSearchParams(query));
    if (run === routeRun) refresh = typeof again === 'function' ? again : null;
  } catch (e) {
    page.innerHTML = html`<div class="empty"><p>${e.message}</p><button class="btn" data-act="reload">Reintentar</button></div>`;
  }
}

function login(session) {
  const first = session.needs_setup;
  root.innerHTML = html`<main class="login"><form><div class="brand">${logo()}<b>RADAR</b></div>
    <p class="muted">${first ? 'Crea tu cuenta. Solo habrá una en este servidor.' : 'Tus canales, sin algoritmo.'}</p>
    ${first && session.needs_code && html`<label class="field block"><span>Código de instalación</span><input name="code" required autocomplete="off"><small class="muted">Está en el archivo .env del servidor, en RADAR_SETUP_CODE.</small></label>`}
    <label class="field block"><span>Usuario</span><input name="username" required minlength="3" maxlength="60" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
    <label class="field block"><span>Contraseña${first && ' (10 caracteres o más)'}</span><input name="password" type="password" required minlength="${first ? 10 : 1}" autocomplete="${first ? 'new' : 'current'}-password"></label>
    <p class="error" role="alert"></p><button class="btn primary">${first ? 'Crear cuenta' : 'Entrar'}</button></form></main>`;
  const form = root.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector('.btn');
    button.disabled = true;
    try {
      const body = Object.fromEntries(new FormData(form));
      if (first) body.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      await api(first ? 'setup' : 'login', { method: 'POST', body });
      await start();
    } catch (err) {
      form.querySelector('.error').textContent = err.message;
      button.disabled = false;
    }
  };
}

async function start() {
  const mail = isStatic ? await cloud.fromEmail() : '';
  const session = await api('session');
  if (!session.authenticated) { login(session); return; }
  layout();
  await loadOverview();
  const { start: first } = state.overview.display, sent = new URLSearchParams(location.search);
  // Enlace recibido con «Compartir» desde otra aplicación (Android, con RADAR instalado).
  if (sent.has('url') || sent.has('text')) history.replaceState(null, '', `${location.pathname}#/agregar?${sent}`);
  if (!location.hash && first) history.replaceState(null, '', `#/${first}`);
  if (mail) state.mail = mail;
  await route();
  if (isStatic) checkNews().catch(() => {});
  if (isStatic && cloud.account().expired) {
    const banner = document.getElementById('banner');
    banner.hidden = false;
    banner.innerHTML = html`${icon('warn')}<span>Tu sesión terminó. Lo que marques se guardará aquí hasta que vuelvas a entrar.</span><a class="link" href="#/configuracion">Entrar</a>`;
  } else if (!await push.healthy().catch(() => true)) {
    const banner = document.getElementById('banner');
    banner.hidden = false;
    banner.innerHTML = html`${icon('warn')}<span>Este dispositivo dejó de recibir avisos.</span><a class="link" href="#/configuracion">Volver a registrarlo</a>`;
  }
}

function boot() {
  start().catch((e) => {
    root.innerHTML = html`<main class="login"><div class="empty"><p>${e.message}</p><button class="btn" data-act="boot">Reintentar</button></div></main>`;
  });
}

async function logout() {
  await push.current().then((s) => s?.unsubscribe()).catch(() => {}); // este equipo deja de recibir avisos
  await api('logout', { method: 'POST' });
  location.hash = '#/';
  boot();
}

// --- Eventos globales ---
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  // Con Ctrl, Mayús o el botón central se abre en YouTube, como cualquier enlace.
  if (act === 'visit' && !(e.ctrlKey || e.metaKey || e.shiftKey) && play(el, recount, () => refresh?.())) { e.preventDefault(); return; }
  try {
    if (act === 'boot') boot();
    else if (act === 'reload') route();
    else if (act === 'add') location.hash = '#/agregar';
    else if (act === 'install') await install();
    else if (act === 'logout') await logout();
    else await publicationAction(act, el, recount);
  } catch (err) { toast(err.message); }
});
document.addEventListener('auxclick', (e) => {
  const el = e.button === 1 && e.target.closest('[data-act="visit"]');
  if (el) publicationAction('visit', el, recount).catch(() => {});
});
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
addEventListener('hashchange', route);
addEventListener('radar:changed', recount);
addEventListener('pagehide', () => cloud.flush());
// Llegó algo de otro dispositivo: se repinta, salvo que haya un video o un diálogo abierto.
addEventListener('radar:synced', async () => {
  if (!document.getElementById('main') || !state.overview) return;
  tellNotices().catch(() => {});
  await recount();
  if (refresh && !document.getElementById('dialog').open) refresh();
});
addEventListener('radar:install', () => { if (location.hash === '#/configuracion') route(); });
addEventListener('radar:logout', () => { if (document.getElementById('main')) boot(); });

const fingerprint = () => {
  const o = state.overview;
  return JSON.stringify([o.pending, o.sources, o.week, o.today]);
};
async function update() {
  if (!document.hidden) cloud.sync().catch(() => {});
  if (isStatic) checkNews().catch(() => {}); // también con la pestaña en segundo plano
  if (document.hidden || !document.getElementById('main') || !state.overview) return;
  const before = fingerprint();
  try {
    await loadOverview();
    if (before !== fingerprint() && refresh && !document.getElementById('dialog').open) await refresh();
  } catch { /* se reintenta en el próximo ciclo */ }
}
setInterval(update, 60000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cloud.flush(); return; }
  askCompleted(() => refresh?.());
  update();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register(isStatic ? 'sw.js?static=1' : 'sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', update);
}
boot();
