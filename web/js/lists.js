// Notificaciones, todas las publicaciones y guardados.
import { api, html, icon, plural, state, toast } from './core.js';
import { byName, topics } from './organizer.js';
import { members } from './topics.js';
import { $, list, onPills, pills, platformPills } from './ui.js';

const TRACKING = [['', 'Todas'], ['unread', 'Sin leer'], ['unseen', 'Sin ver'], ['started', 'Empezadas'], ['completed', 'Completadas']];
const READING = [['', 'Todas'], ['unread', 'Sin leer'], ['read', 'Leídas']];

/** Las tres vistas de publicaciones comparten pestaña en el teléfono. */
const VIEWS = [['ultimos', 'Por canal'], ['publicaciones', 'Todas'], ['guardados', 'Guardadas']];
export const viewTabs = (at) => html`<nav class="view-tabs" aria-label="Publicaciones">${VIEWS.map(([path, label]) => html`<a class="pill" href="#/${path}" ${path === at && html`aria-current="page"`}>${label}</a>`)}</nav>`;

/** Lista con filtros que se combinan. `sources`: función con los canales a los que se limita (una categoría). */
export function browser(root, { title, base, statuses = TRACKING, empty, headAction, tabs, q = '', grouped, sources, category = true }) {
  const f = { platform: '', status: '', source_id: '', date_from: '', date_to: '', category: '', saved: '', q };
  let data = null;
  root.innerHTML = html`${title && html`<header class="page-head"><h1>${title}</h1>${headAction}</header>`}${tabs}
    <div class="filters">
      <div data-group="status">${pills('Estado', statuses, '')}</div>
      <details class="more-filters" ${matchMedia('(min-width: 820px)').matches && 'open'}><summary class="btn">${icon('filter')}Filtros<b id="active" hidden></b></summary><div>
        <div data-group="platform">${pills('Plataforma', platformPills(), '')}</div>
        ${category && html`<label class="field"><span class="sr">Categoría</span><select name="category"><option value="">Todas las categorías</option></select></label>`}
        <label class="field"><span class="sr">Canal</span><select name="source_id"><option value="">Todos los canales</option></select></label>
        <label class="field date"><span>Desde</span><input type="date" name="date_from"></label>
        <label class="field date"><span>Hasta</span><input type="date" name="date_to"></label>
        ${base.view !== 'saved' && html`<label class="field tick"><input type="checkbox" name="saved" value="1"><span>Guardadas</span></label>`}
        <button type="button" class="link" id="clear" hidden>Quitar filtros</button></div></details>
      <label class="field grow"><span class="sr">Filtrar</span><input type="search" name="q" placeholder="Filtrar por título o canal" value="${q}"></label>
    </div><div class="list" id="list"></div>`;
  const query = () => {
    const { category: cat, ...rest } = f, only = sources ? sources() : cat && data ? members(cat, data.sources, data.org).map((s) => s.id) : null;
    return { ...base, ...rest, sources: only && (only.join(',') || '0') };
  };
  const list_ = list($('#list', root), query, () => html`<div class="empty">${icon('check')}<p>${
    Object.values(f).some(Boolean) ? 'Ninguna publicación coincide con estos filtros.' : empty}</p></div>`, grouped);
  const load = Object.assign(() => {
    const active = ['platform', 'source_id', 'date_from', 'date_to', 'category', 'saved'].filter((k) => f[k]).length;
    $('#active', root).hidden = $('#clear', root).hidden = !active;
    $('#active', root).textContent = active;
    return list_();
  }, { repaint: list_.repaint });
  root.querySelectorAll('.filters [data-group]').forEach((g) => onPills(g, (v) => { f[g.dataset.group] = v; load(); }));
  let timer;
  $('.filters', root).addEventListener('input', (e) => {
    if (!(e.target.name in f)) return;
    f[e.target.name] = e.target.type === 'checkbox' ? (e.target.checked ? '1' : '') : e.target.value;
    clearTimeout(timer);
    timer = setTimeout(load, e.target.name === 'q' ? 300 : 0);
  });
  $('#clear', root).onclick = () => {
    Object.assign(f, { platform: '', source_id: '', date_from: '', date_to: '', category: '', saved: '' });
    root.querySelectorAll('.more-filters select, .more-filters input').forEach((el) => { if (el.type === 'checkbox') el.checked = false; else el.value = ''; });
    root.querySelectorAll('[data-group=platform] [data-pill]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.pill === ''));
    load();
  };
  topics().then((t) => {
    data = t;
    const limit = sources && new Set(sources()), rows = limit ? t.sources.filter((s) => limit.has(s.id)) : t.sources;
    $('[name=source_id]', root)?.insertAdjacentHTML('beforeend', html`${rows.map((s) => html`<option value="${s.id}">${s.name}</option>`)}`);
    $('[name=category]', root)?.insertAdjacentHTML('beforeend', html`${byName(t.org.cats).filter((c) => members(c.id, t.sources, t.org).length).map((c) => html`<option value="${c.id}">${c.name}</option>`)}`);
  }).catch(() => {});
  return load;
}

export async function notifications(root) {
  const { display } = state.overview;
  const load = browser(root, {
    title: 'Notificaciones', base: { view: 'inbox' }, statuses: READING, grouped: () => display.group_inbox,
    empty: 'No hay avisos pendientes. Aquí llega lo que publiquen tus canales.',
    headAction: html`<div class="row"><button class="btn" id="group" aria-pressed="${display.group_inbox}">${icon('sources')}Agrupar<span class="wide"> por canal</span></button>
      <button class="btn" id="all">${icon('check')}Marcar todas<span class="wide"> como leídas</span></button></div>`,
  });
  $('#group', root).onclick = async (e) => {
    display.group_inbox = !display.group_inbox;
    e.currentTarget.setAttribute('aria-pressed', display.group_inbox);
    load.repaint();
    api('preferences', { method: 'PATCH', body: { display } }).catch((err) => toast(err.message));
  };
  $('#all', root).onclick = async () => {
    try {
      const { updated } = await api('publications/read-all', { method: 'POST' });
      toast(updated ? plural(updated, 'aviso marcado como leído', 'avisos marcados como leídos') : 'No había nada pendiente');
      dispatchEvent(new Event('radar:changed'));
      load();
    } catch (err) { toast(err.message); }
  };
  await load();
  return load;
}

export async function all(root, _, params) {
  const load = browser(root, {
    title: 'Publicaciones', base: { view: 'all' }, tabs: viewTabs('publicaciones'), q: params.get('q') || '',
    empty: 'Todavía no hay publicaciones registradas.',
  });
  await load();
  return load;
}

export async function saved(root) {
  const load = browser(root, {
    title: 'Guardados', base: { view: 'saved' }, tabs: viewTabs('guardados'),
    empty: 'Usa «Guardar» en cualquier publicación para tenerla a mano aquí.',
  });
  await load();
  return load;
}
