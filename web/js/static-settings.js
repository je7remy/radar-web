// Configuración de la versión de GitHub Pages.
import { PLATFORMS, api, confirmDialog, download, html, plural, soon, state, toast, when } from './core.js';
import { accountPanel, accountEvents, pushPanel, pushEvents } from './account.js';
import * as cloud from './cloud.js';
import * as push from './push.js';
import { displayFields, installPanel, quietFields } from './settings.js';
import { REPO, addPending, backup, mutedKeys, preferences, restore } from './static.js';
import { forget } from './organizer.js';
import { choice, setting } from './ui.js';

const supported = push.supported;

// --- Cambios en la lista de canales ---
// La página no guarda claves: abre una petición ya escrita en GitHub y la tarea programada la atiende.
const requestUrl = (title, lines) => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title: `RADAR: ${title}`, body: lines.join('\n') })}`;

function request(title, lines, label) {
  window.open(requestUrl(title, lines), '_blank', 'noopener');
  addPending(label);
  toast('Pulsa «Create» en la pestaña de GitHub para confirmar', { label: 'Entendido', run() {}, time: 12000 });
}

export async function removeChannel(s) {
  if (!await confirmDialog({ title: `¿Quitar ${s.name}?`, action: 'Continuar en GitHub', text: 'Se abrirá GitHub con la petición escrita. Pulsa «Create» para confirmarla.' })) return;
  request('quitar canal', [`quitar ${s.url}`], `quitar ${s.name}`);
}

export function changeReview(s, days) {
  request('cambiar recordatorio', [`revisar ${s.url} ${days}`], `recordatorio de ${s.name}`);
}

const ask = (type, value) => navigator.serviceWorker.ready.then((reg) => new Promise((resolve) => {
  const channel = new MessageChannel();
  channel.port1.onmessage = (e) => resolve(e.data);
  reg.active.postMessage({ type, value }, [channel.port2]);
}));

const quiet = () => { const p = preferences(); return { start: p.quiet_start, end: p.quiet_end, tz: p.timezone, muted: mutedKeys() }; };

async function turnOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('El navegador tiene bloqueadas las notificaciones de esta página. Permítelas en los permisos del sitio.');
  await ask('avisos-on', quiet());
  // Con la app instalada, Chrome y Edge permiten comprobar de vez en cuando aunque esté cerrada.
  const reg = await navigator.serviceWorker.ready;
  await reg.periodicSync?.register('radar', { minInterval: 3 * 36e5 }).catch(() => {});
}
async function turnOff() {
  await ask('avisos-off');
  await (await navigator.serviceWorker.ready).periodicSync?.unregister('radar').catch(() => {});
}
/** El service worker guarda su copia del horario y de los canales silenciados. */
export const tellNotices = async () => { if (supported && Notification.permission === 'granted') await ask('avisos-silencio', quiet()); };
export const checkNews = async () => { await tellNotices(); if (supported && Notification.permission === 'granted') await ask('avisos-ver'); };

/** Estado de Rumble y X en una línea. Con recordatorios no hay lecturas de las que informar. */
function connection(rows, platform) {
  const mine = rows.filter((s) => s.platform === platform), read = mine.filter((s) => s.mode !== 'reminder'), bad = read.filter((s) => s.error);
  if (!read.length) return '';
  const last = read.map((s) => s.last_success_at).filter(Boolean).sort().pop();
  const text = [bad.length && `${bad.length} de ${read.length} con error`, last ? `última lectura correcta ${when(last)}` : 'aún sin leer', read.length < mine.length && `${mine.length - read.length} con recordatorio`].filter(Boolean).join(', ');
  return html`<li class="${bad.length > 0 && 'bad'}"><span>${PLATFORMS[platform]}</span><span>${text[0].toUpperCase()}${text.slice(1)}</span></li>`;
}
export const xUsage = (u) => u && html`<li class="${u.posts >= u.limit - 4 && 'bad'}"><span>Gasto de X este mes</span><span>${u.posts} de ${u.limit} publicaciones, unos $${u.usd.toFixed(2)}</span></li>`;

export async function staticSettings(root) {
  const rows = await api('sources');
  const o = state.overview, [sub, { devices }] = await Promise.all([push.current().catch(() => null), api('preferences')]);
  const on = supported && Notification.permission === 'granted' && await soon(ask('avisos-estado'));
  const zones = Intl.supportedValuesOf?.('timeZone') || [state.tz];
  if (!zones.includes(state.tz)) zones.unshift(state.tz);
  const p = preferences();
  root.innerHTML = html`<header class="page-head"><h1>Configuración</h1></header><div class="settings">
    ${accountPanel()}${installPanel()}<section class="panel"><h2>Avisos</h2>
      <div class="setting"><span>Avisos de esta página<small>${!supported ? 'Este navegador no admite avisos. En iPhone y iPad, añade primero la página a la pantalla de inicio y ábrela desde ahí.'
    : 'Llegan mientras RADAR esté abierto, aunque sea en otra pestaña. Instalado como app en Chrome o Edge puede comprobarlo cerrado, pero el navegador decide cuándo y no lo garantiza.'}</small></span>
        <button class="btn ${!on && 'primary'}" id="simple" ${!supported && 'disabled'}>${on ? 'Desactivar' : 'Activar avisos'}</button></div>
      ${quietFields(p)}
      ${pushPanel(sub, devices)}</section>
    <section class="panel" id="general"><h2>General</h2>
      ${setting('Zona horaria', '', choice('timezone', zones.map((z) => [z, z]), state.tz))}
      ${displayFields(p.display)}
      <h2>Estado</h2><ul class="checks"><li class="${!o.worker.alive && 'bad'}"><span>Última lectura de los canales</span><span>${when(o.worker.at)}</span></li>
        <li><span>Frecuencia</span><span>YouTube avisa al publicar; respaldo cada 10 min</span></li>
        ${connection(rows, 'rumble')}${connection(rows, 'x')}${xUsage(o.x_usage)}</ul>
      <h2>Copia de seguridad</h2><p class="muted">${cloud.signedIn() ? 'Tu progreso ya está en tu cuenta. El archivo sirve de respaldo o para pasarlo a RADAR con servidor.' : 'Sin cuenta, lo completado, lo guardado y tus categorías viven solo en este navegador. Exporta un archivo para llevarlo a otro.'}</p>
      <div class="row"><button class="btn" id="export">Exportar</button><label class="btn">Importar<input type="file" id="import" accept="application/json,.json" class="sr"></label></div>
      <h2>Rumble y X</h2><p class="muted">No dejan que RADAR lea sus páginas, así que te recuerda revisarlos cuando la misma persona publica en YouTube o, si no la sigues ahí, cada día. Se cambia dentro de cada canal, en Mis fuentes.</p></section></div>`;
  const $ = (id) => root.querySelector(id);
  accountEvents(root, () => staticSettings(root));
  pushEvents(root, sub, devices, () => staticSettings(root));
  $('#simple').onclick = async () => {
    try { await (on ? turnOff() : turnOn()); toast(on ? 'Avisos desactivados' : 'Avisos activados'); staticSettings(root); } catch (e) { toast(e.message); }
  };
  root.onchange = async (e) => {
    const { name, value } = e.target, f = (n) => root.querySelector(`[name=${n}]`).value;
    if (e.target.id === 'import') {
      try { toast(plural(restore(JSON.parse(await e.target.files[0].text())), 'marca recuperada', 'marcas recuperadas')); forget(); } catch { toast('Ese archivo no es una copia de RADAR'); }
      return;
    }
    if (name.startsWith('quiet') && Boolean(f('quiet_start')) !== Boolean(f('quiet_end'))) return; // falta la otra hora
    const fresh = await api('preferences', { method: 'PATCH', body: name === 'timezone' ? { timezone: value }
      : name.startsWith('quiet') ? { quiet_start: f('quiet_start') || null, quiet_end: f('quiet_end') || null }
        : { display: { ...p.display, start: f('start'), per_channel: Number(f('per_channel')) } } });
    state.overview.display = p.display = fresh.display;
    if (on) await ask('avisos-silencio', quiet());
    toast('Cambios guardados');
  };
  $('#export').onclick = () => download('radar-copia.json', backup());
}
