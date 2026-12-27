// Inicio: calendario de lo publicado y resumen.
import { api, dayKey, html, icon, link, plural, state, when } from './core.js';
import { $, dot, failed, mini, onPills, pills, platformPills, remember, thumb } from './ui.js';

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
      ${stat('#/publicaciones', 'play', 'Publicadas hoy', o.today)}${stat('#/publicaciones', 'week', 'Esta semana', o.week)}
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

const welcome = (o) => html`<div class="welcome"><h1>Agrega tus canales</h1>
  <p class="muted">RADAR lo revisará por su cuenta y te avisará cuando publique, aunque tengas esta página cerrada. Puedes traerlos todos de una vez desde los favoritos del navegador.</p>
  <button class="btn primary" data-act="add">${icon('plus')}Agregar fuentes</button>
  ${!o.capabilities.youtube_api && html`<p class="note">${icon('warn')}<span>Falta la clave de YouTube. Sin ella no puedes buscar canales por nombre y la detección depende de un RSS que falla a menudo. Añade YOUTUBE_API_KEY en el servidor.</span></p>`}</div>`;
