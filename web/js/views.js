// Pantallas. Cada una pinta en `root` y devuelve, si procede, una función para refrescarse.
import {
  PLATFORMS, api, closeDialog, confirmDialog, dayKey, dialog, full, html, icon, inFuture, isStatic, link, plural, state,
  toast, when,
} from './core.js';
import * as push from './push.js';
import { changeReview, removeChannel, staticAdd, staticSettings } from './static-settings.js';
import { pendingChanges } from './static.js';

const $ = (sel, el = document) => el.querySelector(sel);
const dot = (platform) => html`<i class="dot ${platform}"></i>`;
const thumb = (p) => html`<span class="thumb">${icon(p.reminder ? 'bell' : 'play')}${p.thumbnail
  && html`<img src="${p.thumbnail}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`}</span>`;
const avatar = (s) => html`<span class="avatar">${s.name.slice(0, 1).toUpperCase()}${s.avatar
  && html`<img src="${s.avatar}" alt="" loading="lazy" referrerpolicy="no-referrer">`}</span>`;
const whenPub = (p) => {
  const at = p.published_at || p.detected_at;
  return html`<time datetime="${at}" title="${full(at)}">${p.published_at ? when(at) : `detectado ${when(at)}`}</time>`;
};
const loading = html`<div class="loading" aria-label="Cargando"></div>`;
const failed = (e) => html`<div class="empty"><p>${e.message}</p><button class="btn" data-act="reload">Reintentar</button></div>`;
const unread = (p) => p.is_new && !p.read;

const known = new Map(); // publicaciones en pantalla, para las acciones de las tarjetas
const remember = (items) => { items.forEach((p) => known.set(p.id, p)); return items; };

function pills(name, options, selected) {
  return html`<div class="pills" role="group" aria-label="${name}">${options.map(([value, label, d]) =>
    html`<button type="button" class="pill" data-pill="${value}" aria-pressed="${value === selected}">${d && dot(d)}${label}</button>`)}</div>`;
}
const platformPills = () => [['', 'Todo'], ...Object.entries(PLATFORMS)
  .filter(([k]) => k !== 'x' || state.overview.capabilities.x).map(([k, name]) => [k, name, k])];
function onPills(root, handler) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pill]');
    if (!b) return;
    b.parentElement.querySelectorAll('[data-pill]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    handler(b.dataset.pill);
  });
}

const progress = (p) => (p.completed ? 'Completado' : p.seen ? 'Empezado' : '');

function card(p) {
  return html`<article class="pub ${unread(p) && 'unread'} ${p.completed && 'completed'}" data-pub="${p.id}">
    <a class="pub-thumb" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit" tabindex="-1" aria-hidden="true">${thumb(p)}</a>
    <div class="pub-body">
      <p class="meta">${dot(p.source.platform)}<a href="#/fuentes/${p.source.id}">${p.source.name}</a><span>${PLATFORMS[p.source.platform]}</span>${whenPub(p)}${progress(p) && html`<span class="progress ${p.completed && 'done'}">${progress(p)}</span>`}</p>
      <h3><a href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit">${p.title}</a></h3>
      <div class="actions">
        <a class="btn small" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit">${icon('open')}Ver</a>
        <button class="act ${p.completed && 'on'}" data-act="complete" title="${p.completed ? 'Quitar completado' : 'Marcar como completado'}" aria-pressed="${p.completed}">${icon('done')}<span>${p.completed ? 'Completado' : 'Completar'}</span></button>
        ${p.is_new && !p.dismissed && html`<button class="act" data-act="read" title="${p.read ? 'Marcar no leída' : 'Marcar leída'}">${icon(p.read ? 'dot' : 'bell')}<span>${p.read ? 'Marcar no leída' : 'Marcar leída'}</span></button>`}
        <button class="act ${p.saved && 'on'}" data-act="save" title="${p.saved ? 'Quitar de guardados' : 'Guardar'}" aria-pressed="${p.saved}">${icon('save')}<span>${p.saved ? 'Guardada' : 'Guardar'}</span></button>
        ${p.is_new && !p.dismissed && html`<button class="act" data-act="dismiss" title="Quitar de la lista">${icon('trash')}<span>Quitar</span></button>`}
      </div>
    </div></article>`;
}

const mini = (p) => html`<li data-pub="${p.id}"><a class="mini" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit">
  ${thumb(p)}<span><strong>${p.title}</strong><small>${whenPub(p)}</small><small>${dot(p.source.platform)}${p.source.name}</small></span></a></li>`;

let opened = null;
/** Al volver del video, pregunta si se terminó: YouTube, Rumble y X no lo comunican. */
export function askCompleted(refresh) {
  if (!opened) return;
  const { id, question, changed } = opened;
  opened = null;
  toast(question, {
    label: 'Sí, completado', time: 15000,
    run: () => api(`publications/${id}`, { method: 'PATCH', body: { completed: true } })
      .then(() => { changed(); return refresh(); }).catch((e) => toast(e.message)),
  });
}

/** Acciones de cualquier tarjeta; `changed` avisa para refrescar los contadores. */
export async function publicationAction(act, el, changed) {
  const node = el.closest('[data-pub]');
  const p = node && known.get(Number(node.dataset.pub));
  if (!p) return;
  const patch = async (body) => {
    const fresh = await api(`publications/${p.id}`, { method: 'PATCH', body });
    known.set(p.id, fresh);
    changed();
    return fresh;
  };
  const repaint = (fresh) => {
    if (!node.isConnected || !node.matches('article')) return;
    const active = node.contains(document.activeElement) && document.activeElement.dataset.act;
    const box = document.createElement('div');
    box.innerHTML = card(fresh);
    const next = box.firstElementChild;
    node.replaceWith(next);
    if (active) $(`button[data-act="${active}"]`, next)?.focus();
  };
  if (act === 'visit') {
    if (!p.completed) opened = { id: p.id, question: p.reminder ? `¿Ya revisaste ${p.source.name} en ${PLATFORMS[p.source.platform]}?` : `¿Terminaste «${p.title.length > 60 ? `${p.title.slice(0, 60)}…` : p.title}»?`, changed };
    if (!p.seen || unread(p)) repaint(await patch({ seen: true }));
    return;
  }
  if (act === 'complete') repaint(await patch(p.completed ? { completed: false } : { completed: true }));
  if (act === 'read') repaint(await patch({ read: !p.read }));
  if (act === 'save') repaint(await patch({ saved: !p.saved }));
  if (act === 'dismiss') {
    await patch({ dismissed: true });
    node.hidden = true;
    toast('Publicación quitada de la lista', {
      label: 'Deshacer',
      run: () => patch({ dismissed: false }).then(() => { node.hidden = false; }).catch((e) => toast(e.message)),
    });
  }
}

/** Lista paginada. `query` devuelve los filtros actuales. */
function list(box, query, empty) {
  let run = 0;
  const load = async (cursor) => {
    const id = ++run;
    if (!cursor && !box.children.length) box.innerHTML = loading;
    const params = new URLSearchParams(Object.entries({ ...query(), cursor: cursor || '' }).filter(([, v]) => v));
    try {
      const data = await api(`publications?${params}`);
      if (id !== run) return;
      remember(data.items);
      $('.more', box)?.remove();
      if (!cursor) box.innerHTML = data.items.length ? '' : empty();
      box.insertAdjacentHTML('beforeend', html`${data.items.map(card)}${data.next && html`<button class="btn more">Cargar más</button>`}`);
      const more = $('.more', box);
      if (more) more.onclick = () => { more.disabled = true; load(data.next); };
    } catch (e) {
      if (id !== run) return;
      if (cursor) { toast(e.message); $('.more', box).disabled = false; } else box.innerHTML = failed(e);
    }
  };
  return () => load();
}

// --- Inicio ---------------------------------------------------------------

const capital = (s) => s[0].toUpperCase() + s.slice(1);
const utc = (options, date) => capital(new Intl.DateTimeFormat('es', { ...options, timeZone: 'UTC' }).format(date));
const monthName = (key) => utc({ month: 'long', year: 'numeric' }, new Date(`${key}-15T12:00Z`));
const longDay = (key) => utc({ weekday: 'long', day: 'numeric', month: 'long' }, new Date(`${key}T12:00Z`));
const shift = (key, by) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const WEEK = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const narrow = (px) => matchMedia(`(max-width: ${px}px)`).matches;

const view = { month: '', platform: '', day: '' }; // se conserva al cambiar de pantalla

export async function home(root) {
  if (!state.overview.sources.total) { root.innerHTML = welcome(state.overview); return () => {}; }
  view.month ||= dayKey(new Date()).slice(0, 7);
  root.innerHTML = html`<div class="home"><section>
    <header class="page-head"><div><h1>Calendario de publicaciones</h1><p class="muted" id="news"></p></div></header>
    <div class="stats" id="stats"></div>
    <div class="cal-bar">${pills('Plataforma', platformPills(), view.platform)}
      <div class="row month"><button class="btn small" data-m="0">Hoy</button>
      <button class="btn round" data-m="-1" aria-label="Mes anterior">${icon('left')}</button>
      <button class="btn round" data-m="1" aria-label="Mes siguiente">${icon('right')}</button>
      <h2 id="month" aria-live="polite"></h2></div></div>
    <div id="cal" class="cal"></div></section>
    <aside class="rail" id="rail"></aside></div>`;

  let data = null, recent = [], run = 0;
  const summary = () => {
    const o = state.overview;
    const last = when(o.previous_visit_at);
    $('#news', root).innerHTML = o.since_visit === null ? 'Aquí verás qué se publicó desde la última vez que entraste.'
      : o.since_visit ? html`<strong>${plural(o.since_visit, 'publicación nueva', 'publicaciones nuevas')}</strong> desde tu última visita (${last}).`
        : html`Nada nuevo desde tu última visita (${last}).`;
    const stat = (href, ic, label, value, note) => html`<a class="stat" href="${href}">${icon(ic)}<span>${label}</span><b>${value}</b>${note && html`<small>${note}</small>`}</a>`;
    $('#stats', root).innerHTML = html`${stat('#/notificaciones', 'bell', 'Por revisar', o.pending)}
      ${stat('#/publicaciones', 'play', 'Hoy', o.today)}${stat('#/publicaciones', 'week', 'Esta semana', o.week)}
      ${stat('#/fuentes', 'sources', 'Fuentes activas', o.sources.active, o.sources.failing ? `${o.sources.failing} con error` : '')}`;
  };
  const rail = () => {
    const items = view.day ? data.days[view.day] || [] : recent;
    $('#rail', root).innerHTML = html`<div class="rail-head"><h2>${view.day ? longDay(view.day) : 'Recientes'}</h2>
      ${view.day ? html`<button class="link" data-day="">Ver recientes</button>` : html`<a class="link" href="#/publicaciones">Ver todo</a>`}</div>
      ${items.length ? html`<ul>${items.map(mini)}</ul>` : html`<p class="muted">Sin publicaciones.</p>`}`;
  };
  const cell = (d) => {
    const key = `${view.month}-${String(d).padStart(2, '0')}`, items = data.days[key] || [];
    const cls = `cell${key === data.today ? ' today' : ''}${key === view.day ? ' picked' : ''}`;
    if (!items.length) return html`<div class="${cls}"><span class="num">${d}</span></div>`;
    return html`<div class="${cls} has"><button class="num" data-day="${key}" aria-label="${longDay(key)}: ${plural(items.length, 'publicación', 'publicaciones')}">${d}</button>
      <div class="chips">${items.slice(0, 3).map((p) => html`<a class="chip ${p.completed && 'completed'}" data-pub="${p.id}" data-act="visit" href="${link(p.url)}" target="_blank" rel="noopener" title="${p.title}">${thumb(p)}<span><strong>${p.title}</strong><small>${dot(p.source.platform)}${p.source.name}</small></span>${p.completed && icon('done')}</a>`)}</div>
      ${items.length > 3 && html`<button class="link plus" data-day="${key}">${items.length - 3} más</button>`}
      <span class="dots" aria-hidden="true">${items.slice(0, 4).map((p) => dot(p.source.platform))}</span></div>`;
  };
  const grid = () => {
    const [y, m] = view.month.split('-').map(Number);
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const off = (length) => Array.from({ length }, () => html`<div class="cell off"></div>`);
    $('#cal', root).innerHTML = html`${WEEK.map((w) => html`<div class="wd">${w}</div>`)}${off(lead)}${
      Array.from({ length: total }, (_, i) => cell(i + 1))}${off((7 - ((lead + total) % 7)) % 7)}`;
  };
  const load = async () => {
    const id = ++run;
    summary();
    $('#month', root).textContent = monthName(view.month);
    const plat = view.platform ? `&platform=${view.platform}` : '';
    try {
      const [cal, last] = await Promise.all([api(`calendar?month=${view.month}${plat}`), api(`publications?view=all${plat}`)]);
      if (id !== run) return;
      data = cal;
      recent = remember(last.items).slice(0, 8);
      Object.values(cal.days).forEach(remember);
      grid(); rail();
    } catch (e) { if (id === run) $('#cal', root).innerHTML = html`<div class="cal-error">${failed(e)}</div>`; }
  };
  onPills(root, (v) => { view.platform = v; load(); });
  root.firstElementChild.addEventListener('click', (e) => {
    const m = e.target.closest('[data-m]'), box = narrow(819) && e.target.closest('.cell.has');
    const d = e.target.closest('[data-day]') || (box && $('[data-day]', box));
    if (m) {
      view.month = m.dataset.m === '0' ? dayKey(new Date()).slice(0, 7) : shift(view.month, Number(m.dataset.m));
      view.day = '';
      load();
    } else if (d && data) {
      view.day = d.dataset.day === view.day ? '' : d.dataset.day;
      grid(); rail();
      if (view.day && narrow(1179)) $('#rail', root).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      else $(`#cal [data-day="${d.dataset.day}"]`, root)?.focus();
    }
  });
  await load();
  return load;
}

const welcome = (o) => html`<div class="welcome"><h1>Agrega tu primer canal</h1>
  <p class="muted">RADAR lo revisará por su cuenta y te avisará cuando publique, aunque tengas esta página cerrada.</p>
  <button class="btn primary" data-act="add">${icon('plus')}Agregar canal</button>
  ${!o.capabilities.youtube_api && html`<p class="note">${icon('warn')}<span>Falta la clave de YouTube. Sin ella no puedes buscar canales por nombre y la detección depende de un RSS que falla a menudo. Añade YOUTUBE_API_KEY en el servidor.</span></p>`}</div>`;

// --- Últimos videos por canal -----------------------------------------------

// Rumble y X sin feed: RADAR recuerda que toca revisarlos, sin saber si hay algo nuevo.
const EVERY = { 0: 'nunca', 1: 'cada día', 2: 'cada 2 días', 3: 'cada 3 días', 7: 'cada semana' };
const every = (days) => EVERY[days] || `cada ${days} días`;
const review = (s, p) => html`<div class="manual" ${p && html`data-pub="${p.id}"`}><p><strong>${!p ? 'Sin recordatorios' : p.completed ? 'Revisado' : 'Toca revisarlo'}</strong>
  <small>${!p ? 'Puedes activarlos dentro del canal.' : p.completed ? `Te lo recordaré de nuevo ${every(s.review_days)}.` : html`Recordatorio de ${whenPub(p)}. ${PLATFORMS[s.platform]} no comunica si hay algo nuevo.`}</small></p>
  <div class="row"><a class="btn ${p && !p.completed && 'primary'}" href="${link(s.url)}" target="_blank" rel="noopener" ${p && html`data-act="visit"`}>${icon('open')}Abrir en ${PLATFORMS[s.platform]}</a>
  ${p && html`<button class="btn" data-done="${p.id}" aria-pressed="${p.completed}">${icon('done')}${p.completed ? 'Completado' : 'Completar'}</button>`}</div></div>`;

export async function latest(root) {
  root.innerHTML = html`<header class="page-head"><div><h1>Últimos videos</h1>
    <p class="muted">Los 10 más recientes de cada canal. Al abrir uno queda como empezado; márcalo como completado cuando lo termines.</p></div><button class="btn" id="complete-all">${icon('done')}Completar todo</button></header><div id="channels">${loading}</div>`;
  const box = $('#channels', root);
  const tile = (p, here) => html`<article class="tile ${p.completed && 'completed'} ${here && 'here'}" data-pub="${p.id}">
    <a class="tile-thumb" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit" tabindex="-1" aria-hidden="true">${thumb(p)}${
    here ? html`<span class="tag here-tag">Te quedaste aquí</span>` : p.seen && !p.completed && html`<span class="tag">Empezado</span>`}${
    p.completed && html`<span class="done-mark">${icon('done')}</span>`}</a>
    <h3><a href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit" title="${p.title}">${p.title}</a></h3>${whenPub(p)}
    <div class="actions"><button class="act ${p.completed && 'on'}" data-done="${p.id}" aria-pressed="${p.completed}">${icon('done')}${p.completed ? 'Completado' : 'Completar'}</button>
      ${!p.completed && html`<button class="act" data-until="${p.id}" title="Marcar este y todos los anteriores como completados">Hasta aquí</button>`}</div></article>`;
  const channel = ({ source: s, items, last_seen: last }) => {
    if (s.review_days != null) {
      return html`<section class="channel" data-channel="${s.id}"><div class="channel-head">${avatar(s)}<div><h2><a href="#/fuentes/${s.id}">${s.name}</a></h2>
        <p>${dot(s.platform)}${PLATFORMS[s.platform]}</p></div></div>${review(s, items[0])}</section>`;
    }
    const after = last ? items.filter((p) => (p.published_at || p.detected_at) > (last.published_at || last.detected_at)).length : 0;
    const done = items.filter((p) => p.completed).length;
    return html`<section class="channel" data-channel="${s.id}"><div class="channel-head">${avatar(s)}<div><h2><a href="#/fuentes/${s.id}">${s.name}</a></h2>
      <p>${dot(s.platform)}${PLATFORMS[s.platform]}${last && html`. ${after ? html`<strong>${after >= items.length ? `${after} o más` : after} ${after === 1 ? 'nuevo' : 'nuevos'}</strong> desde «${last.title}»` : 'Nada nuevo desde donde quedaste'}`}</p></div>
      ${items.length > 0 && html`<label class="track">${done} de ${items.length} completados<progress max="${items.length}" value="${done}"></progress></label>`}</div>
      ${s.error && html`<p class="note bad">${icon('warn')}<span>${s.error}</span></p>`}
      ${items.length ? html`<div class="strip" tabindex="0" role="group" aria-label="Últimos videos de ${s.name}">${items.map((p) => tile(p, last && p.id === last.id))}</div>`
    : !s.error && html`<p class="muted">Todavía no se ha leído ninguna publicación.</p>`}</section>`;
  };
  const load = async () => {
    const rows = await api('latest');
    rows.forEach((r) => remember(r.items));
    const left = new Map([...box.querySelectorAll('[data-channel]')].map((c) => [c.dataset.channel, $('.strip', c)?.scrollLeft]));
    box.innerHTML = rows.length ? html`${rows.map(channel)}` : html`<div class="empty"><p>Todavía no sigues ningún canal.</p></div>`;
    left.forEach((x, id) => { const strip = $(`[data-channel="${id}"] .strip`, box); if (strip && x) strip.scrollLeft = x; });
  };
  $('#complete-all', root).onclick = async () => {
    if (!await confirmDialog({ title: '¿Completar todo?', action: 'Completar todo', text: 'Todas las publicaciones de todos los canales quedarán como completadas. Las nuevas aparecerán sin completar.' })) return;
    try {
      const { updated } = await api('publications/complete-all', { method: 'POST' });
      toast(updated ? plural(updated, 'publicación completada', 'publicaciones completadas') : 'Ya estaba todo completado');
      dispatchEvent(new Event('radar:changed'));
      await load();
    } catch (e) { toast(e.message); }
  };
  box.addEventListener('click', async (e) => {
    const done = e.target.closest('[data-done]'), until = e.target.closest('[data-until]');
    if (e.target.closest('[data-act=visit]')) { setTimeout(() => load().catch(() => {}), 600); return; }
    if (!done && !until) return;
    try {
      const id = done ? done.dataset.done : until.dataset.until;
      if (done) await api(`publications/${id}`, { method: 'PATCH', body: { completed: done.getAttribute('aria-pressed') !== 'true' } });
      else await api(`publications/${id}/complete-until`, { method: 'POST' });
      dispatchEvent(new Event('radar:changed'));
      await load();
      $(`[data-done="${id}"]`, box)?.focus({ preventScroll: true });
    } catch (err) { toast(err.message); }
  });
  await load();
  return () => load().catch(() => {});
}

// --- Notificaciones, publicaciones y guardados ------------------------------

const TRACKING = [['', 'Todas'], ['unseen', 'Sin ver'], ['started', 'Empezadas'], ['completed', 'Completadas']];

function browser(root, { title, base, statuses, empty, headAction, q = '' }) {
  const f = { platform: '', status: '', source_id: '', date_from: '', date_to: '', q };
  root.innerHTML = html`<header class="page-head"><h1>${title}</h1>${headAction}</header>
    <div class="filters">
      ${html`<div data-group="status">${pills('Estado', statuses, '')}</div>`}
      <div data-group="platform">${pills('Plataforma', platformPills(), '')}</div>
      <label class="field"><span class="sr">Fuente</span><select name="source_id"><option value="">Todas las fuentes</option></select></label>
      <label class="field date"><span>Desde</span><input type="date" name="date_from"></label>
      <label class="field date"><span>Hasta</span><input type="date" name="date_to"></label>
      <label class="field grow"><span class="sr">Filtrar</span><input type="search" name="q" placeholder="Filtrar por título o canal" value="${q}"></label>
    </div><div class="list" id="list"></div>`;
  const load = list($('#list', root), () => ({ ...base, ...f }), () => html`<div class="empty"><p>${
    Object.values(f).some(Boolean) ? 'Ninguna publicación coincide con estos filtros.' : empty}</p></div>`);
  root.querySelectorAll('[data-group]').forEach((g) => onPills(g, (v) => { f[g.dataset.group] = v; load(); }));
  let timer;
  $('.filters', root).addEventListener('input', (e) => {
    if (!e.target.name) return;
    f[e.target.name] = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(load, e.target.name === 'q' ? 300 : 0);
  });
  api('sources').then((rows) => $('select', root)?.insertAdjacentHTML('beforeend',
    html`${rows.map((s) => html`<option value="${s.id}">${s.name}</option>`)}`)).catch(() => {});
  return load;
}

export async function notifications(root) {
  const load = browser(root, {
    title: 'Notificaciones', base: { view: 'inbox' }, statuses: [['', 'Todas'], ['unread', 'Sin leer'], ['read', 'Leídas']],
    empty: 'Todavía no hay novedades. Lo que publiquen tus canales a partir de ahora aparecerá aquí.',
    headAction: html`<button class="btn" id="all">${icon('check')}Marcar todas como leídas</button>`,
  });
  $('#all', root).onclick = async () => {
    try {
      const { updated } = await api('publications/read-all', { method: 'POST' });
      toast(updated ? plural(updated, 'publicación marcada como leída', 'publicaciones marcadas como leídas') : 'No había nada pendiente');
      dispatchEvent(new Event('radar:changed'));
      load();
    } catch (e) { toast(e.message); }
  };
  await load();
  return load;
}
export const all = async (root, _, params) => {
  const load = browser(root, {
    title: 'Todas las publicaciones', base: { view: 'all' }, statuses: TRACKING, q: params.get('q') || '',
    empty: 'Todavía no hay publicaciones registradas.',
  });
  await load();
  return load;
};
export const saved = async (root) => {
  const load = browser(root, {
    title: 'Guardados', base: { view: 'saved' }, statuses: TRACKING,
    empty: 'Usa «Guardar» en cualquier publicación para tenerla a mano aquí.',
  });
  await load();
  return load;
};

// --- Fuentes --------------------------------------------------------------

const status = (s) => (s.review_days != null ? html`<span class="state">Recordatorio: ${every(s.review_days)}</span>` : isStatic && !s.error ? html`<span class="state">Comprobada ${when(s.last_check_at)}</span>` : s.paused ? html`<span class="state">En pausa</span>`
  : s.error ? html`<span class="state bad">${icon('warn')}${s.error}</span>`
    : html`<span class="state">Comprobada ${when(s.last_check_at)}, próxima ${inFuture(s.next_check_at)}</span>`);

export async function sources(root) {
  root.innerHTML = html`<header class="page-head"><h1>Mis fuentes</h1></header>
    <div class="filters">${pills('Plataforma', platformPills(), '')}<label class="field grow"><span class="sr">Buscar</span><input type="search" placeholder="Buscar en mis fuentes"></label></div>
    <div id="sources">${loading}</div>`;
  let rows = [], platform = '';
  const paint = () => {
    const q = $('input', root).value.trim().toLowerCase();
    const found = rows.filter((s) => (!platform || s.platform === platform) && s.name.toLowerCase().includes(q));
    const waiting = isStatic ? pendingChanges() : [];
    $('#sources', root).innerHTML = html`${waiting.length > 0 && html`<p class="note">${icon('refresh')}<span class="break">En camino: ${waiting.join(', ')}. Aparecerá aquí uno o dos minutos después de confirmar en GitHub.</span></p>`}${found.length ? html`<ul class="sources">${found.map((s) => {
      const verb = s.paused ? 'Reactivar' : 'Pausar';
      return html`<li class="${s.paused && 'paused'}">
        <a class="src-main" href="#/fuentes/${s.id}">${avatar(s)}<span><strong>${s.name}</strong><small>${dot(s.platform)}${PLATFORMS[s.platform]}${s.review_days == null && `, ${plural(s.publications, 'publicación', 'publicaciones')}`}</small>${status(s)}</span></a>
        ${!isStatic && html`<button class="act" data-src="${s.id}" title="${verb}" aria-label="${verb} ${s.name}">${icon(s.paused ? 'play' : 'pause')}</button>`}</li>`;
    })}</ul>` : html`<div class="empty"><p>${rows.length ? 'Ninguna fuente coincide.' : 'Todavía no sigues ningún canal.'}</p></div>`}`;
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

const sourceHead = (s, buttons) => html`<a class="link back" href="#/fuentes">${icon('left')}Mis fuentes</a>
    <header class="page-head src-head">${avatar(s)}<div><h1>${s.name}</h1><p class="meta">${dot(s.platform)}<a href="${link(s.url)}" target="_blank" rel="noopener">Abrir en ${PLATFORMS[s.platform]}</a></p></div>${buttons}</header>`;
const sourceList = (root, id) => list($('#list', root), () => ({ view: 'all', source_id: id }),
  () => html`<div class="empty"><p>Todavía no se ha leído ninguna publicación.</p></div>`)();

async function staticSource(root, s) {
  root.innerHTML = html`${sourceHead(s)}${s.error && html`<p class="note bad">${icon('warn')}<span>${s.error}. ${s.last_success_at ? `Se muestra lo leído ${when(s.last_success_at)}.` : ''}</span></p>`}
    ${s.review_days != null && html`<div class="panel review"><label class="setting"><span>Recordarme que lo revise<small>${PLATFORMS[s.platform]} no deja que RADAR lea este canal, así que el aviso no significa que haya algo nuevo. El cambio se confirma en GitHub.</small></span>
      <select id="every">${Object.entries(EVERY).map(([d, t]) => html`<option value="${d}" ${Number(d) === s.review_days && 'selected'}>${t[0].toUpperCase() + t.slice(1)}</option>`)}</select></label></div>`}
    <div class="list" id="list"></div><button class="btn danger" id="remove">${icon('trash')}Quitar canal</button>`;
  $('#remove', root).onclick = () => removeChannel(s);
  if ($('#every', root)) $('#every', root).onchange = (e) => changeReview(s, e.target.value);
  await sourceList(root, s.id);
}

const MINUTES = [5, 10, 15, 30, 60, 180, 360, 720, 1440];
const span = (m) => (m < 60 ? `${m} min` : plural(m / 60, 'hora', 'horas'));

export async function source(root, id) {
  if (!root.children.length) root.innerHTML = loading;
  const [rows, checks, prefs] = await Promise.all([api('sources'), api(`sources/${id}/checks`), api('preferences')]);
  const s = rows.find((x) => x.id === Number(id));
  if (!s) throw new Error('Esa fuente ya no existe');
  if (isStatic) { await staticSource(root, s); return; }
  const selective = prefs.preferences.push_mode === 'selected';
  root.innerHTML = html`${sourceHead(s, html`<div class="row"><button class="btn" id="check" ${s.paused && 'disabled'}>${icon('refresh')}Comprobar ahora</button>
      <button class="btn" id="pause">${icon(s.paused ? 'play' : 'pause')}${s.paused ? 'Reactivar' : 'Pausar'}</button></div>`)}
    ${s.error && !s.paused && html`<p class="note bad">${icon('warn')}<span>${s.error}. ${plural(s.failures, 'intento fallido', 'intentos fallidos')}; se reintenta ${inFuture(s.next_check_at)}.</span></p>`}
    <div class="split"><section><h2>Publicaciones</h2><div class="list" id="list"></div></section>
    <section class="panel"><h2>Seguimiento</h2>
      <label class="setting"><span>Avisarme de este canal<small>${selective ? 'Aviso push cuando publique.' : html`Ahora se avisa de todas las fuentes. Puedes cambiarlo en <a href="#/configuracion">Configuración</a>.`}</small></span>
        <input type="checkbox" class="switch" id="push" ${(s.push || !selective) && 'checked'} ${!selective && 'disabled'}></label>
      <label class="setting"><span>Frecuencia<small>Puede espaciarse para respetar los límites de la plataforma.</small></span>
        <select id="interval"><option value="">Normal (${span(s.default_interval)})</option>${MINUTES.filter((m) => m >= s.min_interval).map((m) =>
    html`<option value="${m}" ${m === s.interval && 'selected'}>Cada ${span(m)}</option>`)}</select></label>
      ${s.feed_url && html`<p class="setting"><span>Feed<small class="break">${s.feed_url}</small></span></p>`}
      <h2>Últimas comprobaciones</h2>
      <ul class="checks">${checks.map((c) => html`<li class="${!c.ok && 'bad'}"><span>${when(c.at)}</span><span>${c.ok ? (c.new ? plural(c.new, 'nueva', 'nuevas') : 'Sin novedades') : c.message}${c.ok && c.method === 'rss' && ' (por RSS)'}</span></li>`)}</ul>
      <button class="btn danger" id="delete">${icon('trash')}Eliminar fuente</button></section></div>`;
  const patch = async (body, message) => {
    try { await api(`sources/${id}`, { method: 'PATCH', body }); toast(message); return true; } catch (e) { toast(e.message); return false; }
  };
  const again = () => source(root, id).catch((e) => toast(e.message));
  $('#pause', root).onclick = async () => { if (await patch({ paused: !s.paused }, s.paused ? 'Seguimiento reactivado' : 'Seguimiento en pausa')) again(); };
  $('#push', root).onchange = (e) => patch({ push: e.target.checked }, e.target.checked ? 'Avisos activados' : 'Avisos desactivados');
  $('#interval', root).onchange = (e) => patch({ interval: Number(e.target.value) || null }, 'Frecuencia guardada');
  $('#check', root).onclick = async (e) => {
    const button = e.currentTarget;
    try {
      await api(`sources/${id}/check`, { method: 'POST' });
      button.disabled = true;
      toast('Comprobación pedida; tarda unos segundos');
      setTimeout(() => { if (root.isConnected) again(); }, 20000);
    } catch (err) { toast(err.message); }
  };
  $('#delete', root).onclick = async () => {
    if (!await confirmDialog({
      title: `¿Eliminar ${s.name}?`, action: 'Eliminar',
      text: `Se borrará también su historial (${plural(s.publications, 'publicación', 'publicaciones')}), incluido lo que hayas guardado de este canal. No se puede deshacer.`,
    })) return;
    try {
      await api(`sources/${id}`, { method: 'DELETE' });
      toast(`${s.name} eliminado`);
      dispatchEvent(new Event('radar:changed'));
      location.hash = '#/fuentes';
    } catch (e) { toast(e.message); }
  };
  await sourceList(root, id);
}

export function addDialog(done) {
  if (isStatic) { staticAdd(done); return; }
  const caps = state.overview.capabilities;
  const el = dialog(html`<form id="add"><div class="row between"><h2>Agregar canal</h2><button type="button" class="act" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <label class="field block"><span>${caps.youtube_api ? 'Enlace del canal, o un nombre para buscar en YouTube' : 'Enlace del canal'}</span>
      <input name="url" required minlength="2" maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="youtube.com/@canal" autofocus></label>
    <label class="field block" id="feed" hidden><span>Feed RSS propio (opcional)</span>
      <input name="feed" type="url" maxlength="1000" placeholder="https://…">
      <small class="muted">Vacío: Rumble usa el servicio de feeds del servidor, y X, su API de pago. También sirve un feed de RSS.app.</small></label>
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
    toast(s.error ? `${s.name} agregado, pero la primera lectura falló. Se reintentará.` : `Ya sigues a ${s.name}`);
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

// --- Configuración --------------------------------------------------------

const DELIVERY = { pending: 'En cola', sent: 'Enviado', failed: 'No entregado' };

export async function settings(root) {
  if (isStatic) { await staticSettings(root); return; }
  if (!root.children.length) root.innerHTML = loading;
  const [data, sub] = await Promise.all([api('preferences'), push.current()]);
  const { preferences: p, devices, deliveries, timezones } = data;
  const here = Boolean(sub && devices.some((d) => d.endpoint === sub.endpoint));
  const o = state.overview;
  const cant = !o.capabilities.push ? 'Faltan las claves VAPID en el servidor.'
    : push.supported ? ''
      : /iPhone|iPad/.test(navigator.userAgent) ? 'En iPhone y iPad, añade primero RADAR a la pantalla de inicio desde el menú Compartir y ábrelo desde ahí.'
        : 'Este navegador no admite avisos push, o la página no se abrió por https.';
  root.innerHTML = html`<header class="page-head"><h1>Configuración</h1></header><div class="settings">
    <section class="panel"><h2>Avisos</h2>
      <div class="setting"><span>Este dispositivo<small>${cant || (here ? 'Recibe avisos aunque RADAR esté cerrado.' : 'Todavía no recibe avisos.')}</small></span>
        <button class="btn ${!here && 'primary'}" id="device" ${cant && 'disabled'}>${here ? 'Desactivar' : 'Activar avisos'}</button></div>
      <label class="setting"><span>Enviar avisos<small>Apagado, las novedades solo aparecen dentro de RADAR.</small></span><input type="checkbox" class="switch" name="push_enabled" ${p.push_enabled && 'checked'}></label>
      ${Object.entries(PLATFORMS).filter(([k]) => k !== 'x' || o.capabilities.x).map(([k, n]) => html`<label class="setting"><span>${dot(k)}Avisos de ${n}</span><input type="checkbox" class="switch" name="platform" value="${k}" ${!p.muted_platforms.includes(k) && 'checked'}></label>`)}
      <label class="setting"><span>De qué fuentes<small>En «Solo las elegidas» manda el interruptor de cada fuente.</small></span>
        <select name="push_mode"><option value="all">Todas</option><option value="selected" ${p.push_mode === 'selected' && 'selected'}>Solo las elegidas</option></select></label>
      ${devices.length > 0 && html`<h3>Dispositivos</h3><ul class="checks">${devices.map((d) => html`<li><span>${d.label}${sub?.endpoint === d.endpoint && ' (este)'}</span><button class="link" data-device="${d.id}">Quitar</button></li>`)}</ul>
        <button class="btn" id="test">Enviar aviso de prueba</button>`}
      ${deliveries.length > 0 && html`<h3>Últimas entregas</h3><ul class="checks">${deliveries.map((d) => html`<li class="${d.status === 'failed' && 'bad'}"><span class="break">${d.title}</span><span>${DELIVERY[d.status]}, ${when(d.at)}${d.error && `. ${d.error}`}</span></li>`)}</ul>`}
    </section>
    <section class="panel"><h2>General</h2>
      <label class="setting"><span>Zona horaria<small>Se usa en el calendario y en todas las horas.</small></span>
        <select name="timezone">${timezones.map((z) => html`<option ${z === p.timezone && 'selected'}>${z}</option>`)}</select></label>
      <h2>Estado</h2>
      <ul class="checks">
        <li class="${!o.worker.alive && 'bad'}"><span>Supervisor</span><span>${o.worker.alive ? `Activo, ${when(o.worker.at)}` : 'Detenido: no se comprueba ningún canal'}</span></li>
        <li class="${!o.capabilities.youtube_api && 'bad'}"><span>YouTube</span><span>${o.capabilities.youtube_api ? 'API oficial, con RSS de respaldo' : 'Solo RSS: falta YOUTUBE_API_KEY'}</span></li>
        <li><span>Rumble</span><span>${o.capabilities.rumble_default_feed ? 'Feeds de un servicio externo' : 'Un feed por canal'}</span></li></ul>
      <button class="btn" data-act="logout">${icon('exit')}Cerrar sesión</button></section></div>`;
  const again = () => settings(root).catch((e) => toast(e.message));
  const attempt = (fn) => fn().catch((e) => toast(e.message));
  const field = (n) => $(`[name=${n}]`, root);
  $('.settings', root).onchange = () => attempt(async () => {
    const fresh = await api('preferences', { method: 'PUT', body: {
      timezone: field('timezone').value, push_enabled: field('push_enabled').checked, push_mode: field('push_mode').value,
      muted_platforms: [...root.querySelectorAll('[name=platform]:not(:checked)')].map((x) => x.value),
    } });
    state.tz = fresh.timezone;
    toast('Cambios guardados');
  });
  $('#device', root).onclick = (e) => {
    e.currentTarget.disabled = true;
    attempt(() => (here ? push.disable(devices) : push.enable())).then(again);
  };
  root.querySelectorAll('[data-device]').forEach((b) => {
    b.onclick = () => attempt(() => api(`push/devices/${b.dataset.device}`, { method: 'DELETE' })).then(again);
  });
  if ($('#test', root)) {
    $('#test', root).onclick = () => attempt(async () => {
      await api('push/test', { method: 'POST' });
      toast(o.worker.alive ? 'Aviso en cola; llega en unos 15 segundos' : 'Aviso en cola, pero el supervisor está detenido');
    });
  }
}
