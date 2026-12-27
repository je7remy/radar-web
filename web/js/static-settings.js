// Configuración de la versión de GitHub Pages.
import { html, icon, state, toast, when } from './core.js';
import { REPO, setTimezone } from './static.js';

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
      <a class="btn" href="https://github.com/${REPO}/edit/main/fuentes.txt" target="_blank" rel="noopener">${icon('open')}Editar la lista de canales</a></section></div>`;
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
