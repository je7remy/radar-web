// Mis fuentes: lista, detalle y alta.
import {
  PLATFORMS, api, confirmDialog, html, icon, inFuture, isStatic, link, plural, toast, when,
} from './core.js';
import { byName, catTag, forget, pickCategory, topics, why } from './organizer.js';
import { changeReview, removeChannel, tellNotices } from './static-settings.js';
import { lastRequest, pendingChanges } from './static.js';
import { members } from './topics.js';
import {
  $, MODES, REVIEW_OPTIONS, avatar, choice, dot, failed, list, loading, modeBadge, onPills, pills, platformPills, reminds, setting, toggle,
} from './ui.js';

const reviewChoice = (s) => (s.follows.length ? choice('review', [['1', 'Cuando publique en YouTube'], ['0', 'Nunca']], s.review_days ? 1 : 0) : choice('review', REVIEW_OPTIONS, s.review_days));
const checked = (s) => (s.last_check_at ? `Comprobado ${when(s.last_check_at)}` : 'Aún sin comprobar');
const status = (s) => (s.paused ? html`<span class="state">En pausa</span>`
  : s.error ? html`<span class="state bad">${icon('warn')}${s.error}</span>`
    : s.mode === 'reminder' ? html`<span class="state">${s.review_days ? `Te lo recuerda ${reminds(s)}` : 'Sin recordatorios'}</span>`
      : html`<span class="state">${checked(s)}${s.next_check_at && `, próxima ${inFuture(s.next_check_at)}`}</span>`);

/** Activa o silencia los avisos de unos canales. El canal sigue en RADAR igual que antes. */
async function setNotify(chosen, on, rows) {
  if (!isStatic) { // con servidor, elegir canales es una preferencia: al silenciar el primero se activa, con los demás encendidos
    const { preferences } = await api('preferences');
    if (preferences.push_mode === 'all') {
      if (on) return;
      for (const s of rows.filter((x) => !x.push)) await api(`sources/${s.id}`, { method: 'PATCH', body: { push: true } });
      await api('preferences', { method: 'PATCH', body: { push_mode: 'selected' } });
    }
  }
  for (const s of chosen) await api(`sources/${s.id}`, { method: 'PATCH', body: { push: on } });
  if (isStatic) tellNotices().catch(() => {});
  dispatchEvent(new Event('radar:changed'));
}
const told = (s, on) => (on ? `Te avisaremos de ${s.name}` : `Sin avisos de ${s.name}. Sus publicaciones siguen aquí`);

/** Qué pasó con la última petición hecha en GitHub, durante un día. */
function requestReport(last) {
  if (!last || Date.now() - new Date(last.at) > 864e5) return '';
  const of = (s) => last.results.filter((r) => r.status === s), added = of('added').length, had = of('already').length, bad = of('failed');
  const text = [added && plural(added, 'canal agregado', 'canales agregados'), had && `${had} ya ${had === 1 ? 'estaba' : 'estaban'}`, bad.length && plural(bad.length, 'no se pudo', 'no se pudieron')].filter(Boolean).join(', ');
  return !text ? '' : html`<details class="fold report"><summary>Tu última petición: ${text}<b>${when(last.at)}</b></summary><ul class="plain">${[...bad, ...last.results.filter((r) => r.status !== 'failed')].map((r) => html`<li><strong class="${r.status === 'failed' && 'bad'}">${r.text}</strong></li>`)}</ul></details>`;
}

const categoryPanel = (s, data) => { const me = data.sources.find((x) => x.id === s.id), r = data.org.result.get(me.key); return html`<div class="setting"><span>Categoría<small>${why(me, r)}</small></span><button class="btn small" id="category">${data.org.cats.get(r.main)?.name || 'Elegir'}</button></div>`; };

export async function sources(root) {
  root.innerHTML = html`<header class="page-head"><h1>Mis fuentes</h1></header><div id="news"></div>
    <div class="filters">${pills('Plataforma', platformPills(), '')}<label class="field"><span class="sr">Categoría</span><select id="cat"><option value="">Todas las categorías</option></select></label><label class="field grow"><span class="sr">Buscar</span><input type="search" placeholder="Buscar en mis fuentes"></label></div>
    <div id="sources">${loading}</div>`;
  let rows = [], shown = [], platform = '', data = null, all = false;
  const notifies = (s) => s.push || all;
  const paint = () => {
    const q = $('input', root).value.trim().toLowerCase();
    const cat = $('#cat', root).value, inside = cat && data && new Set(members(cat, data.sources, data.org).map((s) => s.id));
    const found = rows.filter((s) => (!platform || s.platform === platform) && (!inside || inside.has(s.id)) && s.name.toLowerCase().includes(q));
    shown = found;
    const loud = found.filter(notifies).length;
    const waiting = isStatic ? pendingChanges() : [], tag = (s) => { const at = data?.org.result.get(s.key)?.main; return at && catTag(data.org.cats.get(at)); };
    $('#news', root).innerHTML = isStatic ? requestReport(lastRequest()) : '';
    $('#sources', root).innerHTML = html`${waiting.length > 0 && html`<p class="note">${icon('refresh')}<span class="break">En camino: ${waiting.join(', ')}. Aparecerá aquí uno o dos minutos después de confirmar en GitHub.</span></p>`}${
      found.length ? html`<div class="notify-bar"><span role="status">${loud === found.length ? 'Te avisa de todos' : loud ? `Te avisa de ${loud} de ${found.length}` : 'No te avisa de ninguno'}</span><button class="link" data-all="${loud ? 0 : 1}">${loud ? 'Silenciar todos' : 'Avisar de todos'}</button></div><ul class="sources">${found.map((s) => {
        const verb = s.paused ? 'Reactivar' : 'Pausar';
        return html`<li class="${s.paused && 'paused'}">
          <a class="src-main" href="#/fuentes/${s.id}">${avatar(s)}<span><strong>${s.name}</strong><small>${dot(s.platform)}${PLATFORMS[s.platform]}${s.publications > 0 && `, ${plural(s.publications, 'publicación', 'publicaciones')}`}</small>${status(s)}</span></a>${tag(s)}
          ${modeBadge(s)}<button class="act bell ${!notifies(s) && 'off'}" data-notify="${s.id}" aria-pressed="${notifies(s)}" title="${notifies(s) ? 'Silenciar' : 'Avisarme'}" aria-label="Avisos de ${s.name} en ${PLATFORMS[s.platform]}">${icon(notifies(s) ? 'bell' : 'mute')}</button>${!isStatic && html`<button class="act" data-src="${s.id}" title="${verb}" aria-label="${verb} ${s.name}">${icon(s.paused ? 'play' : 'pause')}</button>`}</li>`;
      })}</ul>` : html`<div class="empty">${icon('sources')}<p>${rows.length ? 'Ninguna fuente coincide.' : 'Todavía no sigues ningún canal.'}</p>${!rows.length && html`<button class="btn primary" data-act="add">${icon('plus')}Agregar fuentes</button>`}</div>`}`;
  };
  const fill = () => {
    const el = $('#cat', root), at = el.value;
    if (data) el.innerHTML = html`<option value="">Todas las categorías</option>${byName(data.org.cats).filter((c) => members(c.id, data.sources, data.org).length).map((c) => html`<option value="${c.id}" ${c.id === at && 'selected'}>${c.name}</option>`)}`;
  };
  const load = async () => {
    try { let prefs; [rows, data, prefs] = await Promise.all([api('sources'), topics().catch(() => null), isStatic ? null : api('preferences')]); all = prefs?.preferences.push_mode === 'all'; fill(); paint(); } catch (e) { $('#sources', root).innerHTML = failed(e); }
  };
  $('#cat', root).onchange = paint;
  onPills(root, (v) => { platform = v; paint(); });
  $('input', root).oninput = paint;
  $('#sources', root).addEventListener('click', async (e) => {
    const bell = e.target.closest('[data-notify]'), every = e.target.closest('[data-all]');
    if (bell || every) {
      const one = bell && rows.find((x) => x.id === Number(bell.dataset.notify)), on = bell ? !notifies(one) : every.dataset.all === '1';
      try {
        await setNotify(one ? [one] : shown, on, rows);
        toast(one ? told(one, on) : on ? 'Te avisaremos de todos los de esta lista' : 'Lista silenciada. Activa la campana de los que quieras');
        await load();
        if (one) $(`[data-notify="${one.id}"]`, root)?.focus();
      } catch (err) { toast(err.message); }
      return;
    }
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

async function staticSource(root, s, data) {
  root.innerHTML = html`${head(s)}<div class="split"><section><h2>Publicaciones</h2><div class="list" id="list"></div></section>
    <section class="panel"><h2>Seguimiento</h2><p class="muted">${MODES[s.mode][1](s)} ${s.mode !== 'reminder' && `${checked(s)}.`}</p>${categoryPanel(s, data)}
      ${setting('Avisarme de este canal', 'Si lo apagas, sigue en RADAR, pero sin avisos ni en Notificaciones.', toggle('push', s.push))}
      ${s.mode === 'reminder' && setting('Recordarme que lo revise', 'El cambio se confirma en GitHub.', reviewChoice(s))}
      <button class="btn danger" id="remove">${icon('trash')}Quitar canal</button></section></div>`;
  $('#category', root).onclick = () => pickCategory(s, () => source(root, s.id)).catch((e) => toast(e.message));
  $('#remove', root).onclick = () => removeChannel(s);
  $('[name=push]', root).onchange = (e) => setNotify([s], e.target.checked).then(() => toast(told(s, e.target.checked)), (err) => { e.target.checked = !e.target.checked; toast(err.message); });
  if (s.mode === 'reminder') $('[name=review]', root).onchange = (e) => changeReview(s, e.target.value);
  await history(root, s);
}

export async function source(root, id) {
  if (!root.children.length) root.innerHTML = loading;
  const [rows, checks, prefs, data] = await Promise.all([api('sources'), api(`sources/${id}/checks`), api('preferences'), topics()]);
  const s = rows.find((x) => x.id === Number(id));
  if (!s || !data.sources.some((x) => x.id === s.id)) { forget(); throw new Error('Esa fuente ya no existe'); }
  if (isStatic) { await staticSource(root, s, data); return; }
  const selective = prefs.preferences.push_mode === 'selected', readable = s.mode !== 'reminder';
  root.innerHTML = html`${head(s, html`<div class="row">${readable && html`<button class="btn" id="check" ${s.paused && 'disabled'}>${icon('refresh')}Comprobar ahora</button>`}
      <button class="btn" id="pause">${icon(s.paused ? 'play' : 'pause')}${s.paused ? 'Reactivar' : 'Pausar'}</button></div>`)}
    <div class="split"><section><h2>Publicaciones</h2><div class="list" id="list"></div></section>
    <section class="panel"><h2>Seguimiento</h2><p class="muted">${MODES[s.mode][1](s)}</p>${categoryPanel(s, data)}
      ${setting('Avisarme de este canal', 'Si lo apagas, sigue en RADAR, pero sin avisos.', toggle('push', s.push || !selective))}
      ${readable ? setting('Frecuencia', 'Puede espaciarse para respetar los límites de la plataforma.', choice('interval', [['', `Normal (${span(s.default_interval)})`], ...MINUTES.filter((m) => m >= s.min_interval).map((m) => [m, `Cada ${span(m)}`])], s.interval || ''))
    : setting('Recordarme que lo revise', s.follows.length ? '' : 'A partir de las 6 de la tarde.', reviewChoice(s))}
      ${s.platform !== 'youtube' && html`<form id="feed" class="feed-form"><label class="field block"><span>Feed RSS o MRSS del canal</span><input name="feed" type="url" maxlength="1000" placeholder="https://…" value="${s.feed_url && (s.feed_url.includes('?') || !s.feed_url.startsWith('https://openrss.org/rumble.com/')) ? s.feed_url : ''}"></label>
        <p class="muted">Del creador o de un servicio como RSS.app. Se prueba antes de guardarlo.</p><p class="error" role="alert"></p><button class="btn">Guardar feed</button></form>`}
      ${readable && html`<h2>Comprobaciones</h2><ul class="checks">${checks.map((c) => html`<li class="${!c.ok && 'bad'}"><span>${when(c.at)}</span><span>${c.ok ? html`${c.new ? plural(c.new, 'nueva', 'nuevas') : 'Sin novedades'}, por ${METHODS[c.method] || c.method}${c.message && html`. ${c.message}`}` : c.message}</span></li>`)}</ul>`}
      <button class="btn danger" id="delete">${icon('trash')}Eliminar fuente</button></section></div>`;
  const patch = async (body, message) => {
    try { await api(`sources/${id}`, { method: 'PATCH', body }); toast(message); return true; } catch (e) { toast(e.message); return false; }
  };
  const again = () => source(root, id).catch((e) => toast(e.message));
  const on = (name, fn) => { const el = $(`[name=${name}]`, root); if (el) el.onchange = (e) => fn(e.target); };
  on('push', (el) => setNotify([s], el.checked, rows).then(() => toast(told(s, el.checked)), (e) => { el.checked = !el.checked; toast(e.message); }));
  on('interval', (el) => patch({ interval: Number(el.value) || null }, 'Frecuencia guardada'));
  on('review', async (el) => { if (await patch({ review_days: Number(el.value) }, 'Recordatorio guardado')) again(); });
  $('#category', root).onclick = () => pickCategory(s, again).catch((e) => toast(e.message));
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
      forget();
      toast(`${s.name} eliminado`);
      dispatchEvent(new Event('radar:changed'));
      location.hash = '#/fuentes';
    } catch (e) { toast(e.message); }
  };
  await history(root, s);
}
