/**
 * Buzón de RADAR: convierte en un feed RSS los avisos que Rumble y X ya te envían.
 *
 * - Rumble: lee los correos de aviso de los canales que sigues (solo lectura, solo remitentes de rumble.com).
 * - X: recibe las notificaciones de tu teléfono Android, reenviadas con MacroDroid.
 *
 * No visita Rumble ni X, no usa sus contraseñas y no guarda el contenido de tus correos.
 * Instrucciones: README.md de esta carpeta.
 */
var DIAS = 30;
var MAX_CORREOS = 40;
var MAX_AVISOS = 15; // por perfil; cada propiedad del script admite 9 KB

/** 1. Ejecuta esta función una vez y copia lo que aparece en el registro. */
function instalar() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('clave')) props.setProperty('clave', Utilities.getUuid().replace(/-/g, ''));
  var clave = props.getProperty('clave');
  Gmail.Users.Messages.list('me', { q: 'from:rumble.com', maxResults: 1 }); // pide el permiso de lectura
  console.log('Tras implementar, añade esto al final de la dirección que termina en /exec:\n\n?clave=' + clave + '&canal={path}');
}

/** 2. Si los videos salen mal, ejecuta esta función: describe el último aviso sin mostrar enlaces privados. */
function diagnostico() {
  var lista = Gmail.Users.Messages.list('me', { q: 'from:rumble.com', maxResults: 3 }).messages || [];
  if (!lista.length) { console.log('No hay correos de rumble.com en esta cuenta.'); return; }
  lista.forEach(function (m) {
    var correo = leerCorreo_(m.id);
    console.log('De: ' + correo.de.replace(/[^\s<@]+@/, '…@') + '\nAsunto: ' + correo.asunto + '\nEnlaces:\n' + enlaces_(correo.html).map(function (e) {
      return '- ' + e.url.replace(/[?#].*$/, '?…').slice(0, 60) + ' | texto: ' + e.texto.slice(0, 80) + ' | imagen: ' + (e.imagen ? 'sí' : 'no');
    }).join('\n'));
  });
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!autorizado_(p)) return texto_('Buzón de RADAR activo.');
  var canal = String(p.canal || '');
  var rumble = canal.match(/^(c|user)\/([\w.-]{1,100})$/), x = canal.match(/^x\/(\w{1,15})$/);
  if (!rumble && !x) return texto_('Falta el canal.');
  var items = rumble ? deCorreos_(rumble[2]) : deTelefono_(x[1].toLowerCase());
  return ContentService.createTextOutput(rss_(rumble ? rumble[2] : '@' + x[1], items)).setMimeType(ContentService.MimeType.RSS);
}

/** Avisos del teléfono: clave, canal=x/usuario, texto y, si lo hay, titulo. */
function doPost(e) {
  var p = (e && e.parameter) || {};
  var x = String(p.canal || '').match(/^x\/(\w{1,15})$/);
  if (!autorizado_(p) || !x) return texto_('No autorizado');
  var contenido = limpio_(p.texto || p.titulo).slice(0, 280);
  if (!contenido) return texto_('Vacío');
  var candado = LockService.getScriptLock();
  candado.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties(), nombre = 'x/' + x[1].toLowerCase();
    var avisos = JSON.parse(props.getProperty(nombre) || '[]');
    // Android repite una notificación cuando se actualiza: el mismo texto cuenta una sola vez.
    if (avisos.some(function (a) { return a.t === contenido; })) return texto_('Repetido');
    avisos.unshift({ t: contenido, f: Date.now() });
    props.setProperty(nombre, JSON.stringify(avisos.slice(0, MAX_AVISOS)));
  } finally {
    candado.releaseLock();
  }
  return texto_('Recibido');
}

// --- Rumble, por correo ---

function deCorreos_(canal) {
  var cache = CacheService.getScriptCache(), llave = 'r/' + canal.toLowerCase(), previo = cache.get(llave);
  if (previo) return JSON.parse(previo);
  var consulta = 'from:rumble.com newer_than:' + DIAS + 'd "' + canal + '"';
  var lista = Gmail.Users.Messages.list('me', { q: consulta, maxResults: MAX_CORREOS }).messages || [];
  var vistos = {}, items = [];
  lista.forEach(function (m) {
    videos_(leerCorreo_(m.id), canal).forEach(function (v) {
      if (vistos[v.id]) return;
      vistos[v.id] = true;
      items.push(v);
    });
  });
  var json = JSON.stringify(items);
  if (json.length < 90000) cache.put(llave, json, 600);
  return items;
}

/** Videos de un correo. Un resumen puede traer varios canales: se exige que el canal aparezca en el aviso. */
function videos_(correo, canal) {
  if (plano_(correo.asunto + ' ' + limpio_(correo.html)).indexOf(plano_(canal)) < 0) return [];
  var todos = enlaces_(correo.html), porId = {}, orden = [];
  todos.forEach(function (e) {
    var video = e.url.match(/^https:\/\/(?:www\.)?rumble\.com\/(v[0-9a-z]{4,12})(?:-[^?#]*|\.html)?(?:[?#]|$)/);
    if (!video) return;
    if (!porId[video[1]]) { porId[video[1]] = { id: video[1], url: e.url.replace(/[?#].*$/, ''), titulo: '', imagen: '', fecha: correo.fecha }; orden.push(video[1]); }
    var v = porId[video[1]];
    if (e.texto.length > v.titulo.length && !GENERICO.test(e.texto)) v.titulo = e.texto;
    v.imagen = v.imagen || e.imagen;
  });
  if (orden.length) return orden.map(function (id) { porId[id].titulo = porId[id].titulo || correo.asunto; return porId[id]; });
  // Enlaces de seguimiento: no se sabe el destino sin abrirlos, así que el aviso cuenta como un solo video.
  var principal = todos.filter(function (e) { return e.imagen && /^https:/.test(e.url); })[0]
    || todos.filter(function (e) { return e.texto.length > 12 && !GENERICO.test(e.texto) && !AJUSTES.test(e.texto) && /^https:/.test(e.url); })[0];
  if (!principal) return [];
  return [{ id: huella_(correo.asunto + correo.fecha), url: principal.url, titulo: correo.asunto, imagen: principal.imagen, fecha: correo.fecha }];
}
var GENERICO = /^(watch|watch now|watch video|view|play|ver|ver video|ver ahora|\d+:\d\d(:\d\d)?)$/i;
var AJUSTES = /unsubscribe|darse de baja|preferences|settings|privacy|terms|notification/i;

function leerCorreo_(id) {
  var m = Gmail.Users.Messages.get('me', id, { format: 'full' }), cabeceras = {};
  (m.payload.headers || []).forEach(function (h) { cabeceras[h.name.toLowerCase()] = h.value; });
  return { de: cabeceras.from || '', asunto: cabeceras.subject || '', fecha: Number(m.internalDate), html: cuerpo_(m.payload, 'text/html') || cuerpo_(m.payload, 'text/plain') };
}

function cuerpo_(parte, tipo) {
  if (parte.mimeType === tipo && parte.body && parte.body.data) {
    var datos = parte.body.data; // Apps Script lo entrega como bytes o como base64, según la versión
    var bytes = typeof datos === 'string' ? Utilities.base64DecodeWebSafe(datos) : datos;
    return Utilities.newBlob(bytes).getDataAsString('UTF-8');
  }
  return (parte.parts || []).reduce(function (hallado, p) { return hallado || cuerpo_(p, tipo); }, '');
}

function enlaces_(html) {
  var lista = [], patron = /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, r;
  while ((r = patron.exec(html))) {
    var img = r[2].match(/<img\b[^>]*?src\s*=\s*["'](https:[^"']+)["']/i);
    lista.push({ url: entidades_(r[1]).trim(), texto: limpio_(r[2]), imagen: img ? entidades_(img[1]) : '' });
  }
  if (!lista.length) (html.match(/https:\/\/[^\s<>"']+/g) || []).forEach(function (u) { lista.push({ url: u, texto: '', imagen: '' }); });
  return lista;
}

// --- X, desde el teléfono ---

function deTelefono_(usuario) {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('x/' + usuario) || '[]').map(function (a) {
    return { id: huella_(a.t), url: 'https://x.com/' + usuario, titulo: a.t, imagen: '', fecha: a.f };
  });
}

// --- Utilidades ---

function autorizado_(p) {
  var clave = PropertiesService.getScriptProperties().getProperty('clave');
  return Boolean(clave) && p.clave === clave;
}
function texto_(t) { return ContentService.createTextOutput(t); }
function huella_(t) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).slice(0, 10)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function plano_(t) { return t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, ''); }
function entidades_(t) {
  var mapa = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', iexcl: '¡', iquest: '¿', laquo: '«', raquo: '»',
    ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
    aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
    Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  };
  return t.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, function (todo, dec, hex, nombre) {
    var n = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    return n ? (n <= 0x10FFFF ? String.fromCodePoint(n) : '') : mapa[nombre] || todo;
  });
}
function limpio_(html) {
  return entidades_(String(html || '').replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function xml_(t) {
  return String(t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}
function rss_(titulo, items) {
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>' + xml_(titulo) + '</title>'
    + items.map(function (i) {
      return '<item><title>' + xml_(i.titulo) + '</title><link>' + xml_(i.url) + '</link><guid isPermaLink="false">' + xml_(i.id) + '</guid><pubDate>'
        + new Date(i.fecha).toUTCString() + '</pubDate>' + (i.imagen ? '<media:thumbnail url="' + xml_(i.imagen) + '"/>' : '') + '</item>';
    }).join('') + '</channel></rss>';
}
