// Piezas que comparten las pantallas: tarjetas, filtros y listas.
import { openPlayer, videoId } from './player.js';
import { PLATFORMS, api, full, html, icon, link, state, toast, when } from './core.js';

export const $ = (sel, el = document) => el.querySelector(sel);
export const dot = (platform) => html`<i class="dot ${platform}"></i>`;
export const thumb = (p) => html`<span class="thumb">${icon(p.kind === 'reminder' ? 'bell' : p.source.platform === 'x' && p.media !== 'video' ? 'text' : 'play')}${p.thumbnail
  && html`<img src="${p.thumbnail}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`}</span>`;
export const avatar = (s) => html`<span class="avatar">${s.name.slice(0, 1).toUpperCase()}${s.avatar
  && html`<img src="${s.avatar}" alt="" loading="lazy" referrerpolicy="no-referrer">`}</span>`;
export const whenPub = (p) => {
  const at = p.published_at || p.detected_at;
  return html`<time datetime="${at}" title="${full(at)}">${p.published_at ? when(at) : `detectado ${when(at)}`}</time>`;
};
export const loading = html`<div class="loading" aria-label="Cargando"></div>`;
export const failed = (e) => html`<div class="empty"><p>${e.message}</p><button class="btn" data-act="reload">Reintentar</button></div>`;
export const unread = (p) => p.is_new && !p.read;

export const known = new Map(); // publicaciones en pantalla, para las acciones de las tarjetas
export const remember = (items) => { items.forEach((p) => known.set(p.id, p)); return items; };

export function pills(name, options, selected) {
  return html`<div class="pills" role="group" aria-label="${name}">${options.map(([value, label, d]) =>
    html`<button type="button" class="pill" data-pill="${value}" aria-pressed="${value === selected}">${d && dot(d)}${label}</button>`)}</div>`;
}
export const platformPills = () => [['', 'Todo'], ...Object.entries(PLATFORMS)
  .filter(([k]) => k !== 'x' || state.overview.capabilities.x).map(([k, name]) => [k, name, k])];
export function onPills(root, handler) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pill]');
    if (!b) return;
    b.parentElement.querySelectorAll('[data-pill]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    handler(b.dataset.pill);
  });
}

export const progress = (p) => (p.completed ? 'Completado' : p.seen ? 'Empezado' : '');

/** Un recordatorio se ve distinto de una publicación: sin miniatura y con su nombre. */
function reminderCard(p) {
  return html`<article class="pub note-card ${unread(p) && 'unread'} ${p.completed && 'completed'}" data-pub="${p.id}">
    <span class="note-icon">${icon('bell')}</span><div class="pub-body">
      <p class="meta">${dot(p.source.platform)}<a href="#/fuentes/${p.source.id}">${p.source.name}</a><span class="badge">Recordatorio</span>${whenPub(p)}</p>
      <h3>${p.title}</h3>${p.text && html`<p class="why">${p.text}</p>`}<div class="actions">
        <a class="btn small" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit">${icon('open')}Abrir en ${PLATFORMS[p.source.platform]}</a>
        <button class="act ${p.completed && 'on'}" data-act="complete" aria-pressed="${p.completed}" title="${p.completed ? 'Quitar completado' : 'Marcar como completado'}">${icon('done')}<span>${p.completed ? 'Completado' : 'Completar'}</span></button>
        <button class="act" data-act="read" title="${p.read ? 'Marcar no leído' : 'Marcar leído'}">${icon(p.read ? 'dot' : 'check')}<span>${p.read ? 'Marcar no leído' : 'Marcar leído'}</span></button>
        <button class="act" data-act="dismiss" title="Quitar de la lista">${icon('trash')}<span>Quitar</span></button></div></div></article>`;
}

export function card(p) {
  if (p.kind === 'reminder') return reminderCard(p);
  return html`<article class="pub ${p.source.platform === 'x' && 'text'} ${unread(p) && 'unread'} ${p.completed && 'completed'}" data-pub="${p.id}">
    <a class="pub-thumb" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit" tabindex="-1" aria-hidden="true">${thumb(p)}</a>
    <div class="pub-body">
      <p class="meta">${dot(p.source.platform)}<a href="#/fuentes/${p.source.id}">${p.source.name}</a><span>${PLATFORMS[p.source.platform]}</span>${p.source.platform === 'x' && p.media === 'video' && html`<span class="badge">Video</span>`}${whenPub(p)}${progress(p) && html`<span class="progress ${p.completed && 'done'}">${progress(p)}</span>`}</p>
      <h3><a href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit">${p.title}</a></h3>
      ${p.text && html`<details class="full"><summary>${p.source.platform === 'x' ? 'Leer completo' : 'Descripción'}</summary><p>${p.text}</p></details>`}
      <div class="actions">
        <a class="btn small" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit">${icon(videoId(p) ? 'play' : 'open')}Ver</a>
        <button class="act ${p.completed && 'on'}" data-act="complete" title="${p.completed ? 'Quitar completado' : 'Marcar como completado'}" aria-pressed="${p.completed}">${icon('done')}<span>${p.completed ? 'Completado' : 'Completar'}</span></button>
        ${p.is_new && !p.dismissed && html`<button class="act" data-act="read" title="${p.read ? 'Marcar no leída' : 'Marcar leída'}">${icon(p.read ? 'dot' : 'check')}<span>${p.read ? 'Marcar no leída' : 'Marcar leída'}</span></button>`}
        <button class="act ${p.saved && 'on'}" data-act="save" title="${p.saved ? 'Quitar de guardados' : 'Guardar'}" aria-pressed="${p.saved}">${icon('save')}<span>${p.saved ? 'Guardada' : 'Guardar'}</span></button>
        ${p.is_new && !p.dismissed && html`<button class="act" data-act="dismiss" title="Quitar de la lista">${icon('trash')}<span>Quitar</span></button>`}
      </div>
    </div></article>`;
}

export const mini = (p) => html`<li data-pub="${p.id}"><a class="mini" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit">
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

/** Abre el video dentro de RADAR. Devuelve false si esa publicación solo se ve en su plataforma. */
export function play(el, changed, refresh) {
  const node = el.closest('[data-pub]'), p = node && known.get(Number(node.dataset.pub));
  if (!videoId(p)) return false;
  openPlayer(p, async (body) => {
    const fresh = await api(`publications/${p.id}`, { method: 'PATCH', body });
    known.set(p.id, fresh);
    changed();
    return fresh;
  }, () => {
    if (!node.isConnected || !node.matches('.pub')) return refresh();
    const box = document.createElement('div');
    box.innerHTML = card(known.get(p.id));
    const next = box.firstElementChild;
    node.replaceWith(next);
    $('.btn', next)?.focus({ preventScroll: true });
    return null;
  });
  return true;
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
    if (!p.completed) opened = { id: p.id, question: p.kind === 'reminder' ? `¿Ya revisaste ${p.source.name} en ${PLATFORMS[p.source.platform]}?` : `¿Terminaste «${p.title.length > 60 ? `${p.title.slice(0, 60)}…` : p.title}»?`, changed };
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

/** Interruptor o lista de opciones con su explicación. */
export const setting = (label, help, control) => html`<label class="setting"><span>${label}${help && html`<small>${help}</small>`}</span>${control}</label>`;
export const toggle = (name, on, disabled) => html`<input type="checkbox" class="switch" name="${name}" ${on && 'checked'} ${disabled && 'disabled'}>`;
export const choice = (name, options, value) => html`<select name="${name}">${options.map(([v, label]) => html`<option value="${v}" ${String(v) === String(value) && 'selected'}>${label}</option>`)}</select>`;

/** Modalidad de seguimiento, siempre con las mismas palabras. */
const EVERY = { 0: 'nunca', 1: 'cada día', 2: 'cada 2 días', 3: 'cada 3 días', 7: 'cada semana' };
export const every = (days) => EVERY[days] || `cada ${days} días`;
/** Cuándo recuerda revisar un canal: con cada video de YouTube de la misma persona o por calendario. */
export const reminds = (s) => (s.follows.length ? `cuando ${s.follows.join(' o ')} publica en YouTube` : every(s.review_days));
export const REVIEW_OPTIONS = Object.keys(EVERY).map((d) => [d, d === '0' ? 'Nunca' : `C${EVERY[d].slice(1)}`]);
export const MODES = {
  auto: ['Automática', () => 'RADAR consulta el canal por su cuenta.'],
  feed: ['Feed externo', (s) => `RADAR lee un feed${s.feed_host ? ` de ${s.feed_host}` : ''}. Depende de ese servicio.`],
  reminder: ['Recordatorio', (s) => `${PLATFORMS[s.platform]} no deja que RADAR lea este canal. ${s.review_days ? `Te recuerda revisarlo ${reminds(s)}, haya o no algo nuevo aquí.` : 'Los recordatorios están apagados.'}`],
};
export const modeBadge = (s) => html`<span class="badge ${s.mode}">${MODES[s.mode][0]}</span>`;

/** Lista paginada. `query` da los filtros actuales; `grouped`, si se agrupa por canal. */
export function list(box, query, empty, grouped = () => false) {
  let run = 0, items = [], next = null;
  const paint = () => {
    if (!items.length) { box.innerHTML = empty(); return; }
    const groups = new Map();
    if (grouped()) items.forEach((p) => groups.set(p.source.id, [...(groups.get(p.source.id) || []), p]));
    box.innerHTML = html`${grouped() ? [...groups.values()].map((ps) => html`<section class="group"><h2>${dot(ps[0].source.platform)}${ps[0].source.name}<small>${ps.length}</small></h2>${ps.map(card)}</section>`)
    : items.map(card)}${next && html`<button class="btn more">Cargar más</button>`}`;
    const more = $('.more', box);
    if (more) more.onclick = () => { more.disabled = true; load(next); };
  };
  const load = async (cursor) => {
    const id = ++run;
    if (!cursor && !box.children.length) box.innerHTML = loading;
    const params = new URLSearchParams(Object.entries({ ...query(), cursor: cursor || '' }).filter(([, v]) => v));
    try {
      const data = await api(`publications?${params}`);
      if (id !== run) return;
      items = cursor ? [...items.map((p) => known.get(p.id) || p), ...remember(data.items)] : remember(data.items);
      next = data.next;
      paint();
    } catch (e) {
      if (id !== run) return;
      if (cursor) { toast(e.message); $('.more', box).disabled = false; } else box.innerHTML = failed(e);
    }
  };
  return Object.assign(() => load(), { repaint: () => { items = items.map((p) => known.get(p.id) || p); paint(); } });
}
