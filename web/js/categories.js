// Sección Categorías: índice, detalle, revisión y gestión.
import { closeDialog, confirmDialog, dialog, html, icon, isStatic, plural, toast, when } from './core.js';
import { browser } from './lists.js';
import { adopt, byName, categoryOptions, edit, pickCategory, place, topics, why } from './organizer.js';
import { addCategory, members, merge, removeCategory, rename, unmerge } from './topics.js';
import { $, avatar, dot, loading, onPills, pills } from './ui.js';

const sum = (list, key) => list.reduce((n, s) => n + s[key], 0);
const latestOf = (list) => list.map((s) => s.last_at).filter(Boolean).sort().pop();
const names = (list) => { const all = list.map((s) => s.name); return all.length > 3 ? `${all.slice(0, 3).join(', ')} y ${all.length - 3} más` : all.join(', '); };
const attempt = (fn) => fn().catch((e) => toast(e.message));

export async function categories(root, id) {
  if (id === 'revisar') return review(root);
  if (id) return category(root, id);
  root.innerHTML = loading;
  let data;
  const paint = () => {
    const { org, sources, config } = data, pending = sources.filter((s) => org.result.get(s.key).level === 'low');
    const rows = byName(org.cats).map((c) => ({ c, list: members(c.id, sources, org) }))
      .sort((a, b) => Boolean(b.list.length) - Boolean(a.list.length) || b.list.length - a.list.length);
    const shown = rows.filter((r) => r.list.length || !config.hide_empty), empty = rows.filter((r) => !r.list.length).length;
    root.innerHTML = html`<header class="page-head"><div><h1>Categorías</h1><p class="muted">RADAR ordena tus canales según lo que publican. Puedes cambiar cualquier cosa.</p></div>
        <div class="row"><button class="btn" id="new">${icon('plus')}Nueva<span class="wide"> categoría</span></button><button class="btn" id="manage">${icon('gear')}Organizar</button></div></header>
      ${org.proposals.map((p) => html`<section class="offer">${icon(p.icon)}<div><strong>¿Crear «${p.name}»?</strong><small>${plural(p.sources.length, 'canal comparte', 'canales comparten')} ese tema: ${names(p.sources)}.</small></div>
        <div class="row"><button class="btn primary" data-adopt="${p.id}">Crear</button><button class="btn" data-dismiss="${p.id}">Ahora no</button></div></section>`)}
      ${!sources.length ? html`<div class="empty">${icon('tag')}<p>Agrega canales y RADAR los agrupará por tema.</p><button class="btn primary" data-act="add">${icon('plus')}Agregar fuentes</button></div>`
    : html`<div class="cats">${pending.length > 0 && html`<a class="cat pending" href="#/categorias/revisar">${icon('warn')}<strong>Por revisar</strong><span>${plural(pending.length, 'canal', 'canales')}</span><small>Sin datos suficientes para decidir</small></a>`}
        ${shown.map(({ c, list }) => html`<a class="cat ${!list.length && 'vacant'}" href="#/categorias/${c.id}">${icon(c.icon)}<strong>${c.name}</strong><span>${plural(list.length, 'canal', 'canales')}${sum(list, 'unread') > 0 && html`<em>${sum(list, 'unread')} sin leer</em>`}</span>
          <small>${sum(list, 'recent') ? `${sum(list, 'recent')} en 7 días, última ${when(latestOf(list))}` : latestOf(list) ? `Última: ${when(latestOf(list))}` : 'Sin publicaciones'}</small></a>`)}</div>
      ${empty > 0 && html`<button class="link" id="empty">${config.hide_empty ? `Mostrar ${plural(empty, 'categoría vacía', 'categorías vacías')}` : 'Ocultar las vacías'}</button>`}`}`;
    $('#new', root).onclick = () => editor(null, load);
    $('#manage', root).onclick = () => manage(load);
    if ($('#empty', root)) $('#empty', root).onclick = () => attempt(async () => { data = await edit((c) => ({ ...c, hide_empty: !c.hide_empty })); paint(); });
  };
  const load = async () => { data = await topics(); paint(); };
  root.addEventListener('click', (e) => {
    const yes = e.target.closest('[data-adopt]'), no = e.target.closest('[data-dismiss]');
    if (yes) attempt(async () => { const p = data.org.proposals.find((x) => x.id === yes.dataset.adopt); data = await adopt(p); toast(`Categoría «${p.name}» creada`); paint(); });
    if (no) attempt(async () => { data = await edit((c) => ({ ...c, dismissed: [...c.dismissed, no.dataset.dismiss] })); paint(); });
  });
  await load();
  return async () => { data = await topics(true); paint(); };
}

const row = (s, { org }, note) => { const r = org.result.get(s.key); return html`<li><a class="src-main" href="#/fuentes/${s.id}">${avatar(s)}<span><strong>${s.name}</strong><small>${dot(s.platform)}${org.cats.get(r.main)?.name || 'Sin categoría'}${!['manual', 'listed'].includes(r.level) && r.main && ', automática'}</small>${note && html`<span class="state">${note}</span>`}</span></a>
  <button class="btn small" data-move="${s.id}" aria-label="Cambiar la categoría de ${s.name}">Cambiar</button></li>`; };

async function category(root, id) {
  let data = await topics();
  const c = data.org.cats.get(id);
  if (!c) throw new Error('Esa categoría ya no existe');
  const all = members(id, data.sources, data.org);
  const branches = byName(data.org.cats).filter((k) => k.parent === id && members(k.id, data.sources, data.org).length);
  root.innerHTML = html`<a class="link back" href="#/categorias">${icon('left')}Categorías</a>
    <header class="page-head cat-head"><span class="cat-icon">${icon(c.icon)}</span><div><h1>${c.name}</h1><p class="muted">${plural(all.length, 'canal', 'canales')}, ${plural(sum(all, 'recent'), 'publicación', 'publicaciones')} en 7 días</p></div><button class="btn" id="edit">Editar</button></header>
    <div class="cat-bar"><div id="tab">${pills('Vista', [['pubs', 'Publicaciones'], ['sources', 'Canales']], 'pubs')}</div>
      ${branches.length > 0 && html`<div id="branch">${pills('Subtema', [['', 'Todo'], ...branches.map((b) => [b.id, b.name])], '')}</div>`}</div>
    <div id="pubs"></div><ul class="sources" id="cat-sources" hidden></ul>`;
  let branch = '';
  const current = () => (branch ? members(branch, data.sources, data.org) : members(id, data.sources, data.org));
  const paintSources = () => { $('#cat-sources', root).innerHTML = html`${current().map((s) => row(s, data))}`; };
  const load = browser($('#pubs', root), {
    base: { view: 'all' }, sources: () => current().map((s) => s.id), category: false,
    empty: 'Todavía no hay publicaciones en esta categoría.',
  });
  paintSources();
  onPills($('#tab', root), (v) => { $('#pubs', root).hidden = v !== 'pubs'; $('#cat-sources', root).hidden = v === 'pubs'; });
  if ($('#branch', root)) onPills($('#branch', root), (v) => { branch = v; paintSources(); load(); });
  $('#edit', root).onclick = () => editor(c, () => { location.hash = '#/categorias'; });
  $('#cat-sources', root).onclick = (e) => {
    const b = e.target.closest('[data-move]');
    if (b) attempt(() => pickCategory({ id: Number(b.dataset.move) }, async () => { data = await topics(); paintSources(); load(); }));
  };
  await load();
  return load;
}

async function review(root) {
  let data;
  const paint = () => {
    const pending = data.sources.filter((s) => data.org.result.get(s.key).level === 'low');
    root.innerHTML = html`<a class="link back" href="#/categorias">${icon('left')}Categorías</a>
      <header class="page-head"><div><h1>Por revisar</h1><p class="muted">RADAR no adivina: con estos canales no tiene datos suficientes.</p></div></header>
      ${pending.length ? html`<ul class="sources review">${pending.map((s) => html`<li><a class="src-main" href="#/fuentes/${s.id}">${avatar(s)}<span><strong>${s.name}</strong><small>${dot(s.platform)}${why(s, data.org.result.get(s.key))}</small></span></a>
        <label><span class="sr">Categoría de ${s.name}</span><select data-key="${s.key}">${categoryOptions(data, '', 'Elegir categoría')}</select></label></li>`)}</ul>`
    : html`<div class="empty">${icon('check')}<p>Todos tus canales tienen categoría.</p></div>`}`;
  };
  const load = async (force) => { data = await topics(force); paint(); };
  root.onchange = (e) => { if (e.target.value) attempt(async () => { data = await place(e.target.dataset.key, e.target.value, []); toast('Categoría guardada'); paint(); }); };
  root.innerHTML = loading;
  await load();
  return () => load(true);
}

/** Crear, renombrar, fusionar o eliminar una categoría. */
async function editor(c, done) {
  const data = await topics(), others = byName(data.org.cats).filter((k) => k.id !== c?.id);
  const el = dialog(html`<form id="cat"><div class="row between"><h2>${c ? 'Editar categoría' : 'Nueva categoría'}</h2><button type="button" class="act" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <label class="field block"><span>Nombre</span><input name="name" required maxlength="60" value="${c?.name || ''}" autocomplete="off"></label>
    ${!c && html`<label class="field block"><span>Palabras que la identifican (opcional)</span><input name="words" maxlength="400" autocomplete="off" placeholder="ajedrez, apertura, gran maestro"><small class="muted">Separadas por comas. RADAR las buscará en los títulos para clasificar canales.</small></label>`}
    <p class="error" role="alert"></p><div class="row end sheet-actions"><button class="btn primary">Guardar</button></div>
    ${c && html`<hr><label class="field block"><span>Fusionar con otra</span><select name="into"><option value="">Elegir…</option>${others.map((k) => html`<option value="${k.id}">${k.name}</option>`)}</select><small class="muted">Sus canales pasan a la otra. Se puede deshacer en Organizar.</small></label>
      <div class="row end"><button type="button" class="btn" id="merge">Fusionar</button>${c.custom && html`<button type="button" class="btn danger" id="drop">${icon('trash')}Eliminar</button>`}</div>`}</form>`);
  const form = $('form', el), error = $('.error', el);
  $('[data-close]', el).onclick = closeDialog;
  const run = async (fn, message) => { try { await edit(fn); closeDialog(); toast(message); done(); } catch (e) { error.textContent = e.message; } };
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) return;
    if (c) {
      if (others.some((k) => k.name.toLowerCase() === name.toLowerCase())) { error.textContent = 'Ya hay una con ese nombre. Puedes fusionarlas.'; return; }
      run((x) => rename(x, c.id, name), 'Nombre guardado');
    } else {
      const words = form.words.value.split(',').map((w) => w.trim().toLowerCase()).filter((w) => w.length > 1).slice(0, 20);
      run((x) => addCategory(x, { name, ...(words.length && { words }) }), `Categoría «${name}» creada`);
    }
  };
  if (c) $('#merge', el).onclick = () => { if (form.into.value) run((x) => merge(x, c.id, form.into.value), 'Categorías fusionadas'); else error.textContent = 'Elige con cuál fusionarla.'; };
  if ($('#drop', el)) {
    $('#drop', el).onclick = async () => {
      if (await confirmDialog({ title: `¿Eliminar «${c.name}»?`, action: 'Eliminar', text: 'Sus canales no se borran: RADAR vuelve a clasificarlos.' })) attempt(async () => { await edit((x) => removeCategory(x, c.id)); toast('Categoría eliminada'); done(); });
    };
  }
}

async function manage(done) {
  const { config, org, sources } = await topics(), merged = Object.entries(config.merged);
  const el = dialog(html`<div class="row between"><h2>Organizar categorías</h2><button class="act" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <p class="muted">Toca una para renombrarla, fusionarla o eliminarla.${isStatic && ' Tus cambios se guardan en este navegador; la copia de seguridad los incluye.'}</p>
    <ul class="checks manage">${byName(org.cats).map((c) => html`<li><button data-edit="${c.id}">${icon(c.icon)}${c.name}</button><span>${plural(members(c.id, sources, org).length, 'canal', 'canales')}</span></li>`)}</ul>
    ${merged.length > 0 && html`<h3>Fusionadas</h3><ul class="checks">${merged.map(([from, into]) => html`<li><span>${config.names[from] || config.added.find((a) => a.id === from)?.name || from} → ${org.cats.get(into)?.name || into}</span><button class="link" data-split="${from}">Deshacer</button></li>`)}</ul>`}`);
  $('[data-close]', el).onclick = closeDialog;
  el.onclick = (e) => {
    const a = e.target.closest('[data-edit]'), b = e.target.closest('[data-split]');
    if (a) attempt(() => editor(org.cats.get(a.dataset.edit), done));
    if (b) attempt(async () => { await edit((c) => unmerge(c, b.dataset.split)); done(); manage(done); });
  };
}
