// Cuenta y sincronización de la versión de GitHub Pages, con Supabase. La clave de aquí es pública por diseño:
// cada fila solo la puede leer o cambiar su dueño, y eso lo decide la base de datos.
export const CLOUD = {
  url: 'https://workqjfdvosxqljqhzzd.supabase.co',
  publishable: 'sb_publishable_7LKb1wiU-8hIRB5xBd-nzA_u0GgHx3S', // identifica la página, no da acceso a nada  gitleaks:allow
};
const KEY = 'radar-nube', EMPTY = { session: null, cursor: null, dirty: {}, joined: false, expired: false, at: null };

// Siempre desde el almacenamiento: puede haber varias pestañas abiertas.
const read = () => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...EMPTY }; } };
const write = (patch) => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })); } catch { /* almacenamiento bloqueado */ } };
const alone = (name, fn) => (navigator.locks ? navigator.locks.request(`radar-${name}`, fn) : fn());

export const account = () => { const { session, expired, at, dirty } = read(); return session ? { email: session.email, at, waiting: Object.keys(dirty).length } : { email: null, expired }; };
export const signedIn = () => Boolean(read().session);

const MESSAGES = [
  [/invalid login credentials/i, 'El correo o la contraseña no coinciden.'], [/email not confirmed/i, 'Falta confirmar el correo. Abre el enlace que te enviamos.'],
  [/ya existe una cuenta|database error saving/i, 'RADAR ya tiene una cuenta y solo admite una. Entra con ella.'], [/already registered/i, 'Ese correo ya tiene cuenta. Entra con ella.'],
  [/password.*(least|short|weak)|weak_password/i, 'La contraseña es demasiado corta o fácil. Usa 10 caracteres o más.'], [/not authorized/i, 'Usa el mismo correo de tu cuenta de Supabase: es el único al que puede escribir.'],
  [/rate limit|too many|security purposes/i, 'Demasiados intentos seguidos. Espera un rato y vuelve a probar.'], [/signups? not allowed/i, 'El registro está cerrado. Entra con tu cuenta.'], [/different from the old/i, 'La contraseña nueva debe ser distinta de la anterior.'],
];
async function call(path, { method = 'POST', body, token, headers, keepalive } = {}) {
  let res;
  try {
    res = await fetch(CLOUD.url + path, { method, keepalive, body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(path.includes('/functions/') ? 90000 : 15000),
      headers: { apikey: CLOUD.publishable, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers } });
  } catch { throw Object.assign(new Error('No hay conexión con la base de datos.'), { status: 0 }); }
  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  const text = `${data?.error_code || ''} ${data?.msg || data?.message || data?.error_description || data?.error || ''}`;
  throw Object.assign(new Error(MESSAGES.find(([re]) => re.test(text))?.[1] || `La base de datos respondió ${res.status}.`), { status: res.status });
}

const keep = (s) => write({ session: { access: s.access_token, refresh: s.refresh_token, until: Date.now() + (Number(s.expires_in) || 3600) * 1000, email: s.user?.email || read().session?.email || '' }, expired: false });

/** Token vigente. Si la sesión ya no sirve, se cierra sin perder lo que faltaba por subir. */
async function token() {
  const now = read().session;
  if (!now) throw Object.assign(new Error('Entra en tu cuenta.'), { status: 401 });
  if (now.until - Date.now() > 60000) return now.access;
  return alone('sesion', async () => {
    const { session } = read(); // otra pestaña pudo renovarla mientras tanto
    if (!session) throw Object.assign(new Error('Entra en tu cuenta.'), { status: 401 });
    if (session.until - Date.now() > 60000) return session.access;
    try { keep(await call('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.refresh } })); } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.status !== 429) { write({ session: null, expired: true }); throw Object.assign(new Error('Tu sesión terminó. Vuelve a entrar.'), { status: 401 }); }
      throw e;
    }
    return read().session.access;
  });
}
const mine = async (path, options) => call(path, { ...options, token: await token() });

const here = () => encodeURIComponent(location.origin + location.pathname);
export async function signIn(email, password) { keep(await call('/auth/v1/token?grant_type=password', { body: { email, password } })); }
/** Devuelve true si ya se puede usar; false si antes hay que confirmar el correo. */
export async function signUp(email, password) {
  const s = await call(`/auth/v1/signup?redirect_to=${here()}`, { body: { email, password } });
  if (s.access_token) keep(s);
  return Boolean(s.access_token);
}
export const forgot = (email) => call(`/auth/v1/recover?redirect_to=${here()}`, { body: { email } });
export const newPassword = (password) => mine('/auth/v1/user', { method: 'PUT', body: { password } });
export async function signOut() {
  await sync().catch(() => {});
  await mine('/auth/v1/logout?scope=local').catch(() => {});
  try { localStorage.removeItem(KEY); } catch { /* nada guardado */ }
}

/** Al volver desde un enlace del correo, la sesión viene en la dirección. Devuelve 'recovery', 'signup', 'error' o ''. */
export async function fromEmail() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (!q.has('access_token') && !q.has('error_description')) return '';
  history.replaceState(null, '', `${location.pathname}#/configuracion`); // que no quede en el historial
  if (!q.has('access_token')) return 'error';
  try {
    const user = await call('/auth/v1/user', { method: 'GET', token: q.get('access_token') });
    keep({ access_token: q.get('access_token'), refresh_token: q.get('refresh_token'), expires_in: q.get('expires_in'), user });
    return q.get('type') || 'signup';
  } catch { return 'error'; }
}

// --- Sincronización ---
let store = null, timer = null;
/** static.js da acceso a su estado: `apply(filas)`, `everything(filas)` para la primera unión y `changed()`. */
export const connect = (adapter) => { store = adapter; };

/** Anota un cambio local. Los de una publicación se unen campo a campo; los ajustes, enteros. */
export function note(key, value) {
  const { session, expired, dirty } = read();
  if (!session && !expired) return;
  dirty[key] = key.startsWith('set:') ? value : { ...dirty[key], ...value };
  write({ dirty });
  clearTimeout(timer);
  timer = setTimeout(() => sync().catch(() => {}), 700);
}
export const waiting = () => read().dirty;

async function push(keepalive) {
  const { dirty } = read(), keys = Object.keys(dirty);
  for (let i = 0; i < keys.length; i += 400) {
    const part = Object.fromEntries(keys.slice(i, i + 400).map((k) => [k, dirty[k]]));
    await mine('/rest/v1/rpc/merge_state', { body: { patches: part }, keepalive });
    const left = read().dirty; // lo que cambió mientras se enviaba sigue pendiente
    Object.entries(part).forEach(([k, v]) => { if (JSON.stringify(left[k]) === JSON.stringify(v)) delete left[k]; });
    write({ dirty: left });
  }
}
async function pull(cursor) {
  const rows = [];
  let from = cursor;
  for (;;) {
    const page = await mine(`/rest/v1/state?select=key,value,updated_at&order=updated_at,key&limit=1000${from ? `&updated_at=gt.${encodeURIComponent(from)}` : ''}`, { method: 'GET' });
    rows.push(...page);
    if (page.length < 1000) return rows;
    from = page.at(-1).updated_at;
  }
}

/** Sube lo pendiente y trae lo de los demás dispositivos. Devuelve true si algo cambió aquí. */
export function sync() {
  if (!signedIn()) return Promise.resolve(false);
  return alone('nube', async () => {
    const { joined, cursor } = read();
    if (joined) await push();
    // Unos segundos de margen, por si otra escritura terminó después con una hora anterior.
    const rows = await pull(joined && cursor ? new Date(Date.parse(cursor) - 10000).toISOString() : null);
    if (!joined) { // primera vez en este navegador: se une lo suyo con lo de la cuenta
      write({ dirty: { ...store.everything(rows), ...read().dirty } });
      await push();
    }
    const changed = store.apply(rows);
    write({ joined: true, at: new Date().toISOString(), cursor: rows.at(-1)?.updated_at || cursor });
    if (changed) dispatchEvent(new Event('radar:synced'));
    return changed;
  });
}
/** Al salir de la página: lo último que se marcó no espera a la próxima visita. */
export function flush() {
  const { session, joined, dirty } = read();
  if (!session || !joined || session.until < Date.now() || !Object.keys(dirty).length) return;
  clearTimeout(timer);
  push(true).catch(() => {});
}

// --- Novedades al momento ---
/** Videos que YouTube comunicó y que la lista publicada quizá no trae. No hace falta cuenta: son datos públicos. */
export async function live() {
  const get = (path) => fetch(`${CLOUD.url}/rest/v1/${path}`, { headers: { apikey: CLOUD.publishable }, signal: AbortSignal.timeout?.(4000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
  const [posts, [pulse]] = await Promise.all([get('posts?select=n,id,channel_id,title,published_at,detected_at&order=n.desc&limit=300'), get('pulse?select=checked_at')]);
  return { posts, checked: pulse?.checked_at || null };
}

// --- Avisos con RADAR cerrado ---
export const pushKey = () => mine('/functions/v1/avisos', { body: { action: 'key' } });
export const pushTest = (endpoint) => mine('/functions/v1/avisos', { body: { action: 'test', endpoint } });
export const devices = () => mine('/rest/v1/devices?select=id,endpoint,label,active,created_at&order=created_at', { method: 'GET' });
export async function addDevice({ endpoint, keys, label, replaces }) {
  if (replaces) await mine(`/rest/v1/devices?endpoint=eq.${encodeURIComponent(replaces)}`, { method: 'DELETE' }).catch(() => {});
  await mine('/rest/v1/devices?on_conflict=endpoint', { body: { endpoint, p256dh: keys.p256dh, auth: keys.auth, label, active: true }, headers: { Prefer: 'resolution=merge-duplicates' } });
}
export const removeDevice = (id) => mine(`/rest/v1/devices?id=eq.${Number(id)}`, { method: 'DELETE' });
