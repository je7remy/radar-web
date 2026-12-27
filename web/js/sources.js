// Mis fuentes: lista, detalle y alta.
import {
  PLATFORMS, api, closeDialog, confirmDialog, dialog, html, icon, inFuture, isStatic, link, plural, state, toast, when,
} from './core.js';
import { changeReview, removeChannel, staticAdd } from './static-settings.js';
import { pendingChanges } from './static.js';
import {
  $, MODES, REVIEW_OPTIONS, avatar, choice, dot, every, failed, list, loading, modeBadge, onPills, pills, platformPills, setting, toggle,
} from './ui.js';

const checked = (s) => (s.last_check_at ? `Comprobado ${when(s.last_check_at)}` : 'Aún sin comprobar');
const status = (s) => (s.paused ? html`<span class="state">En pausa</span>`
  : s.error ? html`<span class="state bad">${icon('warn')}${s.error}</span>`
    : s.mode === 'reminder' ? html`<span class="state">${s.review_days ? `Te lo recuerda ${every(s.review_days)}` : 'Sin recordatorios'}</span>`
      : html`<span class="state">${checked(s)}${s.next_check_at && `, próxima ${inFuture(s.next_check_at)}`}</span>`);

export async function sources(root) {
  root.innerHTML = html`<header class="page-head"><h1>Mis fuentes</h1></header>
    <div class="filters">${pills('Plataforma', platformPills(), '')}<label class="field grow"><span class="sr">Buscar</span><input type="search" placeholder="Buscar en mis fuentes"></label></div>
    <div id="sources">${loading}</div>`;
  let rows = [], platform = '';
  const paint = () => {
    const q = $('input', root).value.trim().toLowerCase();
    const found = rows.filter((s) => (!platform || s.platform === platform) && s.name.toLowerCase().includes(q));
    const waiting = isStatic ? pendingChanges() : [];
    $('#sources', root).innerHTML = html`${waiting.length > 0 && html`<p class="note">${icon('refresh')}<span class="break">En camino: ${waiting.join(', ')}. Aparecerá aquí uno o dos minutos después de confirmar en GitHub.</span></p>`}${
      found.length ? html`<ul class="sources">${found.map((s) => {
        const verb = s.paused ? 'Reactivar' : 'Pausar';
        return html`<li class="${s.paused && 'paused'}">
          <a class="src-main" href="#/fuentes/${s.id}">${avatar(s)}<span><strong>${s.name}</strong><small>${dot(s.platform)}${PLATFORMS[s.platform]}${s.publications > 0 && `, ${plural(s.publications, 'publicación', 'publicaciones')}`}</small>${status(s)}</span></a>
          ${modeBadge(s)}${!isStatic && html`<button class="act" data-src="${s.id}" title="${verb}" aria-label="${verb} ${s.name}">${icon(s.paused ? 'play' : 'pause')}</button>`}</li>`;
      })}</ul>` : html`<div class="empty">${icon('sources')}<p>${rows.length ? 'Ninguna fuente coincide.' : 'Todavía no sigues ningún canal.'}</p>${!rows.length && html`<button class="btn primary" data-act="add">${icon('plus')}Agregar canal</button>`}</div>`}`;
  };
  const load = async () => {
    try { rows = await api('sources'); paint(); } catch (e) { $('#sources', root).innerHTML = failed(e); }
  };
  onPills(root, (v) => { platform = v; paint(); });
  $('input', root).oninput = paint;
  $('#sources', root).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-src]');
    if (!b) return;
    const s = rows.find((x) => x.id === Number(b.dataset.src));
    try {
      await api(`sources/${s.id}`, { method: 'PATCH', body: { paused: !s.paused } });
      toast(s.paused ? `${s.name} vuelve a estar vigilado` : `${s.name} en pausa`);
      load();
    } catch (err) { toast(err.message); }
  });
  await load();
  return load;
}

const MINUTES = [5, 10, 15, 30, 60, 180, 360, 720, 1440];
const span = (m) => (m < 60 ? `${m} min` : plural(m / 60, 'hora', 'horas'));

const METHODS = { api: 'API oficial', rss: 'RSS de respaldo', feed: 'feed' };

const head = (s, buttons) => html`<a class="link back" href="#/fuentes">${icon('left')}Mis fuentes</a>
  <header class="page-head src-head">${avatar(s)}<div><h1>${s.name}</h1><p class="meta">${dot(s.platform)}<a href="${link(s.url)}" target="_blank" rel="noopener">Abrir en ${PLATFORMS[s.platform]}</a>${modeBadge(s)}</p></div>${buttons}</header>
  ${s.error && !s.paused && html`<p class="note bad">${icon('warn')}<span>${s.error}. ${s.last_success_at ? `Se muestra lo leído hasta ${when(s.last_success_at)}` : 'Todavía no se ha podido leer'}${s.next_check_at && `; se reintenta ${inFuture(s.next_check_at)}`}.</span></p>`}`;
const history = (root, s) => list($('#list', root), () => ({ view: 'all', source_id: s.id }),
  () => html`<div class="empty"><p>${s.mode === 'reminder' ? 'RADAR no puede leer este canal, así que aquí solo aparecen los recordatorios.' : 'Todavía no se ha leído ninguna publicación.'}</p></div>`)();

async function staticSource(root, s) {
  root.innerHTML = html`${head(s)}<div class="split"><section><h2>Publicaciones</h2><div class="list" id="list"></div></section>
    <section class="panel"><h2>Seguimiento</h2><p class="muted">${MODES[s.mode][1](s)} ${s.mode !== 'reminder' && `${checked(s)}.`}</p>
      ${s.mode === 'reminder' && setting('Recordarme que lo revise', 'El cambio se confirma en GitHub.', choice('review', REVIEW_OPTIONS, s.review_days))}
      <button class="btn danger" id="remove">${icon('trash')}Quitar canal</button></section></div>`;
  $('#remove', root).onclick = () => removeChannel(s);
  if (s.mode === 'reminder') $('[name=review]', root).onchange = (e) => changeReview(s, e.target.value);
  await history(root, s);
}

export async function source(root, id) {
  if (!root.children.length) root.innerHTML = loading;
  const [rows, checks, prefs] = await Promise.all([api('sources'), api(`sources/${id}/checks`), api('preferences')]);
  const s = rows.find((x) => x.id === Number(id));
  if (!s) throw new Error('Esa fuente ya no existe');
  if (isStatic) { await staticSource(root, s); return; }
  const selective = prefs.preferences.push_mode === 'selected', readable = s.mode !== 'reminder';
  root.innerHTML = html`${head(s, html`<div class="row">${readable && html`<button class="btn" id="check" ${s.paused && 'disabled'}>${icon('refresh')}Comprobar ahora</button>`}
      <button class="btn" id="pause">${icon(s.paused ? 'play' : 'pause')}${s.paused ? 'Reactivar' : 'Pausar'}</button></div>`)}
    <div class="split"><section><h2>Publicaciones</h2><div class="list" id="list"></div></section>
    <section class="panel"><h2>Seguimiento</h2><p class="muted">${MODES[s.mode][1](s)}</p>
      ${setting('Avisarme de este canal', selective ? '' : html`Ahora se avisa de todas las fuentes. Se cambia en <a href="#/configuracion">Configuración</a>.`, toggle('push', s.push || !selective, !selective))}
      ${readable ? setting('Frecuencia', 'Puede espaciarse para respetar los límites de la plataforma.', choice('interval', [['', `Normal (${span(s.default_interval)})`], ...MINUTES.filter((m) => m >= s.min_interval).map((m) => [m, `Cada ${span(m)}`])], s.interval || ''))
    : setting('Recordarme que lo revise', 'A partir de las 6 de la tarde.', choice('review', REVIEW_OPTIONS, s.review_days))}
      ${s.platform !== 'youtube' && html`<form id="feed" class="feed-form"><label class="field block"><span>Feed RSS o MRSS del canal</span><input name="feed" type="url" maxlength="1000" placeholder="https://…" value="${s.feed_url && !s.feed_url.startsWith('https://openrss.org/rumble.com/') ? s.feed_url : ''}"></label>
        <p class="muted">Del creador o de un servicio como RSS.app. Se prueba antes de guardarlo.</p><p class="error" role="alert"></p><button class="btn">Guardar feed</button></form>`}
      ${readable && html`<h2>Comprobaciones</h2><ul class="checks">${checks.map((c) => html`<li class="${!c.ok && 'bad'}"><span>${when(c.at)}</span><span>${c.ok ? html`${c.new ? plural(c.new, 'nueva', 'nuevas') : 'Sin novedades'}, por ${METHODS[c.method] || c.method}${c.message && html`. ${c.message}`}` : c.message}</span></li>`)}</ul>`}
      <button class="btn danger" id="delete">${icon('trash')}Eliminar fuente</button></section></div>`;
  const patch = async (body, message) => {
    try { await api(`sources/${id}`, { method: 'PATCH', body }); toast(message); return true; } catch (e) { toast(e.message); return false; }
  };
  const again = () => source(root, id).catch((e) => toast(e.message));
  const on = (name, fn) => { const el = $(`[name=${name}]`, root); if (el) el.onchange = (e) => fn(e.target); };
  on('push', (el) => patch({ push: el.checked }, el.checked ? 'Avisos activados' : 'Avisos desactivados'));
  on('interval', (el) => patch({ interval: Number(el.value) || null }, 'Frecuencia guardada'));
  on('review', async (el) => { if (await patch({ review_days: Number(el.value) }, 'Recordatorio guardado')) again(); });
  $('#pause', root).onclick = async () => { if (await patch({ paused: !s.paused }, s.paused ? 'Seguimiento reactivado' : 'Seguimiento en pausa')) again(); };
  if ($('#feed', root)) {
    $('#feed', root).onsubmit = async (e) => {
      e.preventDefault();
      const button = $('#feed button', root), error = $('#feed .error', root);
      button.disabled = true;
      error.textContent = '';
      try {
        const fresh = await api(`sources/${id}`, { method: 'PATCH', body: { feed_url: e.target.feed.value.trim() || null } });
        toast(fresh.mode === 'feed' ? 'El feed funciona. Se leerá en unos segundos' : 'Feed quitado');
        again();
      } catch (err) { error.textContent = err.message; button.disabled = false; }
    };
  }
  if ($('#check', root)) {
    $('#check', root).onclick = async (e) => {
      const button = e.currentTarget;
      try {
        await api(`sources/${id}/check`, { method: 'POST' });
        button.disabled = true;
        toast('Comprobación pedida; tarda unos segundos');
        setTimeout(() => { if (root.isConnected) again(); }, 20000);
      } catch (err) { toast(err.message); }
    };
  }
  $('#delete', root).onclick = async () => {
    if (!await confirmDialog({
      title: `¿Eliminar ${s.name}?`, action: 'Eliminar',
      text: `Se borrará también su historial (${plural(s.publications, 'publicación', 'publicaciones')}), incluido lo que hayas guardado o completado de este canal. No se puede deshacer.`,
    })) return;
    try {
      await api(`sources/${id}`, { method: 'DELETE' });
      toast(`${s.name} eliminado`);
      dispatchEvent(new Event('radar:changed'));
      location.hash = '#/fuentes';
    } catch (e) { toast(e.message); }
  };
  await history(root, s);
}

export function addDialog(done) {
  if (isStatic) { staticAdd(done); return; }
  const caps = state.overview.capabilities;
  const el = dialog(html`<form id="add"><div class="row between"><h2>Agregar canal</h2><button type="button" class="act" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <label class="field block"><span>${caps.youtube_api ? 'Enlace del canal, o un nombre para buscar en YouTube' : 'Enlace del canal'}</span>
      <input name="url" required minlength="2" maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="youtube.com/@canal" autofocus></label>
    <label class="field block" id="feed" hidden><span>Feed RSS propio (opcional)</span>
      <input name="feed" type="url" maxlength="1000" placeholder="https://…">
      <small class="muted">Rumble y X no dejan que un programa lea sus páginas. Con un feed (del creador o de un servicio como RSS.app) RADAR avisará de lo nuevo; sin él, te recordará revisar el canal.</small></label>
    <p class="error" role="alert"></p><ul class="results"></ul>
    <div class="row end"><button class="btn primary" type="submit">Agregar</button></div></form>`);
  const form = $('#add', el), submit = $('[type=submit]', el), error = $('.error', el), results = $('.results', el);
  const isLink = (v) => /[/@]|^UC[\w-]{22}$|\.com/.test(v.trim());
  form.url.oninput = () => {
    const v = form.url.value;
    $('#feed', el).hidden = !/(rumble|\bx|twitter)\.com/i.test(v);
    submit.textContent = caps.youtube_api && v.trim() && !isLink(v) ? 'Buscar' : 'Agregar';
  };
  $('[data-close]', el).onclick = closeDialog;
  const busy = async (fn) => {
    submit.disabled = true;
    error.textContent = '';
    try { await fn(); } catch (e) { error.textContent = e.message; } finally { submit.disabled = false; }
  };
  const add = (url, feed) => busy(async () => {
    const s = await api('sources', { method: 'POST', body: { url, feed_url: feed || null } });
    closeDialog();
    toast(s.error ? `${s.name} agregado, pero la primera lectura falló. Se reintentará.` : s.mode === 'reminder' ? `${s.name} agregado. RADAR te recordará revisarlo` : `Ya sigues a ${s.name}`);
    done();
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    const v = form.url.value.trim();
    if (!caps.youtube_api || isLink(v)) { add(v, $('#feed', el).hidden ? '' : form.feed.value.trim()); return; }
    busy(async () => {
      const found = await api(`sources/search?q=${encodeURIComponent(v)}`);
      results.innerHTML = html`${found.map((c) => html`<li>${avatar(c)}<span>${c.name}</span><button type="button" class="btn small" data-url="${c.url}">Agregar</button></li>`)}`;
      if (!found.length) error.textContent = 'YouTube no devolvió canales con ese nombre';
    });
  };
  results.onclick = (e) => { const b = e.target.closest('[data-url]'); if (b) add(b.dataset.url); };
}
