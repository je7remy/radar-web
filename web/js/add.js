// Agregar fuentes: búsqueda, favoritos del navegador y enlaces. Las tres acaban en la misma revisión.
import { PLATFORMS, REPO, api, html, icon, isStatic, plural, state, toast } from './core.js';
import { KINDS, analyze, channelName, parseBookmarks, parseLinks, recognize } from './links.js';
import { categoryOptions, edit, ensure, forget, topics } from './organizer.js';
import { addPending } from './static.js';
import { assign, classify } from './topics.js';
import { $, avatar, dot, onPills, pills } from './ui.js';

const TABS = [['buscar', 'Buscar'], ['favoritos', 'Favoritos'], ['enlaces', 'Enlaces']];
const fresh = () => ({ step: 'pick', tab: 'buscar', q: '', found: [], picked: new Map(), links: '', feed: '', from: '', result: null, chosen: new Set(), category: '', cats: {}, done: [] });
let draft = fresh(); // se conserva al cambiar de pantalla

const shortLink = (url) => url.replace(/^https?:\/\/(www\.)?/, '');
const knownKeys = (sources) => new Set(sources.flatMap((s) => [s.key, ...(s.handle ? [`${s.platform}:${s.handle.toLowerCase()}`] : [])]));

export async function addSources(root, _, params) {
  // «Compartir» desde otra aplicación, o un enlace ya escrito.
  const shared = [params.get('url'), params.get('text')].filter(Boolean).join(' ').match(/https?:\/\/\S+/g);
  if (shared) {
    draft = { ...fresh(), tab: 'enlaces', links: [...new Set(shared)].join('\n') };
    history.replaceState(null, '', '#/agregar');
  }
  let data = await topics(true);
  const known = () => knownKeys(data.sources);
  const show = () => { ({ pick, review, sending, github, done })[draft.step](); root.scrollIntoView?.({ block: 'start' }); };
  const go = (step) => { draft.step = step; show(); scrollTo(0, 0); };
  const toReview = (result, from) => {
    draft = { ...draft, result, from, chosen: new Set(result.ready.map((r) => r.key)), category: '', cats: {} };
    go('review');
  };
  const head = (title, text, back) => html`${back && html`<button class="link back" id="back">${icon('left')}${back}</button>`}<header class="page-head"><div><h1>${title}</h1>${text && html`<p class="muted">${text}</p>`}</div></header>`;

  // --- 1. Elegir de dónde salen ---
  function pick() {
    const caps = state.overview.capabilities, canSearch = !isStatic && caps.youtube_api;
    const panes = {
      buscar: html`<form id="find" class="find"><label class="field grow"><span class="sr">Canal</span><input type="search" name="q" value="${draft.q}" required minlength="2" maxlength="300" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${canSearch ? 'Nombre, @usuario o enlace' : '@usuario o enlace'}"></label><button class="btn primary">${icon('search')}Buscar</button></form>
        ${!canSearch && html`<p class="note">${icon('warn')}<span>${isStatic ? 'Buscar por nombre necesita la API de YouTube, y esta versión no puede usarla sin publicar la clave.' : 'Para buscar por nombre falta YOUTUBE_API_KEY en el servidor.'} Escribe el @usuario o el enlace, o busca el canal en YouTube y vuelve con su dirección.</span></p>`}
        <p class="error" role="alert"></p><ul class="pick-list" id="found"></ul>`,
      favoritos: html`<ol class="steps"><li>En el navegador, abre el administrador de favoritos (en Chrome, Edge y Brave: Ctrl+Mayús+O).</li><li>En su menú, elige «Exportar favoritos» o «Exportar marcadores a HTML».</li><li>Carga aquí ese archivo.</li></ol>
        <label class="drop" id="drop">${icon('file')}<strong>Cargar archivo de favoritos</strong><span>Archivo .html de Chrome, Firefox, Edge, Brave y otros</span><input type="file" name="file" accept=".html,.htm,text/html" class="sr"></label>
        <p class="error" role="alert"></p><p class="note">${icon('shield')}<span>El archivo se lee en este dispositivo y no se envía a ningún sitio. Solo saldrán los canales que confirmes después.</span></p>
        <p class="muted phone-only">El navegador del teléfono no suele permitir exportar favoritos. Expórtalos en la computadora y pásate el archivo.</p>`,
      enlaces: html`<form id="paste"><label class="field block"><span>Enlaces de YouTube, Rumble o X</span><textarea name="links" rows="6" required spellcheck="false" autocapitalize="off" placeholder="youtube.com/@canal&#10;rumble.com/c/Canal&#10;x.com/perfil">${draft.links}</textarea></label>
        <label class="field block" id="feed" hidden><span>Feed RSS propio (opcional)</span><input name="feed" type="url" maxlength="1000" placeholder="https://…" value="${draft.feed}"><small class="muted">Rumble y X no dejan leer sus páginas. Con un feed (del creador o de un servicio como RSS.app) RADAR avisa de lo nuevo; sin él, te recuerda revisar el canal.${isStatic && ' Quedará visible en el repositorio: no uses uno que lleve una clave.'}</small></label>
        <p class="error" role="alert"></p><button class="btn primary">Revisar enlaces</button></form>`,
    };
    root.innerHTML = html`${head('Agregar fuentes')}<div id="tabs">${pills('Método', TABS, draft.tab)}</div><section class="add-pane">${panes[draft.tab]}</section>`;
    onPills($('#tabs', root), (v) => { draft.tab = v; pick(); });
    ({ buscar: searchPane, favoritos: filePane, enlaces: linksPane })[draft.tab](canSearch);
  }

  function searchPane(canSearch) {
    const form = $('#find', root), error = $('.error', root), box = $('#found', root);
    const paint = () => {
      const have = known();
      box.innerHTML = html`${draft.found.map((c) => html`<li><label class="pick ${have.has(c.key) && 'off'}"><input type="checkbox" value="${c.key}" ${draft.picked.has(c.key) && 'checked'} ${have.has(c.key) && 'disabled'}>${avatar(c)}<span><strong>${c.name}</strong><small>${have.has(c.key) ? 'Ya lo sigues' : c.description || shortLink(c.url)}</small></span></label></li>`)}
        ${draft.picked.size > 0 && html`<li class="bar"><span>${plural(draft.picked.size, 'canal elegido', 'canales elegidos')}</span><button type="button" class="btn primary" id="next">Revisar y agregar</button></li>`}`;
      if ($('#next', box)) $('#next', box).onclick = () => toReview({ total: draft.picked.size, ready: [...draft.picked.values()], review: [], already: [], repeated: [], skipped: [] }, 'buscar');
    };
    box.onchange = (e) => {
      const c = draft.found.find((x) => x.key === e.target.value);
      if (e.target.checked) draft.picked.set(c.key, { ...c, folder: '' }); else draft.picked.delete(c.key);
      paint();
      $(`[value="${CSS.escape(c.key)}"]`, box)?.focus();
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const q = draft.q = form.q.value.trim(), hit = recognize(q), button = $('button', form);
      error.textContent = '';
      const looksLink = /[/@]|^UC[\w-]{22}$/.test(q);
      if (looksLink && hit.kind !== 'channel') { error.textContent = `Eso no es un canal: ${KINDS[hit.kind]?.toLowerCase() || 'enlace no reconocido'}.`; return; }
      if (looksLink && (isStatic || hit.platform !== 'youtube')) {
        draft.found = [{ ...hit, name: channelName('', hit), description: `${PLATFORMS[hit.platform]}. RADAR comprobará que existe al agregarlo.` }];
        paint();
        return;
      }
      if (!canSearch && !looksLink) {
        error.innerHTML = html`Sin la API no se puede buscar por nombre. <a class="link" target="_blank" rel="noopener" href="https://www.youtube.com/results?${new URLSearchParams({ search_query: q, sp: 'EgIQAg==' })}">Buscar «${q}» en YouTube</a>`;
        return;
      }
      button.disabled = true;
      box.innerHTML = html`<li class="loading" aria-label="Buscando"></li>`;
      try {
        draft.found = await api(`sources/search?q=${encodeURIComponent(q)}`);
        if (!draft.found.length) error.textContent = 'YouTube no devolvió ningún canal.';
      } catch (err) { draft.found = []; error.textContent = err.message; }
      button.disabled = false;
      paint();
    };
    paint();
  }

  function filePane() {
    const drop = $('#drop', root), error = $('.error', root);
    const read = async (file) => {
      error.textContent = '';
      if (!file) return;
      if (file.size > 60e6) { error.textContent = 'El archivo es demasiado grande para ser una lista de favoritos.'; return; }
      const rows = parseBookmarks(await file.text());
      if (!rows) { error.textContent = 'Ese archivo no es una exportación de favoritos en HTML.'; return; }
      if (!rows.length) { error.textContent = 'El archivo no contiene ningún favorito.'; return; }
      toReview(analyze(rows, known()), 'favoritos');
    };
    $('input', drop).onchange = (e) => read(e.target.files[0]).catch(() => { error.textContent = 'No se pudo leer el archivo.'; });
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); read(e.dataTransfer.files[0]).catch(() => { error.textContent = 'No se pudo leer el archivo.'; }); };
  }

  function linksPane() {
    const form = $('#paste', root), feed = $('#feed', root);
    const sync = () => { const l = parseLinks(form.links.value), hit = l.length === 1 && recognize(l[0].url); feed.hidden = !(hit && hit.kind === 'channel' && hit.platform !== 'youtube'); };
    form.links.oninput = () => { draft.links = form.links.value; sync(); };
    sync();
    form.onsubmit = (e) => {
      e.preventDefault();
      const result = analyze(parseLinks(form.links.value), known());
      draft.feed = feed.hidden ? '' : form.feed.value.trim();
      if (draft.feed) result.ready.forEach((r) => { r.feed = draft.feed; });
      toReview(result, 'enlaces');
    };
  }

  // --- 2. Revisar ---
  function review() {
    const { result: r, chosen } = draft, all = [...r.ready, ...r.review], several = new Set(all.map((x) => x.platform)).size > 1;
    let platform = '';
    const guess = (x) => { const g = classify({ name: x.name, folder: x.folder, description: x.description, titles: [] }, data.config); return g.main && data.org.cats.get(g.main); };
    const line = (x) => { const g = guess(x); return html`<li data-row="${x.platform}"><label class="pick"><input type="checkbox" value="${x.key}" ${chosen.has(x.key) && 'checked'}>${avatar(x)}<span><strong>${x.name}</strong><small>${dot(x.platform)}${shortLink(x.url)}${x.folder && `, en ${x.folder}`}</small></span></label>
      <label class="pick-cat"><span class="sr">Categoría de ${x.name}</span><select data-cat="${x.key}">${categoryOptions(data, draft.cats[x.key] || '', g ? `Automática: ¿${g.name}?` : 'Automática')}</select></label></li>`; };
    const stat = (n, label) => html`<li><b>${n}</b><span>${label}</span></li>`;
    const counts = new Map();
    r.skipped.forEach((x) => counts.set(x.kind, [...(counts.get(x.kind) || []), x]));
    const fold = (title, rows, text, open) => rows.length > 0 && html`<details class="fold" ${open && 'open'}><summary>${title}<b>${rows.length}</b></summary>${text && html`<p class="muted">${text}</p>`}
      <ul class="plain">${rows.slice(0, 200).map((x) => html`<li><strong>${x.name || x.title || x.link || x.url}</strong><small>${x.service ? `${x.service}, ` : ''}${x.link || x.url}</small></li>`)}${rows.length > 200 && html`<li><small>y ${rows.length - 200} más</small></li>`}</ul></details>`;
    root.innerHTML = html`${head('Revisar', '', 'Elegir otros')}
      ${draft.from !== 'buscar' && html`<ul class="tally">${stat(r.total, draft.from === 'favoritos' ? 'favoritos' : 'enlaces')}${stat(all.length, 'canales reconocidos')}${stat(r.already.length, 'ya los sigues')}${stat(r.repeated.length, 'repetidos')}${stat(r.skipped.length, 'no son canales')}</ul>`}
      ${all.length ? html`<div class="review-bar"><button class="btn small" id="toggle"></button>${several && html`<div id="plat">${pills('Plataforma', [['', 'Todas'], ...Object.entries(PLATFORMS).filter(([k]) => all.some((x) => x.platform === k)).map(([k, n]) => [k, n, k])], '')}</div>`}
          <label class="field"><span>Categoría para todos</span><select id="every">${categoryOptions(data, draft.category, 'Automática')}</select></label></div>
        <ul class="pick-list" id="rows">${r.ready.map(line)}</ul>
        ${r.review.length > 0 && html`<h2 class="sub">Requieren revisión</h2><p class="muted">Son direcciones antiguas de YouTube. Marca las que quieras: RADAR le preguntará a YouTube si siguen existiendo y te dirá cuáles no.</p><ul class="pick-list" id="old">${r.review.map(line)}</ul>`}`
    : html`<div class="empty">${icon('search')}<p>${r.already.length ? 'No hay canales nuevos: los que contiene ya los sigues.' : 'No encontré ningún canal de YouTube, Rumble o X.'}</p></div>`}
      <div class="folds">${fold('Ya los sigues', r.already)}${fold('Repetidos', r.repeated, 'Apuntan a un canal que ya está en esta lista.')}${Object.entries(KINDS).map(([k, title]) => fold(title, counts.get(k) || [], k === 'video' ? 'Son videos, no canales. Si quieres seguir a su autor, agrega el enlace del canal.' : ''))}</div>
      ${all.length > 0 && html`<div class="send-bar"><button class="btn primary" id="send"></button>${isStatic && html`<small class="muted">Se confirma en GitHub. La lista de canales de este repositorio es pública.</small>`}</div>`}`;
    $('#back', root).onclick = () => go('pick');
    if (!all.length) return;
    const boxes = () => [...root.querySelectorAll('.pick-list input')].filter((b) => !b.closest('li').hidden);
    const count = () => {
      const visible = boxes(), full = visible.length > 0 && visible.every((b) => b.checked);
      $('#toggle', root).textContent = full ? 'Quitar selección' : 'Seleccionar todos';
      $('#send', root).textContent = chosen.size === 1 ? 'Agregar 1 canal seleccionado' : `Agregar ${chosen.size === all.length ? 'todos los' : 'los'} ${chosen.size} canales seleccionados`;
      if (!chosen.size) $('#send', root).textContent = 'Selecciona algún canal';
      $('#send', root).disabled = !chosen.size;
    };
    const set = (b, on) => { b.checked = on; if (on) chosen.add(b.value); else chosen.delete(b.value); };
    root.onchange = (e) => {
      if (draft.step !== 'review') return;
      if (e.target.matches('.pick-list input')) { set(e.target, e.target.checked); count(); }
      if (e.target.dataset.cat) draft.cats[e.target.dataset.cat] = e.target.value;
      if (e.target.id === 'every') { draft.category = e.target.value; root.querySelectorAll('[data-cat]').forEach((s) => { s.value = draft.category; draft.cats[s.dataset.cat] = draft.category; }); }
    };
    $('#toggle', root).onclick = () => { const list = boxes(), on = !list.every((b) => b.checked); list.forEach((b) => set(b, on)); count(); };
    if ($('#plat', root)) onPills($('#plat', root), (v) => { platform = v; root.querySelectorAll('[data-row]').forEach((li) => { li.hidden = Boolean(platform) && li.dataset.row !== platform; }); count(); });
    $('#send', root).onclick = () => { draft.queue = all.filter((x) => chosen.has(x.key)); draft.done = []; go(isStatic ? 'github' : 'sending'); };
    count();
  }

  /** Guarda de una vez las categorías elegidas a mano en la revisión. */
  const saveCategories = async (keys) => {
    const own = Object.entries(draft.cats).filter(([k, v]) => v && keys.has(k));
    if (own.length) data = await edit((c) => own.reduce((cfg, [k, v]) => assign(ensure(cfg, v), keys.get(k), v), c));
  };

  // --- 3a. Con servidor: por lotes, con resultado real de cada canal ---
  async function sending() {
    const queue = draft.queue, results = draft.done;
    root.innerHTML = html`${head('Agregando canales')}<div class="working" role="status"><progress max="${queue.length}" value="0"></progress><p id="now">Preparando…</p><p class="muted">Puedes seguir usando RADAR, pero no cierres la página.</p></div>`;
    draft.step = 'done'; // si se cambia de pantalla, al volver se ve el resultado
    draft.busy = true;
    const say = () => { const bar = $('progress', root); if (bar?.isConnected) { bar.value = results.length; $('#now', root).textContent = `${results.length} de ${queue.length}`; } };
    const pieces = [];
    for (let i = 0; i < queue.length; i += 10) pieces.push(queue.slice(i, i + 10));
    for (const piece of pieces) {
      const own = piece.filter((x) => x.feed), rest = piece.filter((x) => !x.feed);
      for (const x of own) {
        try { const s = await api('sources', { method: 'POST', body: { url: x.url, feed_url: x.feed } }); results.push({ row: x, name: s.name, status: 'added', key: s.key }); } catch (e) { results.push({ row: x, name: x.name, status: e.status === 409 ? 'already' : 'failed', message: e.message }); }
      }
      if (rest.length) {
        try {
          const r = await api('sources/batch', { method: 'POST', body: { items: rest.map((x) => ({ url: x.url, name: x.name })) } });
          r.results.forEach((one, i) => results.push({ ...one, row: rest[i] }));
        } catch (e) { rest.forEach((x) => results.push({ row: x, name: x.name, status: 'failed', message: e.message })); }
      }
      say();
    }
    await saveCategories(new Map(results.filter((r) => r.status === 'added').map((r) => [r.row.key, r.key]))).catch((e) => toast(e.message));
    draft.busy = false;
    forget();
    dispatchEvent(new Event('radar:changed'));
    if (root.isConnected) { data = await topics(true).catch(() => data); go('done'); } else toast('Terminó de agregar los canales');
  }

  function done() {
    if (draft.busy) { root.innerHTML = html`${head('Agregando canales')}<p class="note">${icon('refresh')}<span>Sigue en marcha: ${draft.done.length} de ${draft.queue.length}.</span></p>`; setTimeout(() => { if (root.isConnected && draft.step === 'done') done(); }, 1000); return; }
    const of = (s) => draft.done.filter((r) => r.status === s), added = of('added'), failed = of('failed'), already = of('already');
    root.innerHTML = html`${head(added.length ? plural(added.length, 'canal agregado', 'canales agregados') : 'No se agregó ningún canal', added.length ? 'RADAR los irá leyendo en los próximos minutos. Lo ya publicado cuenta como completado; solo avisará de lo nuevo.' : '')}
      ${failed.length > 0 && html`<h2 class="sub">${plural(failed.length, 'no se pudo agregar', 'no se pudieron agregar')}</h2><ul class="plain">${failed.map((r) => html`<li><strong>${r.name || r.row.name}</strong><small class="bad">${r.message}</small></li>`)}</ul><button class="btn" id="retry">${icon('refresh')}Reintentar ${plural(failed.length, 'canal', 'canales')}</button>`}
      ${already.length > 0 && html`<details class="fold"><summary>Ya los seguías<b>${already.length}</b></summary><ul class="plain">${already.map((r) => html`<li><strong>${r.name}</strong></li>`)}</ul></details>`}
      ${added.length > 0 && html`<details class="fold" ${added.length < 12 && 'open'}><summary>Agregados<b>${added.length}</b></summary><ul class="plain">${added.map((r) => html`<li><strong>${r.name}</strong><small>${dot(r.row.platform)}${PLATFORMS[r.row.platform]}</small></li>`)}</ul></details>`}
      <div class="row foot"><a class="btn primary" href="#/categorias" data-new>Ver categorías</a><a class="btn" href="#/fuentes" data-new>Mis fuentes</a><button class="btn" id="more">Agregar más</button></div>`;
    root.querySelectorAll('[data-new]').forEach((a) => { a.onclick = () => { draft = fresh(); }; });
    $('#more', root).onclick = () => { draft = fresh(); show(); };
    if ($('#retry', root)) $('#retry', root).onclick = () => { draft.queue = failed.map((r) => r.row); draft.done = draft.done.filter((r) => r.status !== 'failed'); const before = draft.done; draft.done = []; sending().then(() => { draft.done = [...before, ...draft.done]; if (root.isConnected) show(); }); };
  }

  // --- 3b. GitHub Pages: una petición ya escrita que atiende la tarea ---
  async function github() {
    const queue = draft.queue, parts = [];
    let lines = [], size = 0;
    queue.forEach((x) => {
      const text = `agregar ${x.short || shortLink(x.url)}${x.feed ? ` ${x.feed}` : ''}`, cost = encodeURIComponent(text).length + 3;
      // GitHub no admite direcciones más largas: si no cabe, se reparte en varias peticiones.
      if (lines.length && (size + cost > 6000 || lines.length >= 200)) { parts.push(lines); lines = []; size = 0; }
      lines.push(text); size += cost;
    });
    parts.push(lines);
    await saveCategories(new Map(queue.map((x) => [x.key, x.key]))).catch((e) => toast(e.message));
    const url = (p) => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title: `RADAR: agregar ${p.length} ${p.length === 1 ? 'canal' : 'canales'}`, body: `\`\`\`\n${p.join('\n')}\n\`\`\`` })}`; // como código: GitHub avisaría a quien se llame igual que un @canal
    root.innerHTML = html`${head('Confirmar en GitHub', '', 'Volver a la revisión')}
      <ol class="steps"><li>Abre la petición: ya está escrita con ${plural(queue.length, 'canal', 'canales')}.</li><li>Pulsa «Create» en GitHub, con tu cuenta.</li><li>La tarea los comprueba y los agrega en unos minutos. El resultado aparece en Mis fuentes.</li></ol>
      <p class="note">${icon('warn')}<span>El repositorio es público: cualquiera puede ver qué canales sigues. No se envía nada más de tus favoritos.</span></p>
      <div class="parts">${parts.map((p, i) => html`<a class="btn primary" target="_blank" rel="noopener" href="${url(p)}" data-part="${i}">${icon('open')}${parts.length > 1 ? `Abrir petición ${i + 1} de ${parts.length} (${p.length})` : 'Abrir la petición en GitHub'}</a>`)}</div>
      <div class="row foot"><a class="btn" href="#/fuentes" id="finish">Ya la confirmé</a></div>`;
    $('#back', root).onclick = () => go('review');
    root.querySelectorAll('[data-part]').forEach((a) => {
      a.onclick = () => { const p = parts[a.dataset.part]; a.classList.remove('primary'); addPending(p.length > 3 ? `${p.length} canales` : p.map((l) => l.split(' ')[1]).join(', ')); };
    });
    $('#finish', root).onclick = () => { draft = fresh(); };
  }

  show();
  return null;
}
