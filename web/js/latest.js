// Últimos videos de cada canal y punto donde se quedó el usuario.
import { PLATFORMS, api, confirmDialog, html, icon, link, plural, state, toast } from './core.js';
import { viewTabs } from './lists.js';
import { $, avatar, dot, loading, modeBadge, reminds, remember, thumb, whenPub } from './ui.js';

const review = (s, p) => html`<div class="manual" ${p && html`data-pub="${p.id}"`}><p><strong>${!p ? 'Sin recordatorios' : p.completed ? 'Revisado' : 'Toca revisarlo'}</strong>
  <small>${!p ? 'Puedes activarlos dentro del canal.' : p.completed ? `Te lo recordaré de nuevo ${reminds(s)}.` : html`${p.text ? p.title : 'Recordatorio'}, ${whenPub(p)}. ${PLATFORMS[s.platform]} no comunica si hay algo nuevo.`}</small></p>
  <div class="row"><a class="btn ${p && !p.completed && 'primary'}" href="${link(s.url)}" target="_blank" rel="noopener" ${p && html`data-act="visit"`}>${icon('open')}Abrir en ${PLATFORMS[s.platform]}</a>
  ${p && html`<button class="btn" data-done="${p.id}" aria-pressed="${p.completed}">${icon('done')}${p.completed ? 'Completado' : 'Completar'}</button>`}</div></div>`;

const tile = (p, here) => html`<article class="tile ${p.completed && 'completed'} ${here && 'here'}" data-pub="${p.id}">
  <a class="tile-thumb" href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit" tabindex="-1" aria-hidden="true">${thumb(p)}${
  here ? html`<span class="tag here-tag">Te quedaste aquí</span>` : p.seen && !p.completed && html`<span class="tag">Empezado</span>`}${
  p.completed && html`<span class="done-mark">${icon('done')}</span>`}</a>
  <h3><a href="${link(p.url)}" target="_blank" rel="noopener" data-act="visit" title="${p.title}">${p.title}</a></h3>${whenPub(p)}
  <div class="actions"><button class="act ${p.completed && 'on'}" data-done="${p.id}" aria-pressed="${p.completed}">${icon('done')}${p.completed ? 'Completado' : 'Completar'}</button>
    ${!p.completed && html`<button class="act" data-until="${p.id}" title="Marcar este y todos los anteriores como completados">Hasta aquí</button>`}</div></article>`;

const at = (p) => new Date(p.published_at || p.detected_at);

function channel({ source: s, items, last_seen: last, reminder }) {
  const after = last ? items.filter((p) => at(p) > at(last)).length : 0;
  const done = items.filter((p) => p.completed).length;
  const news = last && (after ? html`<strong>${after >= items.length ? `${after} o más` : after} ${after === 1 ? 'nuevo' : 'nuevos'}</strong> desde «${last.title}»` : 'Nada nuevo desde donde quedaste');
  return html`<section class="channel" data-channel="${s.id}"><div class="channel-head">${avatar(s)}<div><h2><a href="#/fuentes/${s.id}">${s.name}</a></h2>
    <p>${dot(s.platform)}${PLATFORMS[s.platform]}${s.mode !== 'auto' && modeBadge(s)}${news && html`<span>${news}</span>`}</p></div>
    ${items.length > 0 && html`<label class="track">${done} de ${items.length} completados<progress max="${items.length}" value="${done}"></progress></label>`}</div>
    ${s.error && html`<p class="note bad">${icon('warn')}<span>${s.error}</span></p>`}
    ${s.mode === 'reminder' && review(s, reminder)}
    ${items.length ? html`<div class="strip" tabindex="0" role="group" aria-label="Últimos videos de ${s.name}">${items.map((p) => tile(p, last && p.id === last.id))}</div>`
    : s.mode !== 'reminder' && !s.error && html`<p class="muted">Todavía no hay publicaciones. Aparecerán aquí en cuanto el canal publique.</p>`}</section>`;
}

export async function latest(root) {
  const per = state.overview.display.per_channel;
  root.innerHTML = html`<header class="page-head"><div><h1>Últimos videos</h1>
    <p class="muted hint">Al abrir uno queda como empezado. Los de YouTube se ven aquí y se completan solos al terminar.</p></div><button class="btn" id="complete-all">${icon('done')}Completar todo</button></header>${viewTabs('ultimos')}<div id="channels">${loading}</div>`;
  const box = $('#channels', root);
  const load = async () => {
    const rows = await api(`latest?per=${per}`);
    rows.forEach((r) => remember([...r.items, ...(r.reminder ? [r.reminder] : [])]));
    const left = new Map([...box.querySelectorAll('[data-channel]')].map((c) => [c.dataset.channel, $('.strip', c)?.scrollLeft]));
    box.innerHTML = rows.length ? html`${rows.map(channel)}` : html`<div class="empty"><p>Todavía no sigues ningún canal.</p><button class="btn primary" data-act="add">${icon('plus')}Agregar fuentes</button></div>`;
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
