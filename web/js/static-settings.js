// Configuración de la versión de GitHub Pages.
import { api, closeDialog, confirmDialog, dialog, download, html, icon, plural, state, toast, when } from './core.js';
import { displayFields, quietFields } from './settings.js';
import { REPO, addPending, backup, preferences, restore } from './static.js';
import { choice, setting } from './ui.js';

const b64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Crea claves propias para este dispositivo y devuelve la línea que se guarda como secreto. */
async function prepare() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('El navegador tiene bloqueadas las notificaciones de esta página.');
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const vapid = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d;
  const reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  let sub;
  try {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await crypto.subtle.exportKey('raw', pair.publicKey) });
  } catch { throw new Error('El navegador no pudo conectar con su servicio de avisos.'); }
  return JSON.stringify({ vapid, endpoint: sub.endpoint, keys: { p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')) } });
}

// --- Cambios en la lista de canales ---
// La página no guarda claves: abre una petición ya escrita en GitHub y la tarea programada la atiende.
const requestUrl = (title, lines) => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title: `RADAR: ${title}`, body: lines.join('\n') })}`;

function request(title, lines, label) {
  window.open(requestUrl(title, lines), '_blank', 'noopener');
  addPending(label);
  toast('Pulsa «Create» en la pestaña de GitHub para confirmar', { label: 'Entendido', run() {}, time: 12000 });
}

const CHANNEL = /^(?:UC[\w-]{22}|@[^\s/]+|(?:https?:\/\/)?(?:www\.|m\.|mobile\.)?(?:youtube|rumble|x|twitter)\.com\/\S+)$/i;

export function staticAdd(done) {
  const el = dialog(html`<form id="add"><div class="row between"><h2>Agregar canales</h2><button type="button" class="act" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <label class="field block"><span>Enlaces de YouTube, Rumble o X, uno por línea</span>
      <textarea name="urls" rows="4" required spellcheck="false" autocapitalize="off" placeholder="https://www.youtube.com/@canal" autofocus></textarea></label>
    <label class="field block" id="feed" hidden><span>Feed RSS propio (opcional)</span><input name="feed" type="url" placeholder="https://…">
      <small class="muted">Para un solo canal de Rumble o X, por ejemplo de RSS.app. Quedará visible en el repositorio: no uses uno que lleve una clave.</small></label>
    <p class="error" role="alert"></p>
    <p class="muted">Se abrirá GitHub con la petición escrita. Pulsa «Create» y el canal aparecerá en uno o dos minutos.</p>
    <div class="row end"><button class="btn primary" type="submit">Continuar en GitHub</button></div></form>`);
  const form = el.querySelector('#add'), feed = el.querySelector('#feed'), error = el.querySelector('.error');
  const urls = () => form.urls.value.split(/\s+/).filter(Boolean);
  el.querySelector('[data-close]').onclick = closeDialog;
  form.urls.oninput = () => { error.textContent = ''; feed.hidden = urls().length !== 1 || !/(rumble|\bx|twitter)\.com/i.test(form.urls.value); };
  form.onsubmit = (e) => {
    e.preventDefault();
    const list = urls(), bad = list.find((u) => !CHANNEL.test(u));
    if (bad) { error.textContent = `No reconozco «${bad}». Pega el enlace completo del canal.`; return; }
    if (list.length > 30) { error.textContent = 'Agrega como máximo 30 a la vez.'; return; }
    const extra = feed.hidden ? '' : form.feed.value.trim();
    request('agregar canales', list.map((u) => `agregar ${u}${extra && ` ${extra}`}`), list.map((u) => u.replace(/^https?:\/\/(www\.)?/, '')).join(', '));
    closeDialog();
    done();
  };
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

const quiet = () => { const p = preferences(); return { start: p.quiet_start, end: p.quiet_end, tz: p.timezone }; };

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
export const checkNews = async () => { if (supported && Notification.permission === 'granted') await ask('avisos-ver'); };

export async function staticSettings(root) {
  const o = state.overview, sub = supported && await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  const on = supported && Notification.permission === 'granted' && await ask('avisos-estado');
  const zones = Intl.supportedValuesOf?.('timeZone') || [state.tz];
  if (!zones.includes(state.tz)) zones.unshift(state.tz);
  const p = preferences();
  root.innerHTML = html`<header class="page-head"><h1>Configuración</h1></header><div class="settings">
    <section class="panel"><h2>Avisos</h2>
      <div class="setting"><span>Avisos de esta página<small>${!supported ? 'Este navegador no admite avisos. En iPhone y iPad, añade primero la página a la pantalla de inicio y ábrela desde ahí.'
    : 'Llegan mientras RADAR esté abierto, aunque sea en otra pestaña. Instalado como app en Chrome o Edge puede comprobarlo cerrado, pero el navegador decide cuándo y no lo garantiza.'}</small></span>
        <button class="btn ${!on && 'primary'}" id="simple" ${!supported && 'disabled'}>${on ? 'Desactivar' : 'Activar avisos'}</button></div>
      ${quietFields(p)}
      <h3>Avisos push, con todo cerrado</h3><p class="muted">Los envía GitHub en cuanto lee los canales. Hay que guardar una vez la dirección de este dispositivo como secreto. No aplican el horario silencioso.</p>
      <p class="muted">${sub ? 'Este dispositivo tiene una suscripción preparada. RADAR no puede comprobar desde aquí si el secreto está guardado.' : 'Este dispositivo no está preparado.'}</p>
      <div class="row"><button class="btn" id="prepare" ${!supported && 'disabled'}>${sub ? 'Preparar de nuevo' : 'Preparar este dispositivo'}</button>${sub && html`<button class="btn" id="off">Quitar</button>`}</div>
      <div id="secret" hidden><h3>1. Copia este texto</h3><p class="muted">Es privado. No lo pegues en ningún archivo ni chat.</p>
        <button class="btn" id="copy">Copiar</button>
        <h3>2. Guárdalo en GitHub</h3><p class="muted">Crea el secreto RADAR_PUSH y pega el texto como valor. Para otro dispositivo, añade su texto en una línea nueva.</p>
        <a class="btn" href="https://github.com/${REPO}/settings/secrets/actions/new" target="_blank" rel="noopener">${icon('open')}Abrir secretos del repositorio</a></div></section>
    <section class="panel" id="general"><h2>General</h2>
      ${setting('Zona horaria', '', choice('timezone', zones.map((z) => [z, z]), state.tz))}
      ${displayFields(p.display)}
      <h2>Estado</h2><ul class="checks"><li class="${!o.worker.alive && 'bad'}"><span>Última lectura de los canales</span><span>${when(o.worker.at)}</span></li>
        <li><span>Frecuencia</span><span>Cada 30 min; GitHub puede retrasarla</span></li></ul>
      <h2>Copia de seguridad</h2><p class="muted">Lo completado y lo guardado vive solo en este navegador. Exporta un archivo para llevarlo a otro, o a RADAR con servidor.</p>
      <div class="row"><button class="btn" id="export">Exportar</button><label class="btn">Importar<input type="file" id="import" accept="application/json,.json" class="sr"></label></div>
      <h2>Rumble y X</h2><p class="muted">No dejan que RADAR lea sus páginas, así que te recuerda cuándo toca revisarlos. La frecuencia se cambia dentro de cada canal, en Mis fuentes.</p>
      <a class="link" href="https://github.com/${REPO}/tree/main/buzon#readme" target="_blank" rel="noopener">Opción avanzada: conectar los avisos de Rumble por correo</a></section></div>`;
  const $ = (id) => root.querySelector(id);
  let line = '';
  $('#simple').onclick = async () => {
    try { await (on ? turnOff() : turnOn()); toast(on ? 'Avisos desactivados' : 'Avisos activados'); staticSettings(root); } catch (e) { toast(e.message); }
  };
  $('#prepare').onclick = async (e) => {
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = 'Conectando…';
    try { line = await prepare(); $('#secret').hidden = false; $('#prepare').textContent = 'Preparado'; } catch (err) { toast(err.message); $('#prepare').disabled = false; $('#prepare').textContent = 'Preparar este dispositivo'; }
  };
  $('#copy').onclick = () => navigator.clipboard.writeText(line).then(() => toast('Copiado'), () => toast('El navegador no permitió copiar'));
  if (sub) $('#off').onclick = async () => { await sub.unsubscribe(); toast('Este dispositivo ya no recibe avisos'); staticSettings(root); };
  root.onchange = async (e) => {
    const { name, value } = e.target, f = (n) => root.querySelector(`[name=${n}]`).value;
    if (e.target.id === 'import') {
      try { toast(plural(restore(JSON.parse(await e.target.files[0].text())), 'marca recuperada', 'marcas recuperadas')); } catch { toast('Ese archivo no es una copia de RADAR'); }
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
