// Modo GitHub Pages: responde lo mismo que la API usando data.json y el almacenamiento de este navegador.
import { ApiError, dayKey, state } from './core.js';
import * as cloud from './cloud.js';
import { isMuted, merge } from './live.js';
import { EMPTY } from './topics.js';

export const REPO = document.documentElement.dataset.repo || '';
const KEY = 'radar-estado';
let data = null, loadedAt = 0;

let mine = { pubs: {}, first: null, last: null, previous: null, tz: null, pending: [], display: {}, quiet: {}, topics: {}, muted: {} };
try { mine = { ...mine, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* almacenamiento bloqueado */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* solo dura esta visita */ } };

/** El service worker deja aquí lo que se abrió desde un aviso con la página cerrada. */
async function collectOpened() {
  try {
    const box = await caches.open('radar-abiertos');
    for (const req of await box.keys()) {
      const key = decodeURIComponent(new URL(req.url).searchParams.get('id'));
      mine.pubs[key] = { ...mine.pubs[key], seen: true, read: true };
      cloud.note(key, { seen: true, read: true });
      await box.delete(req);
    }
    save();
  } catch { /* sin caché disponible */ }
}

async function load() {
  if (data && Date.now() - loadedAt < 30000) return;
  const [res, live] = await Promise.all([fetch('data.json', { cache: 'no-cache' }).catch(() => null), cloud.live().catch(() => null)]);
  if (!res?.ok) { if (data) return; throw new ApiError('No se pudo cargar la lista de publicaciones', 0); }
  const posts = live?.posts || data?.live || []; // sin conexión con la base se conserva lo último que dijo
  data = merge(await res.json(), posts);
  data.live = posts;
  data.checked_at = live?.checked && live.checked > data.generated_at ? live.checked : data.generated_at;
  loadedAt = Date.now();
  await collectOpened();
}

const keyOf = (s, i) => `${s.platform}:${i.external_id}`;
function pub(s, i) {
  const own = mine.pubs[keyOf(s, i)] || {};
  const isNew = !i.history && i.detected_at > mine.first, done = own.completed ?? !!i.history;
  return {
    id: i.id, title: i.title, url: i.url, thumbnail: i.thumbnail, published_at: i.published_at, detected_at: i.detected_at, text: i.text || null, media: i.media || null,
    is_new: isNew, read: own.read ?? !isNew, saved: !!own.saved, dismissed: !!own.dismissed, seen: own.seen ?? done, completed: done,
    kind: i.kind || (i.reminder ? 'reminder' : 'post'), muted: isMuted(data, mine.muted, s, i),
    source: { id: s.id, name: s.name, platform: s.platform, avatar: s.avatar },
  };
}
const byDate = (a, b) => (a.published_at < b.published_at ? 1 : a.published_at > b.published_at ? -1 : b.id - a.id);
const isPost = (p) => p.kind !== 'reminder'; // un recordatorio no es una publicación
const everything = () => data.sources.flatMap((s) => s.items.map((i) => pub(s, i))).sort(byDate);
const sourceJson = (s) => ({
  id: s.id, key: `${s.platform}:${s.external_id}`, handle: s.handle || null, added_at: s.added_at || null, platform: s.platform, name: s.name, url: s.url, avatar: s.avatar, feed_url: null, feed_host: null, next_check_at: (s.error && s.retry_at) || null,
  mode: s.mode || 'auto', review_days: s.review_days ?? 1, follows: s.follows || [], paused: false, push: !mine.muted[`${s.platform}:${s.external_id}`],
  last_check_at: s.last_check_at, last_success_at: s.last_success_at, error: s.error, failures: s.error ? 1 : 0,
  publications: s.items.filter((i) => (i.kind || 'post') !== 'reminder' && !i.reminder).length,
});
const inbox = (p) => p.is_new && !p.dismissed && !p.muted; // Notificaciones: solo lo que avisa
const plain = (t) => t.toLowerCase();

function find(id) {
  for (const s of data.sources) for (const i of s.items) if (i.id === Number(id)) return [s, i];
  throw new ApiError('Esa publicación ya no existe', 404);
}
function patch(s, i, body) {
  const change = { ...body, ...(body.seen || body.completed ? { read: true, seen: true } : {}) };
  mine.pubs[keyOf(s, i)] = { ...mine.pubs[keyOf(s, i)], ...change };
  cloud.note(keyOf(s, i), change);
}

// --- Lo que comparten los dispositivos con la misma cuenta ---
const SETTINGS = {
  prefs: [() => ({ tz: mine.tz, display: mine.display, quiet: mine.quiet }), (v) => { mine.display = v.display || {}; mine.quiet = v.quiet || {}; if (v.tz) mine.tz = state.tz = v.tz; }],
  muted: [() => mine.muted, (v) => { mine.muted = v || {}; }], // canales de los que no se avisa
  topics: [() => mine.topics, (v) => { mine.topics = v; }],
  first: [() => mine.first, (v) => { if (v < mine.first) mine.first = v; }], // desde cuándo cuenta algo como nuevo: la fecha más antigua
};
const shared = (name) => cloud.note(`set:${name}`, SETTINGS[name][0]());
const filled = (v) => (typeof v === 'string' ? v : Object.values(v || {}).some((x) => x && (typeof x !== 'object' || Object.values(x).some((y) => y !== null))));
cloud.connect({
  /** Primera unión: de este navegador se sube lo marcado, y las categorías se combinan. */
  everything(rows) {
    const remote = new Map(rows.map((r) => [r.key, r.value])), up = {};
    Object.entries(mine.pubs).forEach(([key, own]) => {
      const theirs = remote.get(key), part = theirs ? Object.fromEntries(Object.entries(own).filter(([k, v]) => v && !theirs[k])) : own;
      if (Object.keys(part).length) up[key] = part;
    });
    if (filled(mine.topics)) {
      const theirs = remote.get('set:topics');
      if (theirs) restore({ radar: 1, pubs: {}, topics: theirs });
      up['set:topics'] = mine.topics;
    }
    if (!remote.has('set:muted') && filled(mine.muted)) up['set:muted'] = mine.muted;
    if (!remote.has('set:prefs')) up['set:prefs'] = SETTINGS.prefs[0]();
    if (!remote.has('set:first') || mine.first < remote.get('set:first')) up['set:first'] = mine.first;
    return up;
  },
  apply(rows) {
    const before = JSON.stringify(mine), waiting = cloud.waiting();
    rows.forEach(({ key, value }) => {
      if (!key.startsWith('set:')) mine.pubs[key] = { ...mine.pubs[key], ...value, ...waiting[key] };
      else if (!(key in waiting)) SETTINGS[key.slice(4)]?.[1](value);
    });
    const changed = before !== JSON.stringify(mine);
    if (changed) save();
    return changed;
  },
});

export const mutedKeys = () => Object.keys(mine.muted);
const display = () => ({ start: '', per_channel: 10, group_inbox: false, ...mine.display });
export const preferences = () => ({ push_mode: 'all', timezone: state.tz, quiet_start: null, quiet_end: null, ...mine.quiet, display: display() });

function overview() {
  const now = new Date().toISOString();
  if (!mine.last || Date.now() - new Date(mine.last) > 30 * 60000) mine.previous = mine.last;
  mine.last = now;
  save();
  const today = dayKey(new Date());
  const monday = new Date(`${today}T12:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const week = monday.toISOString().slice(0, 10), entries = everything(), pubs = entries.filter(isPost);
  const failing = data.sources.filter((s) => s.error).length;
  return {
    today: pubs.filter((p) => dayKey(new Date(p.published_at)) >= today).length,
    week: pubs.filter((p) => dayKey(new Date(p.published_at)) >= week).length,
    pending: entries.filter((p) => inbox(p) && !p.read).length, saved: pubs.filter((p) => p.saved).length,
    sources: { total: data.sources.length, active: data.sources.length, failing },
    previous_visit_at: mine.previous,
    since_visit: mine.previous ? pubs.filter((p) => p.is_new && p.detected_at >= mine.previous).length : null,
    worker: { at: data.checked_at, alive: Date.now() - new Date(data.checked_at) < 3 * 36e5 },
    notifier: { at: null, alive: true }, quota: null, x_usage: data.usage?.x || null, display: display(),
    timezone: state.tz, username: '', capabilities: { x: data.sources.some((s) => s.platform === 'x') },
  };
}

const STATUS = {
  read: (p) => p.read, unread: (p) => !p.read, unseen: (p) => !p.seen,
  started: (p) => p.seen && !p.completed, completed: (p) => p.completed,
};

function publications(q) {
  const get = (k) => q.get(k) || '';
  const only = get('sources') && new Set(get('sources').split(',').map(Number)), text = plain(get('q')), start = Number(get('cursor')) || 0;
  const found = everything().filter((p) => {
    const day = dayKey(new Date(p.published_at));
    return (get('view') === 'all' ? isPost(p) || get('source_id') : get('view') === 'saved' ? p.saved : inbox(p))
      && (!get('status') || STATUS[get('status')](p))
      && (!get('platform') || p.source.platform === get('platform'))
      && (!only || only.has(p.source.id)) && (!get('saved') || p.saved)
      && (!get('source_id') || p.source.id === Number(get('source_id')))
      && (!text || plain(p.title).includes(text) || plain(p.text || '').includes(text) || plain(p.source.name).includes(text))
      && (!get('date_from') || day >= get('date_from')) && (!get('date_to') || day <= get('date_to'));
  });
  return { items: found.slice(start, start + 40), next: found.length > start + 40 ? String(start + 40) : null };
}

function calendar(q) {
  const days = {};
  everything().filter(isPost).filter((p) => !q.get('platform') || p.source.platform === q.get('platform')).forEach((p) => {
    const day = dayKey(new Date(p.published_at));
    if (day.startsWith(q.get('month'))) (days[day] ||= []).push(p);
  });
  return { days, today: dayKey(new Date()) };
}

const latest = (per) => [...data.sources].sort((a, b) => a.name.localeCompare(b.name)).map((s) => {
  const items = s.items.map((i) => pub(s, i)).sort(byDate), posts = items.filter(isPost);
  return { source: sourceJson(s), items: posts.slice(0, per), last_seen: posts.find((p) => p.seen) || null, reminder: items.find((p) => !isPost(p)) || null };
});

/** Datos reales de cada canal para clasificarlo, más lo que haya decidido el usuario en este navegador. */
function topicData() {
  const week = new Date(Date.now() - 7 * 864e5).toISOString();
  return { config: mine.topics || {}, sources: [...data.sources].sort((a, b) => a.name.localeCompare(b.name)).map((s) => {
    const posts = s.items.map((i) => pub(s, i)).filter(isPost).sort(byDate);
    return { id: s.id, key: `${s.platform}:${s.external_id}`, platform: s.platform, name: s.name, url: s.url, avatar: s.avatar, handle: s.handle || null,
      listed: s.category || null, description: s.about || '', sample: s.sample || '', topics: s.topics || [], titles: posts.slice(0, 30).map((p) => p.title),
      recent: posts.filter((p) => new Date(p.published_at).toISOString() >= week).length, unread: posts.filter((p) => p.is_new && !p.dismissed && !p.read).length, last_at: posts[0]?.published_at || null };
  }) };
}
/** Resultado de la última petición que atendió la tarea de GitHub. */
export const lastRequest = () => data?.requests?.[0] || null;

/** Copia de seguridad: el mismo formato que admite la versión con servidor. */
export function backup() {
  const pubs = {};
  data.sources.forEach((s) => s.items.map((i) => [i, pub(s, i)]).filter(([, p]) => isPost(p)).forEach(([i, p]) => {
    const flags = Object.fromEntries(['seen', 'completed', 'saved'].filter((k) => p[k]).map((k) => [k, true]));
    if (Object.keys(flags).length) pubs[keyOf(s, i)] = flags;
  }));
  return { radar: 1, timezone: state.tz, pubs, topics: { ...EMPTY, ...mine.topics }, sources: data.sources.map((s) => ({ platform: s.platform, url: s.url, name: s.name, review_days: s.review_days ?? 1 })) };
}
export function restore(copy) {
  if (copy?.radar !== 1 || typeof copy.pubs !== 'object') throw new ApiError('Ese archivo no es una copia de RADAR', 400);
  let marked = 0;
  Object.entries(copy.pubs).forEach(([key, flags]) => {
    ['seen', 'completed', 'saved'].filter((k) => flags[k] === true && !mine.pubs[key]?.[k]).forEach((k) => { mine.pubs[key] = { ...mine.pubs[key], [k]: true }; cloud.note(key, { [k]: true }); marked += 1; });
  });
  if (copy.topics?.v === 1) { // lo decidido en este navegador manda sobre la copia
    const here = { ...EMPTY, ...mine.topics }, ids = new Set(here.added.map((c) => c.id)), both = (k) => ({ ...copy.topics[k], ...here[k] });
    mine.topics = { ...here, names: both('names'), merged: both('merged'), assign: both('assign'), added: [...here.added, ...(copy.topics.added || []).filter((c) => !ids.has(c.id))], dismissed: [...new Set([...here.dismissed, ...(copy.topics.dismissed || [])])] };
    shared('topics');
  }
  save();
  return marked;
}

export async function staticApi(path, { method = 'GET', body } = {}) {
  if (path === 'session') {
    mine.first ||= new Date().toISOString();
    state.tz = mine.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
    save();
    // Primero lo de los demás dispositivos; con mala conexión se abre igual y se actualiza después.
    if (cloud.signedIn()) await Promise.race([cloud.sync().catch(() => {}), new Promise((r) => { setTimeout(r, 2500); })]);
    return { authenticated: true };
  }
  await load();
  const [route, query] = path.split('?'), q = new URLSearchParams(query), [head, id, tail] = route.split('/');
  if (method === 'GET') {
    if (head === 'overview') return overview();
    if (head === 'calendar') return calendar(q);
    if (head === 'latest') return latest(Number(q.get('per')) || 10);
    if (head === 'publications') return publications(q);
    if (head === 'sources' && tail === 'checks') {
      const s = data.sources.find((x) => x.id === Number(id));
      return s ? [{ at: s.last_check_at, ok: !s.error, new: 0, message: s.error }] : [];
    }
    if (head === 'sources') return [...data.sources].sort((a, b) => a.name.localeCompare(b.name)).map(sourceJson);
    if (route === 'push/key') return cloud.pushKey();
    if (head === 'preferences') return { preferences: preferences(), devices: cloud.signedIn() ? await cloud.devices().catch(() => null) : [] };
    if (head === 'topics') return topicData();
  }
  if (route === 'push/devices') return cloud.addDevice(body);
  if (route === 'push/test') return cloud.pushTest(body.endpoint);
  if (route.startsWith('push/devices/') && method === 'DELETE') return cloud.removeDevice(tail);
  if (route === 'preferences' && method === 'PATCH') {
    if (body.display) mine.display = body.display;
    if ('quiet_start' in body) mine.quiet = { quiet_start: body.quiet_start, quiet_end: body.quiet_end };
    if (body.timezone) mine.tz = state.tz = body.timezone;
    save();
    shared('prefs');
    return preferences();
  }
  if (head === 'sources' && method === 'PATCH' && typeof body.push === 'boolean') {
    const s = data.sources.find((x) => x.id === Number(id));
    if (!s) throw new ApiError('Esa fuente ya no existe', 404);
    mine.muted = { ...mine.muted, [`${s.platform}:${s.external_id}`]: true };
    if (body.push) delete mine.muted[`${s.platform}:${s.external_id}`];
    save();
    shared('muted');
    return sourceJson(s);
  }
  if (route === 'topics') { mine.topics = body; save(); shared('topics'); return body; }
  if (route === 'publications/read-all') {
    let updated = 0;
    data.sources.forEach((s) => s.items.forEach((i) => { if (!pub(s, i).read) { patch(s, i, { read: true }); updated += 1; } }));
    save();
    return { updated };
  }
  if (route === 'publications/complete-all') {
    let updated = 0;
    data.sources.forEach((s) => s.items.forEach((i) => { if (!pub(s, i).completed) { patch(s, i, { completed: true }); updated += 1; } }));
    save();
    return { updated };
  }
  if (head === 'publications' && tail === 'complete-until') {
    const [s, limit] = find(id);
    const older = s.items.filter((i) => i.published_at <= limit.published_at && !pub(s, i).completed);
    older.forEach((i) => patch(s, i, { completed: true }));
    save();
    return { updated: older.length };
  }
  if (head === 'publications' && method === 'PATCH') {
    const [s, i] = find(id);
    patch(s, i, body);
    save();
    return pub(s, i);
  }
  throw new ApiError('Esto no está disponible en la versión de GitHub Pages', 400);
}

/** Cambios pedidos hace menos de 15 minutos que la lista publicada todavía no refleja. */
export function pendingChanges() {
  const published = Date.parse(data?.changed_at || 0);
  mine.pending = mine.pending.filter((c) => Date.now() - c.at < 15 * 60000 && c.at > published);
  save();
  return mine.pending.map((c) => c.text);
}
export function addPending(text) { mine.pending.push({ text, at: Date.now() }); save(); }
