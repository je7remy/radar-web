// Ver un video de YouTube sin salir de RADAR, con su reproductor oficial. Solo se carga al abrir el primero.
import { closeDialog, dialog, html, icon, link, toast } from './core.js';

const HOST = 'https://www.youtube-nocookie.com';
const REASONS = {
  100: 'Este video ya no está disponible o es privado.', 101: 'El canal no permite ver este video fuera de YouTube.',
  150: 'El canal no permite ver este video fuera de YouTube.', 153: 'YouTube no reconoció esta página, quizá por una extensión del navegador.',
};

/** Código del video, o vacío si esa publicación no se puede ver aquí. */
export function videoId(p) {
  if (p?.source.platform !== 'youtube' || p.kind === 'reminder') return '';
  return p.url.match(/^https:\/\/(?:(?:www|m)\.youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/)?.[1] || '';
}

let script = null;
const loadApi = () => (script ||= new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  const el = document.createElement('script');
  el.src = 'https://www.youtube.com/iframe_api';
  el.onerror = () => { script = null; el.remove(); reject(new Error('sin reproductor')); };
  document.head.append(el);
}));

/** `patch(body)` guarda el estado y devuelve la publicación; `closed()` se llama al cerrar. */
export function openPlayer(p, patch, closed) {
  let now = p, player = null;
  const src = `${HOST}/embed/${videoId(p)}?${new URLSearchParams({ enablejsapi: 1, origin: location.origin, autoplay: 1, playsinline: 1, rel: 0, hl: 'es' })}`;
  const el = dialog(html`<div class="screen"><iframe id="video" src="${src}" title="${p.title}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
    <div class="player-info"><h2>${p.title}</h2><p class="muted">${p.source.name}</p><p class="player-note" role="status"></p>
      <div class="row"><button class="btn primary" id="finished"></button>
        <a class="btn" href="${link(p.url)}" target="_blank" rel="noopener">${icon('open')}Abrir en YouTube</a><button class="btn" data-close>Cerrar</button></div></div>`);
  el.classList.add('player');
  const $ = (sel) => el.querySelector(sel), button = $('#finished'), note = (text) => { if ($('.player-note')) $('.player-note').textContent = text; };
  const paint = () => {
    button.classList.toggle('primary', !now.completed);
    button.setAttribute('aria-pressed', now.completed);
    button.innerHTML = html`${icon('done')}${now.completed ? 'Completado' : 'Marcar como completado'}`;
  };
  const save = (body) => patch(body).then((fresh) => { now = fresh; paint(); });
  paint();
  save({ seen: true }).catch((e) => note(e.message));
  button.onclick = () => { note(''); save({ completed: !now.completed }).catch((e) => note(e.message)); };
  $('[data-close]').onclick = closeDialog;
  $('a.btn').onclick = () => player?.pauseVideo?.();
  addEventListener('hashchange', closeDialog);
  el.addEventListener('close', () => {
    removeEventListener('hashchange', closeDialog);
    el.classList.remove('player');
    el.replaceChildren(); // detiene el video
    Promise.resolve(closed()).catch((e) => toast(e.message));
  }, { once: true });
  loadApi().then((YT) => {
    if (!$('#video') || $('#video').src !== src) return; // se cerró, o ya hay otro
    player = new YT.Player($('#video'), { host: HOST, events: {
      onStateChange: ({ data }) => { if (data === 0 && !now.completed) save({ completed: true }).then(() => note('Terminó y quedó como completado.')).catch((e) => note(e.message)); },
      onError: ({ data }) => note(`${REASONS[data] || 'YouTube no pudo reproducir este video aquí.'} Puedes abrirlo en YouTube.`),
    } });
  }).catch(() => {}); // sin él se ve igual; solo hay que marcarlo a mano
}
