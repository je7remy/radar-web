// Categorías del usuario: carga, guarda y ofrece los controles que comparten varias pantallas.
import { PLATFORMS, api, closeDialog, dialog, html, icon, toast } from './core.js';
import { CANDIDATES, EMPTY, addCategory, assign, equivalent, manual, organize, unassign } from './topics.js';
import { $ } from './ui.js';

let memo = null;
const build = ({ config, sources }) => { const full = { ...EMPTY, ...config }; return { at: Date.now(), config: full, sources, org: organize(sources, full) }; };

/** { config, sources, org }. Se recalcula como mucho una vez por minuto. */
export async function topics(force = false) {
  if (force || !memo || Date.now() - memo.at > 60000) memo = build(await api('topics'));
  return memo;
}
export const forget = () => { memo = null; };

/** Aplica un cambio sobre lo último guardado, para no pisar lo hecho en otro dispositivo. */
export async function change(edit) {
  const fresh = await api('topics'), next = edit({ ...EMPTY, ...fresh.config });
  memo = build({ config: await api('topics', { method: 'PUT', body: next }), sources: fresh.sources });
  return memo;
}

export const byName = (cats) => [...cats.values()].sort((a, b) => (a.id === 'otros') - (b.id === 'otros') || a.name.localeCompare(b.name));
/** Temas reconocibles que el usuario todavía no tiene como categoría. */
export const spare = (config, cats) => CANDIDATES.filter((c) => !cats.has(c.id) && !config.merged[c.id] && !equivalent(c.name, config));

export const categoryOptions = ({ config, org }, selected, first) => html`${first && html`<option value="">${first}</option>`}${
  byName(org.cats).map((c) => html`<option value="${c.id}" ${c.id === selected && 'selected'}>${c.name}</option>`)}<optgroup label="Crear y usar">${
  spare(config, org.cats).map((c) => html`<option value="${c.id}">${c.name}</option>`)}</optgroup>`;

/** Si lo elegido era un tema por crear, lo crea. */
export const ensure = (config, id) => {
  const c = CANDIDATES.find((k) => k.id === id);
  return c && !config.added.some((a) => a.id === id) ? addCategory(config, c) : config;
};
const slim = (config) => ({ ...config, added: config.added.map(({ id, name, words }) => ({ id, name, ...(words && !CANDIDATES.some((c) => c.id === id) && { words }) })) });
export const place = (key, main, more) => change((c) => slim(assign(ensure(c, main), key, main, more)));
export const adopt = (proposal) => change((c) => slim(addCategory(c, proposal)));
export const edit = (fn) => change((c) => slim(fn(c)));

const list = (words) => words.map((w) => `«${w}»`).join(', ');
/** Por qué está donde está, con lo que de verdad se encontró. */
export function why(s, r) {
  if (r.level === 'manual') return 'La elegiste tú.';
  if (r.level === 'listed') return 'Viene de tu lista de canales.';
  if (r.twin) return `Porque se llama igual que tu canal de ${PLATFORMS[r.twin]}.`;
  const sure = { high: 'Confianza alta', medium: 'Confianza media: revísala si no encaja', low: 'Sin datos suficientes para decidir' }[r.level];
  const facts = [r.words.length && `por ${list(r.words)}`, r.official && 'por el tema oficial de YouTube'].filter(Boolean).join(' y ');
  if (!r.main && !facts) return s.titles.length ? 'Sus títulos no apuntan a ningún tema conocido.' : 'La plataforma no da datos de este canal.';
  if (r.level === 'low') return r.words.length ? `Solo coincide ${list(r.words)}, y no basta para decidir.` : `${sure}.`;
  return `${sure}${facts && `, ${facts}`}.`;
}

export const catTag = (cat) => cat && html`<span class="cat-tag">${icon(cat.icon)}${cat.name}</span>`;

/** Diálogo para cambiar la categoría de un canal. */
export async function pickCategory(source, done) {
  const data = await topics(), s = data.sources.find((x) => x.id === source.id), r = data.org.result.get(s.key), more = new Set(r.more);
  const el = dialog(html`<form id="pick"><div class="row between"><h2>Categoría de ${s.name}</h2><button type="button" class="act" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <p class="muted">${why(s, r)}</p>
    <label class="field block"><span>Principal</span><select name="main" required>${categoryOptions(data, r.main, r.main ? '' : 'Elige una')}</select></label>
    <fieldset class="field block"><legend>También aparece en</legend><div class="checks-grid">${byName(data.org.cats).filter((c) => c.id !== 'otros').map((c) => html`<label class="tick"><input type="checkbox" name="more" value="${c.id}" ${more.has(c.id) && 'checked'}><span>${c.name}</span></label>`)}</div></fieldset>
    <div class="row end sheet-actions">${manual(s, data.config) && html`<button type="button" class="btn" id="auto">Volver a automática</button>`}<button class="btn primary">Guardar</button></div></form>`);
  $('[data-close]', el).onclick = closeDialog;
  const run = (fn, message) => fn().then(() => { closeDialog(); toast(message); done(); }).catch((e) => toast(e.message));
  $('form', el).onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    run(() => place(s.key, f.get('main'), f.getAll('more')), 'Categoría guardada');
  };
  if ($('#auto', el)) $('#auto', el).onclick = () => run(() => edit((c) => unassign(s.handle ? unassign(c, `${s.platform}:${s.handle.toLowerCase()}`) : c, s.key)), 'RADAR vuelve a decidir la categoría');
}
