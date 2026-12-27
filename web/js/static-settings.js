// Configuración de la versión de GitHub Pages.
import { closeDialog, confirmDialog, dialog, html, icon, state, toast, when } from './core.js';
import { REPO, addPending, setTimezone } from './static.js';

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

export async function staticSettings(root) {
  const o = state.overview, sub = supported && await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  const zones = Intl.supportedValuesOf?.('timeZone') || [state.tz];
  if (!zones.includes(state.tz)) zones.unshift(state.tz);
  root.innerHTML = html`<header class="page-head"><h1>Configuración</h1></header><div class="settings">
    <section class="panel"><h2>Avisos en este dispositivo</h2>
      <p class="muted">${supported ? html`Esta página no tiene servidor, así que los avisos los envía GitHub. Hay que guardar una vez la dirección de este dispositivo como secreto del repositorio.`
    : 'Este navegador no admite avisos. En iPhone y iPad, añade primero la página a la pantalla de inicio y ábrela desde ahí.'}</p>
      <button class="btn primary" id="prepare" ${!supported && 'disabled'}>${sub ? 'Preparar de nuevo' : 'Preparar este dispositivo'}</button>
      <div id="secret" hidden><h3>1. Copia este texto</h3><p class="muted">Es privado. No lo pegues en ningún archivo ni chat.</p>
        <button class="btn" id="copy">Copiar</button>
        <h3>2. Guárdalo en GitHub</h3><p class="muted">Crea el secreto RADAR_PUSH y pega el texto como valor. Para otro dispositivo, añade su texto en una línea nueva.</p>
        <a class="btn" href="https://github.com/${REPO}/settings/secrets/actions/new" target="_blank" rel="noopener">${icon('open')}Abrir secretos del repositorio</a></div>
      ${sub && html`<button class="btn" id="off">Desactivar en este dispositivo</button>`}</section>
    <section class="panel"><h2>General</h2>
      <label class="setting"><span>Zona horaria</span><select id="tz">${zones.map((z) => html`<option ${z === state.tz && 'selected'}>${z}</option>`)}</select></label>
      <h2>Estado</h2><ul class="checks"><li class="${!o.worker.alive && 'bad'}"><span>Última lectura de los canales</span><span>${when(o.worker.at)}</span></li>
        <li><span>Frecuencia</span><span>Cada 30 min; GitHub puede retrasarla</span></li>
        <li><span>Lo visto y lo guardado</span><span>Solo en este navegador</span></li></ul>
      <h2>Conexiones</h2><p class="muted">Estas claves se guardan como secretos del repositorio. Nadie puede leerlas, ni siquiera desde esta página.</p>
      <div class="setting"><span>Rumble<small>Pide el token gratuito de Open RSS y guarda en RUMBLE_FEED_TEMPLATE la dirección con token que te den, cambiando c/Canal por {path}.</small></span><a class="btn small" href="https://openrss.org/feed/token" target="_blank" rel="noopener">Pedir token</a></div>
      <div class="setting"><span>X<small>Guarda en X_BEARER_TOKEN el token de tu cuenta de desarrollador. X cobra por cada publicación leída.</small></span><a class="btn small" href="https://console.x.com" target="_blank" rel="noopener">Abrir X</a></div>
      <a class="btn" href="https://github.com/${REPO}/settings/secrets/actions/new" target="_blank" rel="noopener">${icon('open')}Guardar un secreto</a></section></div>`;
  const $ = (id) => root.querySelector(id);
  let line = '';
  $('#prepare').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try { line = await prepare(); $('#secret').hidden = false; } catch (err) { toast(err.message); $('#prepare').disabled = false; }
  };
  $('#copy').onclick = () => navigator.clipboard.writeText(line).then(() => toast('Copiado'), () => toast('El navegador no permitió copiar'));
  if (sub) $('#off').onclick = async () => { await sub.unsubscribe(); toast('Este dispositivo ya no recibe avisos'); staticSettings(root); };
  $('#tz').onchange = (e) => { setTimezone(e.target.value); toast('Zona horaria guardada'); };
}
