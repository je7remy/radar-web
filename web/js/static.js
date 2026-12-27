// Modo GitHub Pages: responde lo mismo que la API usando data.json y el almacenamiento de este navegador.
import { ApiError, dayKey, state } from './core.js';

export const REPO = document.documentElement.dataset.repo || '';
const KEY = 'radar-estado';
let data = null, loadedAt = 0;

let mine = { pubs: {}, first: null, last: null, previous: null, tz: null, pending: [] };
try { mine = { ...mine, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* almacenamiento bloqueado */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* solo dura esta visita */ } };

/** El service worker deja aquí lo que se abrió desde un aviso con la página cerrada. */
async function collectOpened() {
  try {
    const box = await caches.open('radar-abiertos');
    for (const req of await box.keys()) {
      const key = decodeURIComponent(new URL(req.url).searchParams.get('id'));
      mine.pubs[key] = { ...mine.pubs[key], seen: true, read: true };
      await box.delete(req);
    }
    save();
  } catch { /* sin caché disponible */ }
}

async function load() {
  if (data && Date.now() - loadedAt < 30000) return;
  const res = await fetch('data.json', { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) { if (data) return; throw new ApiError('No se pudo cargar la lista de publicaciones', 0); }
  data = await res.json();
  loadedAt = Date.now();
  await collectOpened();
}

const keyOf = (s, i) => `${s.platform}:${i.external_id}`;
function pub(s, i) {
  const own = mine.pubs[keyOf(s, i)] || {};
  const isNew = !i.history && i.detected_at > mine.first, done = own.completed ?? !!i.history;
  return {
    id: i.id, title: i.title, url: i.url, thumbnail: i.thumbnail, published_at: i.published_at, detected_at: i.detected_at,
    is_new: isNew, read: own.read ?? !isNew, saved: !!own.saved, dismissed: !!own.dismissed, seen: own.seen ?? done, completed: done,
    reminder: !!i.reminder,
    source: { id: s.id, name: s.name, platform: s.platform, avatar: s.avatar },
  };
}
const byDate = (a, b) => (a.published_at < b.published_at ? 1 : a.published_at > b.published_at ? -1 : b.id - a.id);
const everything = () => data.sources.flatMap((s) => s.items.map((i) => pub(s, i))).sort(byDate);
const sourceJson = (s) => ({
  id: s.id, platform: s.platform, name: s.name, url: s.url, avatar: s.avatar, feed_url: null, paused: false, push: true,
  last_check_at: s.last_check_at, last_success_at: s.last_success_at, error: s.error, failures: s.error ? 1 : 0,
  publications: s.items.length, review_days: s.review_days ?? null,
});
const inbox = (p) => p.is_new && !p.dismissed;
const plain = (t) => t.toLowerCase();

function find(id) {
  for (const s of data.sources) for (const i of s.items) if (i.id === Number(id)) return [s, i];
  throw new ApiError('Esa publicación ya no existe', 404);
}
function patch(s, i, body) {
  mine.pubs[keyOf(s, i)] = { ...mine.pubs[keyOf(s, i)], ...body, ...(body.seen || body.completed ? { read: true, seen: true } : {}) };
}

function overview() {
  const now = new Date().toISOString();
  if (!mine.last || Date.now() - new Date(mine.last) > 30 * 60000) mine.previous = mine.last;
  mine.last = now;
  save();
  const today = dayKey(new Date());
  const monday = new Date(`${today}T12:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const week = monday.toISOString().slice(0, 10), pubs = everything();
  const failing = data.sources.filter((s) => s.error).length;
  return {
    today: pubs.filter((p) => dayKey(new Date(p.published_at)) >= today).length,
    week: pubs.filter((p) => dayKey(new Date(p.published_at)) >= week).length,
    pending: pubs.filter((p) => inbox(p) && !p.read).length, saved: pubs.filter((p) => p.saved).length,
    sources: { total: data.sources.length, active: data.sources.length, failing },
    previous_visit_at: mine.previous,
    since_visit: mine.previous ? pubs.filter((p) => p.detected_at >= mine.previous).length : null,
    worker: { at: data.generated_at, alive: Date.now() - new Date(data.generated_at) < 3 * 36e5 },
    timezone: state.tz, username: '', capabilities: { x: data.sources.some((s) => s.platform === 'x') },
  };
}

const STATUS = {
  read: (p) => p.read, unread: (p) => !p.read, unseen: (p) => !p.seen,
  started: (p) => p.seen && !p.completed, completed: (p) => p.completed,
};

function publications(q) {
  const get = (k) => q.get(k) || '';
  const text = plain(get('q')), start = Number(get('cursor')) || 0;
  const found = everything().filter((p) => {
    const day = dayKey(new Date(p.published_at));
    return (get('view') === 'all' || (get('view') === 'saved' ? p.saved : inbox(p)))
      && (!get('status') || STATUS[get('status')](p))
      && (!get('platform') || p.source.platform === get('platform'))
      && (!get('source_id') || p.source.id === Number(get('source_id')))
      && (!text || plain(p.title).includes(text) || plain(p.source.name).includes(text))
      && (!get('date_from') || day >= get('date_from')) && (!get('date_to') || day <= get('date_to'));
  });
  return { items: found.slice(start, start + 40), next: found.length > start + 40 ? String(start + 40) : null };
}

function calendar(q) {
  const days = {};
  everything().filter((p) => !q.get('platform') || p.source.platform === q.get('platform')).forEach((p) => {
    const day = dayKey(new Date(p.published_at));
    if (day.startsWith(q.get('month'))) (days[day] ||= []).push(p);
  });
  return { days, today: dayKey(new Date()) };
}

const latest = () => [...data.sources].sort((a, b) => a.name.localeCompare(b.name)).map((s) => {
  const items = s.items.map((i) => pub(s, i)).sort(byDate);
  return { source: sourceJson(s), items: items.slice(0, 10), last_seen: items.find((p) => p.seen) || null };
});

export async function staticApi(path, { method = 'GET', body } = {}) {
  if (path === 'session') {
    mine.first ||= new Date().toISOString();
    state.tz = mine.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
    save();
    return { authenticated: true };
  }
  await load();
  const [route, query] = path.split('?'), q = new URLSearchParams(query), [head, id, tail] = route.split('/');
  if (method === 'GET') {
    if (head === 'overview') return overview();
    if (head === 'calendar') return calendar(q);
    if (head === 'latest') return latest();
    if (head === 'publications') return publications(q);
    if (head === 'sources' && tail === 'checks') {
      const s = data.sources.find((x) => x.id === Number(id));
      return s ? [{ at: s.last_check_at, ok: !s.error, new: 0, message: s.error }] : [];
    }
    if (head === 'sources') return [...data.sources].sort((a, b) => a.name.localeCompare(b.name)).map(sourceJson);
    if (head === 'preferences') return { preferences: { push_mode: 'all' } };
  }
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

export function setTimezone(tz) { mine.tz = state.tz = tz; save(); }
