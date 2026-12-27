// Reconoce enlaces y favoritos. Todo ocurre en este dispositivo: no hay ninguna petición de red.
// El servidor vuelve a validar cada enlace; tests/enlaces.json comprueba que ambos opinan lo mismo.

const HOSTS = {
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'],
  rumble: ['rumble.com', 'www.rumble.com'],
  x: ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
};
/** Servicios con canales que RADAR todavía no sabe seguir. Se nombran para no perderlos de vista. */
const OTHERS = {
  'twitch.tv': 'Twitch', 'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'facebook.com': 'Facebook', 'kick.com': 'Kick', 'odysee.com': 'Odysee',
  'vimeo.com': 'Vimeo', 'dailymotion.com': 'Dailymotion', 'reddit.com': 'Reddit', 'threads.net': 'Threads', 'threads.com': 'Threads', 'bsky.app': 'Bluesky',
  't.me': 'Telegram', 'patreon.com': 'Patreon', 'bitchute.com': 'BitChute', 'soundcloud.com': 'SoundCloud', 'open.spotify.com': 'Spotify',
};
const X_PAGES = new Set(['home', 'explore', 'search', 'i', 'settings', 'messages', 'notifications', 'hashtag', 'intent', 'share', 'login', 'signup', 'tos', 'privacy', 'compose', 'jobs', 'about', 'download']);
const YT_PAGES = new Set(['feed', 'results', 'premium', 'gaming', 'account', 'trending', 'hashtag', 't', 'about', 'ads', 'creators', 'redirect', 'reporthistory', 'paid_memberships', 'upload', 'signin', 'logout', 'music', 'kids', 'howyoutubeworks', 'yt', 'intl', 'new', 'tv', 'post', 'source', 'channel', 'user', 'c', 'oembed', 'embed', 'live']);
const YT_TABS = new Set(['videos', 'shorts', 'streams', 'playlists', 'community', 'about', 'featured', 'channels', 'podcasts', 'releases', 'store', 'search', 'live', 'posts', 'courses', 'membership', 'join']);

const channel = (platform, id, url, extra) => ({ kind: 'channel', platform, key: `${platform}:${id}`, url, ...extra });
const skip = (kind, platform) => ({ kind, platform });

/** Los enlaces intermedios (Google, consentimiento de cookies) llevan dentro la dirección real. */
function unwrap(url) {
  const host = url.hostname.replace(/^www\./, '');
  const inside = host === 'consent.youtube.com' ? url.searchParams.get('continue')
    : /^google\.[a-z.]+$/.test(host) && url.pathname === '/url' ? url.searchParams.get('q') || url.searchParams.get('url')
      : /(^|\.)youtube\.com$/.test(host) && url.pathname === '/redirect' ? url.searchParams.get('q')
        : /(^|\.)youtube\.com$/.test(host) && url.pathname === '/attribution_link' ? new URL(url.searchParams.get('u') || '/', 'https://www.youtube.com').href : null;
  return inside && /^https?:\/\//.test(inside) ? new URL(inside) : url;
}

function youtube(url, path) {
  if (url.hostname === 'youtu.be') return skip(path[0] ? 'video' : 'page', 'youtube');
  const [first = '', second] = path, low = first.toLowerCase();
  if (/^@[^\s/?#@]{2,60}$/.test(first)) return channel('youtube', first.toLowerCase(), `https://www.youtube.com/${encodeURIComponent(first).replace('%40', '@')}`, { short: first, handle: first });
  if (low === 'channel' && /^UC[\w-]{22}$/.test(second || '')) return channel('youtube', second, `https://www.youtube.com/channel/${second}`, { short: second });
  if (low === 'user' && second) return channel('youtube', `user/${second.toLowerCase()}`, `https://www.youtube.com/user/${encodeURIComponent(second)}`);
  if (low === 'c' && second) return channel('youtube', `c/${second.toLowerCase()}`, `https://www.youtube.com/c/${encodeURIComponent(second)}`, { old: true });
  if (low === 'shorts') return skip('short', 'youtube');
  if (low === 'playlist') return skip('playlist', 'youtube');
  if (['watch', 'embed', 'v', 'live', 'clip'].includes(low)) return skip('video', 'youtube');
  if (low === 'post') return skip('post', 'youtube');
  // youtube.com/Nombre: dirección antigua de canal. Solo YouTube sabe si aún existe.
  if (/^[\w.-]{3,60}$/.test(first) && !YT_PAGES.has(low) && (!second || YT_TABS.has(second.toLowerCase()))) return channel('youtube', `c/${low}`, `https://www.youtube.com/c/${first}`, { old: true });
  return skip('page', 'youtube');
}

function rumble(path) {
  const [first = '', name] = path;
  if ((first === 'c' || first === 'user') && /^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,99}$/u.test(name || '')) return channel('rumble', `${first}/${name.toLowerCase()}`, `https://rumble.com/${first}/${encodeURIComponent(name)}`);
  if (/^v[0-9a-z]{4,12}(-|\.html|$)/.test(first) || first === 'embed') return skip('video', 'rumble');
  if (first === 'shorts') return skip('short', 'rumble');
  return skip(first === 'playlists' ? 'playlist' : 'page', 'rumble');
}

function x(path) {
  const [name = '', section, id] = path;
  if (!/^[A-Za-z0-9_]{1,15}$/.test(name) || X_PAGES.has(name.toLowerCase())) return skip('page', 'x');
  if (section === 'status' && id) return skip('post', 'x');
  return channel('x', name.toLowerCase(), `https://x.com/${name}`, { handle: `@${name}` });
}

/** Qué es un enlace: { kind: channel | video | short | playlist | post | page | unsupported | other | invalid, … } */
export function recognize(raw) {
  const text = String(raw || '').trim();
  if (/^UC[\w-]{22}$/.test(text)) return recognize(`https://www.youtube.com/channel/${text}`);
  if (/^@[^\s/?#@]{2,60}$/.test(text)) return recognize(`https://www.youtube.com/${text}`);
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return { kind: /^(https?):/.test(url.protocol) ? 'invalid' : 'other' };
    url = unwrap(url);
  } catch { return { kind: 'invalid' }; }
  const host = url.hostname.toLowerCase();
  let path;
  try { path = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { return { kind: 'invalid' }; }
  if (HOSTS.youtube.includes(host)) return youtube(url, path);
  if (HOSTS.rumble.includes(host)) return rumble(path);
  if (HOSTS.x.includes(host)) return x(path);
  const other = Object.keys(OTHERS).find((h) => host === h || host.endsWith(`.${h}`));
  return other ? { kind: 'unsupported', service: OTHERS[other] } : { kind: 'other' };
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITY[e.toLowerCase()] ?? all;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const tidy = (s) => decode(s).replace(/\s+/g, ' ').trim();

/** Lee el HTML que exportan Chrome, Firefox, Edge, Brave y otros (formato Netscape). Devuelve null si no lo es. */
export function parseBookmarks(text) {
  if (!/NETSCAPE-Bookmark-file/i.test(text.slice(0, 2000)) && !/<DL\b[\s\S]*<A\b[^>]*HREF/i.test(text)) return null;
  const found = [], folders = [];
  let heading = null;
  // Se recorre como texto: nada del archivo se ejecuta ni se inserta en la página.
  for (const [, tag, attrs, body] of text.matchAll(/<(\/DL|DL|H3|A)\b((?:[^>"']|"[^"]*"|'[^']*')*)>([^<]*)/gi)) {
    const name = tag.toUpperCase();
    if (name === 'H3') heading = tidy(body);
    else if (name === 'DL') { folders.push(heading); heading = null; } else if (name === '/DL') folders.pop();
    else {
      const href = /\bHREF\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      if (href) found.push({ url: decode(href[1] ?? href[2] ?? href[3]).trim(), title: tidy(body), folder: folders.filter(Boolean).join(' / ') });
    }
  }
  return found;
}

/** Enlaces pegados a mano, separados por espacios, comas o líneas. */
export const parseLinks = (text) => text.split(/[\s,;]+/).filter(Boolean).map((url) => ({ url, title: '', folder: '' }));

const EMPTY_TITLE = /^(youtube|rumble|x|twitter|inicio|home|videos?)?$/i;
/** Nombre del canal según el título del favorito, sin los añadidos del navegador. */
export function channelName(title, found) {
  let name = title.replace(/^\(\d+\+?\)\s*/, '').replace(/\s*[-–—|/]\s*(YouTube|Rumble|X|Twitter)\s*$/i, '').trim();
  if (found.platform === 'x') name = name.replace(/\s*\(@\w+\).*$/, '');
  if (!EMPTY_TITLE.test(name) && !/^https?:/.test(name)) return name.slice(0, 120);
  return found.handle || decodeURIComponent(found.url.split('/').pop());
}

/** Reparte los enlaces para la pantalla de revisión. `known`: claves de las fuentes que ya se siguen. */
export function analyze(entries, known = new Set()) {
  const result = { total: entries.length, ready: [], review: [], already: [], repeated: [], skipped: [] }, seen = new Set();
  for (const entry of entries) {
    const found = recognize(entry.url), row = { ...entry, link: entry.url, ...found };
    if (found.kind !== 'channel') { result.skipped.push(row); continue; }
    row.name = channelName(entry.title, found);
    if (seen.has(found.key)) { result.repeated.push(row); continue; }
    seen.add(found.key);
    result[known.has(found.key) ? 'already' : found.old ? 'review' : 'ready'].push(row);
  }
  return result;
}

export const KINDS = {
  video: 'Videos sueltos', short: 'Shorts', playlist: 'Listas de reproducción', post: 'Publicaciones sueltas', page: 'Páginas que no son de un canal',
  unsupported: 'Plataformas que RADAR aún no sigue', other: 'Otras páginas web', invalid: 'Enlaces no válidos',
};
