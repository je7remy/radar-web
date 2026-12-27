// Configuración de la versión con servidor: avisos, dispositivos, historial y copia de seguridad.
import {
  PLATFORMS, api, dialog, closeDialog, download, html, icon, isStatic, plural, state, toast, when,
} from './core.js';
import { forget } from './organizer.js';
import * as push from './push.js';
import { staticSettings, xUsage } from './static-settings.js';
import { $, choice, dot, loading, onPills, pills, setting, toggle } from './ui.js';

const DELIVERY = { pending: 'En cola', sent: 'Entregado al servicio push', failed: 'No entregado' };

export const quietFields = (p) => html`<div class="setting"><span>Horario silencioso<small>Lo que llegue en esas horas se avisa junto al terminar. Dentro de RADAR aparece al momento.</small></span>
  <span class="hours"><label><span class="sr">Desde</span><input type="time" name="quiet_start" value="${p.quiet_start || ''}"></label><span>a</span><label><span class="sr">Hasta</span><input type="time" name="quiet_end" value="${p.quiet_end || ''}"></label></span></div>`;
export const displayFields = (d) => html`${setting('Pantalla al abrir', '', choice('start', [['', 'Inicio'], ['ultimos', 'Últimos videos'], ['notificaciones', 'Notificaciones']], d.start))}
  ${setting('Videos por canal', 'En Últimos videos.', choice('per_channel', [[5, '5'], [10, '10'], [20, '20']], d.per_channel))}`;

// El navegador ofrece instalar la app con este evento; hay que guardarlo hasta que el usuario lo pida.
let offer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; dispatchEvent(new Event('radar:install')); });
addEventListener('appinstalled', () => { offer = null; });
const IOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installPanel = () => {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return '';
  const help = IOS ? 'En Safari: botón Compartir, «Añadir a pantalla de inicio». En iPhone y iPad los avisos solo funcionan así, con iOS 16.4 o posterior.'
    : offer ? 'Se abre como una aplicación, con su icono.' : 'En el menú del navegador, elige «Instalar aplicación» o «Añadir a pantalla de inicio».';
  return html`<section class="panel"><h2>Instalar RADAR</h2><p class="muted">${help}</p>${offer && html`<button class="btn" data-act="install">${icon('install')}Instalar</button>`}</section>`;
};
export const install = async () => { const e = offer; offer = null; await e?.prompt(); };

function support(o) {
  if (!o.capabilities.push) return 'Faltan las claves VAPID en el servidor.';
  if (push.supported) return '';
  return /iPhone|iPad/.test(navigator.userAgent) ? 'En iPhone y iPad, añade primero RADAR a la pantalla de inicio desde el menú Compartir y ábrelo desde ahí.'
    : 'Este navegador no admite avisos push, o la página no se abrió por https.';
}

export async function settings(root) {
  if (isStatic) { await staticSettings(root); return; }
  if (!root.children.length) root.innerHTML = loading;
  const [data, sub] = await Promise.all([api('preferences'), push.current()]);
  const { preferences: p, devices, timezones } = data, o = state.overview;
  const mine = sub && devices.find((d) => d.endpoint === sub.endpoint);
  const here = Boolean(mine?.active), cant = support(o), lost = !here && push.wasEnabled();
  const service = (name, s, stopped) => html`<li class="${!s.alive && 'bad'}"><span>${name}</span><span>${s.alive ? `Activo, ${when(s.at)}` : stopped}</span></li>`;
  root.innerHTML = html`<header class="page-head"><h1>Configuración</h1></header><div class="settings">${installPanel()}
    <section class="panel"><h2>Dispositivos</h2>
      <div class="setting"><span>Este dispositivo<small class="${lost && 'bad'}">${cant || (here ? 'Recibe avisos aunque RADAR esté cerrado.' : lost ? 'Dejó de recibir avisos: hay que registrarlo otra vez.' : 'Todavía no recibe avisos.')}</small></span>
        <button class="btn ${!here && 'primary'}" id="device" ${cant && 'disabled'}>${here ? 'Desactivar' : lost ? 'Volver a registrar' : 'Activar avisos'}</button></div>
      ${devices.length > 0 && html`<ul class="devices">${devices.map((d) => html`<li><span><strong>${d.label}${d === mine && ' (este)'}</strong>
        <small class="${!d.active && 'bad'}">${d.active ? (d.last_ok_at ? `Último aviso entregado ${when(d.last_ok_at)}` : 'Registrado, sin avisos todavía') : `Necesita volver a registrarse. ${d.error || ''}`}${d.active && d.error && html`. <span class="bad">Último intento: ${d.error}</span>`}</small></span>
        <button class="act" data-device="${d.id}" aria-label="Quitar ${d.label}">${icon('trash')}</button></li>`)}</ul>
        <div class="row"><button class="btn" id="test" ${!devices.some((d) => d.active) && 'disabled'}>Enviar aviso de prueba</button><button class="btn" id="history">Historial de avisos</button></div>`}
    </section>
    <section class="panel" data-prefs><h2>Avisos</h2>
      ${setting('Enviar avisos', 'Apagado, las novedades solo aparecen dentro de RADAR.', toggle('push_enabled', p.push_enabled))}
      ${Object.entries(PLATFORMS).map(([k, n]) => setting(html`${dot(k)}Avisos de ${n}`, '', html`<input type="checkbox" class="switch" name="platform" value="${k}" ${!p.muted_platforms.includes(k) && 'checked'}>`))}
      ${setting('De qué fuentes', 'En «Solo las elegidas» manda el interruptor de cada fuente.', choice('push_mode', [['all', 'Todas'], ['selected', 'Solo las elegidas']], p.push_mode))}
      ${setting('Agrupar avisos', 'Con 4 o más a la vez, llega un solo resumen.', toggle('group_push', p.group_push))}
      ${quietFields(p)}
    </section>
    <section class="panel" data-prefs><h2>General</h2>
      ${setting('Zona horaria', 'Se usa en el calendario, los recordatorios y el horario silencioso.', choice('timezone', timezones.map((z) => [z, z]), p.timezone))}
      ${displayFields(p.display)}
    </section>
    <section class="panel"><h2>Estado</h2>
      <ul class="checks">${service('Supervisor', o.worker, 'Detenido: no se comprueba ningún canal')}${service('Notificador', o.notifier, 'Detenido: no se envían avisos')}
        <li class="${!o.capabilities.youtube_api && 'bad'}"><span>YouTube</span><span>${o.quota ? `${o.quota.used.toLocaleString('es-DO')} de ${o.quota.limit.toLocaleString('es-DO')} unidades hoy` : 'Solo RSS: falta YOUTUBE_API_KEY'}</span></li>${xUsage(o.x_usage)}</ul>
      <h2>Copia de seguridad</h2><p class="muted">Canales, categorías y seguimiento en un archivo. También admite el que exporta la versión de GitHub Pages.</p>
      <div class="row"><button class="btn" id="export">Exportar</button><label class="btn">Importar<input type="file" id="import" accept="application/json,.json" class="sr"></label></div>
      <button class="btn" data-act="logout">${icon('exit')}Cerrar sesión</button></section></div>`;

  const again = () => settings(root).catch((e) => toast(e.message));
  const attempt = (fn) => fn().catch((e) => toast(e.message));
  const field = (n) => $(`[name=${n}]`, root);
  const values = {
    platform: () => ({ muted_platforms: [...root.querySelectorAll('[name=platform]:not(:checked)')].map((x) => x.value) }),
    start: () => ({ display: { ...p.display, start: field('start').value, per_channel: Number(field('per_channel').value) } }),
  };
  values.per_channel = values.start;
  values.quiet_start = values.quiet_end = () => ({ quiet_start: field('quiet_start').value || null, quiet_end: field('quiet_end').value || null });
  root.querySelectorAll('[data-prefs]').forEach((box) => {
    box.onchange = (e) => attempt(async () => {
      const el = e.target, body = values[el.name]?.() || { [el.name]: el.type === 'checkbox' ? el.checked : el.value };
      const half = 'quiet_start' in body && Boolean(body.quiet_start) !== Boolean(body.quiet_end);
      if (half) return; // falta la otra hora
      const fresh = await api('preferences', { method: 'PATCH', body });
      state.tz = fresh.timezone;
      state.overview.display = p.display = fresh.display;
      toast('Cambios guardados');
    });
  });
  $('#device', root).onclick = (e) => {
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = here ? 'Desactivando…' : 'Conectando…'; // el servicio push puede tardar medio minuto
    attempt(async () => {
      if (here) { await push.disable(devices); return; }
      const { recovered } = await push.enable();
      if (recovered) toast(`Registrado. Van en camino ${plural(recovered, 'aviso perdido', 'avisos perdidos')}`);
    }).then(again);
  };
  root.querySelectorAll('[data-device]').forEach((b) => {
    b.onclick = () => attempt(() => api(`push/devices/${b.dataset.device}`, { method: 'DELETE' })).then(again);
  });
  if ($('#test', root)) {
    $('#test', root).onclick = () => attempt(async () => {
      await api('push/test', { method: 'POST' });
      toast(o.notifier.alive ? 'Aviso en cola; llega en unos segundos' : 'Aviso en cola, pero el notificador está detenido');
    });
    $('#history', root).onclick = () => deliveries();
  }
  $('#export', root).onclick = () => attempt(async () => download('radar-copia.json', await api('export')));
  $('#import', root).onchange = (e) => attempt(async () => {
    const file = e.target.files[0];
    if (!file) return;
    let body;
    try { body = JSON.parse(await file.text()); } catch { throw new Error('Ese archivo no es una copia de RADAR'); }
    const r = await api('import', { method: 'POST', body });
    forget();
    toast(`${plural(r.sources, 'canal agregado', 'canales agregados')}, ${plural(r.marked, 'marca recuperada', 'marcas recuperadas')}${r.sources && r.unknown ? '. Importa de nuevo en unos minutos para completar el seguimiento de los canales nuevos' : ''}`);
    dispatchEvent(new Event('radar:changed'));
  });
}

/** Historial de avisos enviados, en cola y fallidos. */
function deliveries() {
  const el = dialog(html`<div class="row between"><h2>Historial de avisos</h2><button class="act" id="close" aria-label="Cerrar">${icon('close')}</button></div>
    ${pills('Estado', [['', 'Todos'], ['sent', 'Entregados'], ['pending', 'En cola'], ['failed', 'Fallidos']], '')}<ul class="checks deliveries"></ul>`);
  el.classList.add('wide');
  el.addEventListener('close', () => el.classList.remove('wide'), { once: true });
  $('#close', el).onclick = closeDialog;
  const box = $('.deliveries', el);
  let status = '', items = [];
  const load = async (before) => {
    try {
      const data = await api(`deliveries?${new URLSearchParams({ ...(status && { status }), ...(before && { before }) })}`);
      items = before ? [...items, ...data.items] : data.items;
      box.innerHTML = html`${items.map((d) => html`<li><span><strong>${d.title}</strong><small>${d.body}</small></span>
        <span class="${d.status === 'failed' && 'bad'}">${DELIVERY[d.status]}${d.grouped && ', en un resumen'}<small>${d.device}, ${when(d.at)}${d.attempts > 1 && `, ${d.attempts} intentos`}${d.error && `. ${d.error}`}</small>
        ${d.can_retry && html`<button class="link" data-retry="${d.id}">Reintentar</button>`}</span></li>`)}${!items.length && html`<li><span class="muted">No hay avisos en este estado.</span></li>`}${data.next && html`<li><button class="btn small" id="older">Ver anteriores</button></li>`}`;
      if (data.next) $('#older', box).onclick = () => load(data.next);
    } catch (e) { toast(e.message); }
  };
  const pick = $('.pills', el);
  onPills(pick, (v) => { status = v; load(); });
  box.onclick = async (e) => {
    const b = e.target.closest('[data-retry]');
    if (!b) return;
    try { await api(`deliveries/${b.dataset.retry}/retry`, { method: 'POST' }); toast('De nuevo en cola'); load(); } catch (err) { toast(err.message); }
  };
  load();
}
