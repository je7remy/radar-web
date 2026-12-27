// Notificaciones, todas las publicaciones y guardados.
import { api, html, icon, plural, state, toast } from './core.js';
import { $, list, onPills, pills, platformPills } from './ui.js';

const TRACKING = [['', 'Todas'], ['unseen', 'Sin ver'], ['started', 'Empezadas'], ['completed', 'Completadas']];
const READING = [['', 'Todas'], ['unread', 'Sin leer'], ['read', 'Leídas']];

function browser(root, { title, base, statuses, empty, headAction, q = '', grouped }) {
  const f = { platform: '', status: '', source_id: '', date_from: '', date_to: '', q };
  root.innerHTML = html`<header class="page-head"><h1>${title}</h1>${headAction}</header>
    <div class="filters">
      <div data-group="status">${pills('Estado', statuses, '')}</div>
      <div data-group="platform">${pills('Plataforma', platformPills(), '')}</div>
      <details class="more-filters" ${matchMedia('(min-width: 820px)').matches && 'open'}><summary class="btn">${icon('gear')}Más filtros</summary><div>
        <label class="field"><span class="sr">Canal</span><select name="source_id"><option value="">Todos los canales</option></select></label>
        <label class="field date"><span>Desde</span><input type="date" name="date_from"></label>
        <label class="field date"><span>Hasta</span><input type="date" name="date_to"></label></div></details>
      <label class="field grow"><span class="sr">Filtrar</span><input type="search" name="q" placeholder="Filtrar por título o canal" value="${q}"></label>
    </div><div class="list" id="list"></div>`;
  const load = list($('#list', root), () => ({ ...base, ...f }), () => html`<div class="empty">${icon('check')}<p>${
    Object.values(f).some(Boolean) ? 'Ninguna publicación coincide con estos filtros.' : empty}</p></div>`, grouped);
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
    title: 'Todas las publicaciones', base: { view: 'all' }, statuses: TRACKING, q: params.get('q') || '',
    empty: 'Todavía no hay publicaciones registradas.',
  });
  await load();
  return load;
}

export async function saved(root) {
  const load = browser(root, {
    title: 'Guardados', base: { view: 'saved' }, statuses: TRACKING,
    empty: 'Usa «Guardar» en cualquier publicación para tenerla a mano aquí.',
  });
  await load();
  return load;
}
