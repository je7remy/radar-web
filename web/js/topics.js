// Clasificación por temas. Funciones puras: reciben los datos reales de cada canal y lo que el usuario haya decidido.
// Se ejecuta en el navegador en las dos modalidades; el servidor solo guarda las decisiones.

/** Una palabra terminada en * también vale con cualquier final. Sin acentos y en minúsculas. */
const T = (id, name, icon, words, extra = {}) => ({ id, name, icon, words: words.split(',').map((w) => w.trim()), ...extra });
const TECH = { parent: 'tecnologia' };
export const BASE = [
  T('tecnologia', 'Tecnología', 'chip', 'tecnolog*, technolog*, tech, gadget*, unboxing, dispositivo*, electronica, electronics, robot*, domotica, smart home, smartwatch*, dron, drones, wifi, internet'),
  T('ia', 'Inteligencia artificial', 'spark', 'inteligencia artificial, artificial intelligence, ia, ai, chatgpt, gpt*, openai, claude, anthropic, gemini, copilot, midjourney, machine learning, deep learning, llm, llms, redes neuronales, neural network*, prompt*, deepseek, agentes de ia, ai agent*', TECH),
  T('ciberseguridad', 'Ciberseguridad', 'shield', 'ciberseguridad, cybersecurity, cyber security, hacker*, hacking, hackear*, hacked, pentest*, malware, ransomware, phishing, vulnerabilidad*, vulnerabilit*, exploit*, ctf, kali, osint, infosec, seguridad informatica, tryhackme, hack the box, hackthebox, bug bounty, firewall, ciberataque*', TECH),
  T('programacion', 'Informática y programación', 'code', 'programacion, programar, programador*, programming, programmer*, coding, codigo, developer*, desarrollo web, web development, software, python, javascript, typescript, java, rust, golang, php, react, nodejs, node.js, css, html, sql, postgresql, docker, kubernetes, github, git, api, apis, backend, frontend, full stack, fullstack, devops, algoritmo*, algorithm*, base de datos, database*, linux, ubuntu, debian, informatica, computer science, servidor*, server*', TECH),
  T('hardware', 'Hardware y computadoras', 'cpu', 'hardware, pc, pcs, pc gamer, computadora*, computer*, ordenador*, laptop*, portatil*, procesador*, processor*, cpu, cpus, gpu, gpus, tarjeta grafica, tarjetas graficas, graphics card*, motherboard*, placa base, ryzen, intel, amd, nvidia, rtx, geforce, radeon, ssd, monitor*, teclado*, keyboard*, overclock*, raspberry pi, arduino', TECH),
  T('moviles', 'Telefonía móvil', 'phone', 'telefono*, celular*, smartphone*, iphone*, android, samsung, galaxy, xiaomi, redmi, pixel, motorola, huawei, oneplus, ios, movil, moviles, phone, phones', TECH),
  T('ciencia', 'Ciencia', 'atom', 'ciencia*, science*, scientif*, cientific*, fisica, physics, quimica, chemistry, biologia, biology, matematica*, math, maths, mathematics, astronom*, espacio exterior, outer space, nasa, spacex, cosmos, planeta*, planet*, galaxia*, universo, universe, evolucion, evolution, neurociencia, neuroscience, cuantic*, quantum, experimento*, experiment*, agujero negro, black hole*'),
  T('educacion', 'Educación', 'cap', 'educacion, educativ*, education*, aprende, aprender, learn, learning, curso*, course*, clase, clases, lesson*, leccion*, tutorial*, explicado, explicacion, explained, profesor*, teacher*, universidad, university, escuela, school, gramatica, vocabulario, ingles, english'),
  T('noticias', 'Noticias y actualidad', 'news', 'noticia*, noticiero*, news, actualidad, ultima hora, breaking, informativo*, reportaje*, periodis*, journalis*, titulares, headlines, noticias de hoy', { format: true }),
  T('politica', 'Política', 'flag', 'politica, politico*, politics, political, gobierno*, government*, presidente*, president, senado*, senate, congreso, congress, diputado*, eleccion*, election*, partido politico, democracia, democracy, geopolitic*'),
  T('finanzas', 'Economía y finanzas', 'coin', 'economia, economic*, economy, finanza*, financ*, inversion*, invertir, invest*, bolsa de valores, stock market, stocks, acciones, trading, trader*, bitcoin, cripto*, crypto*, ethereum, ahorro*, ahorrar, dinero, money, inflacion, inflation, dividendo*, dividend*, presupuesto'),
  T('videojuegos', 'Videojuegos', 'game', 'videojuego*, video game*, videogame*, gaming, gamer*, gameplay, walkthrough, minecraft, fortnite, roblox, gta, valorant, league of legends, call of duty, playstation, ps5, xbox, nintendo, zelda, pokemon, clash royale, clash of clans, supercell, brawl stars, free fire, steam, speedrun*, esports, elden ring, jugando'),
  T('entretenimiento', 'Entretenimiento', 'star', 'entretenimiento, entertainment, humor, comedia, comedy, broma*, prank*, reto, retos, challenge*, vlog*, sketch*, stand up, standup, reaccion*, reaccionando, reaction*, reacting, podcast*, famosos, celebrit*, farandula, viral*, memes', { format: true }),
  T('cine', 'Cine y series', 'film', 'cine, pelicula*, movie*, film, films, trailer*, teaser, serie, series, netflix, hbo, disney, marvel, avengers, vengadores, spider-man, spiderman, x-men, dc comics, hollywood, actor*, actriz*, actress*, temporada, season, episodio, cinema*, critica de cine, oscar*'),
  T('anime', 'Anime y manga', 'eye', 'anime*, manga*, otaku*, naruto, one piece, dragon ball, bleach, jujutsu*, shonen, crunchyroll, manhwa*, webtoon*, kimetsu*, demon slayer, evangelion, ghibli', { parent: 'entretenimiento' }),
  T('musica', 'Música', 'note', 'musica*, music, musical*, cancion*, song*, album*, videoclip, official video, video oficial, lyrics, letra, concierto*, concert*, guitarra*, guitar*, piano, bateria acustica, dj, remix, karaoke, acustico, acoustic, reggaeton, bachata, merengue, dembow, rock, jazz, orquesta*, playlist'),
  T('deportes', 'Deportes', 'ball', 'deporte*, sport*, futbol, football, soccer, beisbol, baseball, mlb, baloncesto, basketball, nba, nfl, ufc, mma, boxeo, boxing, boxeador*, tenis, tennis, formula 1, f1, gol, goles, goals, champions league, laliga, premier league, olimpi*, olympic*, highlights, liga, messi, cristiano ronaldo'),
  T('autos', 'Automóviles', 'car', 'automovil*, automotive, auto, autos, car, cars, carro*, coche*, vehiculo*, vehicle*, motor, motores, engine*, mecanica automotriz, toyota, honda, bmw, mercedes, ferrari, tesla, ford, prueba de manejo, test drive, camioneta*, truck*, motocicleta*, motorcycle*'),
  T('scifi', 'Ciencia ficción', 'rocket', 'ciencia ficcion, science fiction, sci-fi, scifi, star wars, star trek, dune, cyberpunk, distopi*, dystopia*, blade runner, alien, isaac asimov, asimov, viajes en el tiempo, time travel, warhammer', { parent: 'cine' }),
  T('sociedad', 'Cultura y sociedad', 'people', 'cultura*, culture*, sociedad, society, historia de, historia del, history, historico*, historical, civilizacion*, civilization*, filosof*, philosoph*, documental*, documentar*, tradicion*, sociolog*, antropolog*, anthropolog*, arqueolog*, archaeolog*, imperio*, empire*, edad media, medieval, segunda guerra, mapa*, map, maps'),
  T('otros', 'Otros', 'dots', ''),
];
/** Temas reconocibles que no ocupan sitio hasta que varios canales los justifican. `near`: dónde encajan mientras tanto. */
export const CANDIDATES = [
  T('linux', 'Linux y software libre', 'code', 'linux, ubuntu, debian, fedora, arch linux, distro*, distribucion linux, terminal, bash, gnome, kde, open source, software libre, codigo abierto, kernel, systemd, linux mint', { near: 'programacion', parent: 'tecnologia' }),
  T('religion', 'Religión y espiritualidad', 'candle', 'dios*, god, gods, jesus, jesucristo, cristo, christ, christmas, christian*, cristian*, biblia, bible, biblic*, iglesia*, church, evangelio, gospel, apocalipsis, apocalypse, profecia*, prophec*, profeta*, fe, faith, oracion*, prayer*, catolic*, catholic*, budis*, buddh*, islam*, espiritual*, spiritual*, angeles, nefilim, nephilim, jerusalen, jerusalem, santos, saints'),
  T('misterios', 'Misterios y teorías alternativas', 'moon', 'misterio*, mystery, mysteries, conspira*, oculto*, ocult*, ovni*, ufo, ufos, extraterrestre*, aliens, paranormal*, illuminati, tierra plana, flat earth, hiperborea, hyperborea, atlantida, atlantis, clones, reseteo, great reset, tartaria, verdad oculta, middle earth, unknown continent*, uknown continent*, selenogra*'),
  T('historia', 'Historia', 'book', 'historia, history, historico*, imperio*, empire*, roma antigua, ancient rome, medieval, segunda guerra, world war, revolucion, batalla*, battle of', { near: 'sociedad' }),
  T('salud', 'Salud y bienestar', 'heart', 'salud, health*, medicina, medicine, medico*, doctor*, fitness, gimnasio, gym, workout*, entrenamiento, nutricion, nutrition, dieta, yoga, meditacion, meditation, psicolog*, psycholog*, ansiedad'),
  T('cocina', 'Cocina', 'pan', 'cocina*, cocinar, receta*, recipe*, cook*, chef*, gastronom*, food, comida*, postre*, dessert*, horno, baking, parrilla, bbq'),
  T('viajes', 'Viajes', 'plane', 'viaje, viajes, viajar, viajero*, travel*, turismo, tourism, mochilero*, backpack*, hotel*, aeropuerto*, airport*, visitar'),
  T('hogar', 'Hogar y bricolaje', 'home', 'bricolaje, diy, carpinter*, woodwork*, reparacion*, reparar, herramienta*, tools, jardin*, garden*, decoracion, plomeria, electricista, soldadura, welding'),
  T('arte', 'Arte, diseño y fotografía', 'brush', 'arte, artist*, art, dibujo*, dibujar, drawing, pintura*, painting, ilustracion, illustration, diseno grafico, graphic design, photoshop, blender, fotograf*, photograph*, arquitectura, architecture'),
  T('naturaleza', 'Naturaleza y animales', 'leaf', 'naturaleza, nature, animal, animales, animals, perro*, dog, dogs, gato*, cat, cats, mascota*, pets, wildlife, oceano*, ocean, bosque*, forest, aves, birds'),
  T('negocios', 'Negocios y emprendimiento', 'case', 'negocio*, business, emprend*, entrepreneur*, startup*, marketing, ventas, sales, empresa*, ecommerce, freelance*, productividad, productivity, liderazgo, leadership', { near: 'finanzas' }),
  T('moda', 'Moda y belleza', 'shirt', 'moda, fashion, maquillaje, makeup, belleza, beauty, skincare, outfit*, peinado*, hairstyle*, ropa'),
];
/** Temas oficiales que YouTube asigna a los canales (el final de su dirección de Wikipedia). */
const OFFICIAL = {
  technology: ['tecnologia', 2.5], politics: ['politica', 2.5], music: ['musica', 2.5], sport: ['deportes', 2.5], film: ['cine', 2], movies: ['cine', 2], television_program: ['cine', 1.5],
  vehicle: ['autos', 2.5], video_game_culture: ['videojuegos', 2.5], business: ['negocios', 1.5], health: ['salud', 2], religion: ['religion', 2.5], food: ['cocina', 2.5], tourism: ['viajes', 2.5],
  fashion: ['moda', 2], beauty: ['moda', 2], pet: ['naturaleza', 2.5], humour: ['entretenimiento', 1.5], entertainment: ['entretenimiento', 1], society: ['sociedad', 0.6], knowledge: ['educacion', 0.6],
  performing_arts: ['entretenimiento', 1], association_football: ['deportes', 2.5], basketball: ['deportes', 2.5], baseball: ['deportes', 2.5], boxing: ['deportes', 2.5], motorsport: ['deportes', 2], physical_fitness: ['salud', 2],
};
const official = (topic) => {
  const slug = decodeURIComponent(topic.split('/').pop()).toLowerCase();
  return OFFICIAL[slug] || (/_music$|^hip_hop|^reggae|^jazz$/.test(slug) ? ['musica', 2.5] : /game/.test(slug) ? ['videojuegos', 2.5] : null);
};

export const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cache = new Map();
function matcher(words) {
  const id = words.join('|');
  if (!cache.has(id)) {
    const parts = words.filter(Boolean).map((w) => plain(w).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*$/, '[a-z0-9]*').replace(/ /g, '\\s+'));
    cache.set(id, parts.length ? new RegExp(`(?<![a-z0-9])(?:${parts.join('|')})(?![a-z0-9])`, 'g') : null);
  }
  return cache.get(id);
}
const hits = (words, text) => { const re = matcher(words); return re && text ? [...new Set(text.match(re) || [])] : []; };

// --- Categorías vigentes: las de serie más lo que haya cambiado el usuario ---

export const EMPTY = { v: 1, added: [], names: {}, merged: {}, assign: {}, dismissed: [], hide_empty: true };
export const slug = (name) => plain(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

export function catalog(config) {
  const all = new Map(BASE.map((c) => [c.id, c]));
  config.added.forEach((c) => {
    const known = CANDIDATES.find((k) => k.id === c.id);
    all.set(c.id, { icon: 'tag', ...known, id: c.id, name: c.name, words: known?.words || c.words || [plain(c.name)], custom: true });
  });
  Object.entries(config.names).forEach(([id, name]) => { if (all.has(id)) all.set(id, { ...all.get(id), name }); });
  Object.keys(config.merged).forEach((id) => { if (follow(id, config) !== id) all.delete(id); });
  return all;
}
/** Adónde fue a parar una categoría fusionada. */
export function follow(id, config) {
  const seen = new Set();
  let at = id;
  while (config.merged[at] && !seen.has(at)) { seen.add(at); at = config.merged[at]; }
  return at;
}
/** Categoría equivalente a un nombre: evita crear «IA» cuando ya existe «Inteligencia artificial». */
export function equivalent(name, config) {
  const want = plain(name).replace(/\s+/g, ' ').trim(), key = (s) => plain(s).replace(/\b(y|e|de|la|el|los|las|and)\b/g, ' ').replace(/(\w{4,})e?s\b/g, '$1').replace(/\s+/g, ' ').trim();
  const list = [...catalog(config).values()];
  return list.find((c) => key(c.name) === key(want)) || list.find((c) => !c.custom && hits(c.words, want).some((h) => h === want)) || null;
}

// --- Clasificación ---

/** «Negocios: correo@…» es un contacto, no el tema del canal. */
const CONTACT = /\b(?:contacto|contact|negocios|business|marketing|email|correo)\b[^:\n]{0,25}:\s*\S+/g;
/** Puntúa un canal. `s`: { name, folder, description, sample, topics, titles }. Solo cuenta lo que de verdad se sabe. */
function score(s, list) {
  const titles = (s.titles || []).map(plain), about = plain(s.description).replace(CONTACT, ' '), sample = plain(s.sample), name = plain(s.name), folder = plain(s.folder);
  const rows = new Map();
  for (const c of list) {
    if (!c.words.length || !c.words[0]) continue;
    const words = new Map();
    const note = (found) => found.forEach((w) => words.set(w, (words.get(w) || 0) + 1));
    let value = 0, inTitles = 0;
    titles.forEach((t) => { const h = hits(c.words, t); if (h.length) { inTitles += 1; note(h); } });
    // Un título suelto no define un canal: hacen falta al menos dos.
    if (inTitles >= 2) value += 4 * (inTitles / titles.length) * Math.min(1, titles.length / 5);
    else if (inTitles) value += 0.3;
    const inAbout = hits(c.words, about), inSample = hits(c.words, sample), inName = hits(c.words, name), inFolder = hits(c.words, folder);
    value += Math.min(2, 0.8 * inAbout.length) + Math.min(1, 0.3 * inSample.length) + (inName.length ? 2 : 0) + (inFolder.length ? 2 : 0);
    [inAbout, inSample, inName, inFolder].forEach(note);
    if (value) rows.set(c.id, { id: c.id, value, words: [...words].sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 4) });
  }
  (s.topics || []).forEach((t) => {
    const [id, points] = official(t) || [];
    if (!id || !list.some((c) => c.id === id)) return;
    const row = rows.get(id) || { id, value: 0, words: [] };
    row.value += points;
    row.official = true;
    rows.set(id, row);
  });
  return [...rows.values()].sort((a, b) => b.value - a.value);
}

const HIGH = 2.4, MEDIUM = 1.1;
/** Devuelve { main, more, level: high | medium | low, words, wishes }. `wishes`: temas que aún no tienen categoría. */
export function classify(s, config = EMPTY) {
  const cats = catalog(config), adopted = new Set(cats.keys());
  const extra = CANDIDATES.filter((c) => !adopted.has(c.id) && !config.merged[c.id]);
  const byId = new Map([...cats, ...extra.map((c) => [c.id, c])]);
  // Las categorías fusionadas siguen aportando sus palabras a la que las recibió.
  const merged = [...BASE, ...CANDIDATES].filter((c) => config.merged[c.id]).map((c) => ({ ...c, id: follow(c.id, config) }));
  const pool = new Map([...byId].map(([id, c]) => [id, { ...c, words: [...c.words] }]));
  merged.forEach((c) => pool.get(c.id)?.words.push(...c.words));
  let rows = score(s, [...pool.values()]);
  if (!rows.length) return { main: null, more: [], level: 'low', words: [], wishes: [] };
  // Lo concreto gana a lo general: «Ciberseguridad» antes que «Tecnología».
  const parentOf = (id) => byId.get(id)?.parent;
  if (rows[1] && parentOf(rows[1].id) === rows[0].id && rows[1].value >= rows[0].value * 0.6) rows = [rows[1], rows[0], ...rows.slice(2)];
  // «Noticias de X» o «reacción a X» son formatos: el tema es X.
  const real = byId.get(rows[0].id)?.format && rows.find((r) => !byId.get(r.id).format && r.value >= rows[0].value * 0.7);
  if (real) rows = [real, ...rows.filter((r) => r !== real)];
  const top = rows[0], close = rows.slice(1).filter((r) => r.value >= Math.max(0.8, top.value * 0.45));
  const wish = adopted.has(top.id) ? null : top.id;
  let main = wish ? byId.get(top.id).near || null : top.id;
  if (main) main = follow(main, config);
  if (main && !cats.has(main)) main = null;
  let more = close.map((r) => (adopted.has(r.id) ? r.id : follow(byId.get(r.id).near || '', config))).filter((id) => cats.has(id));
  // Un canal que toca varias ramas de Tecnología es, ante todo, de Tecnología.
  const branch = parentOf(top.id), sisters = close.filter((r) => branch && parentOf(r.id) === branch && r.value >= top.value * 0.6);
  if (!wish && sisters.length >= 2 && cats.has(branch)) { more = [main, ...more]; main = branch; }
  more = [...new Set(more)].filter((id) => id !== main && id !== parentOf(main)).slice(0, 3);
  const rival = rows.slice(1).find((r) => parentOf(r.id) !== top.id && parentOf(top.id) !== r.id && !(branch && parentOf(r.id) === branch));
  const evidence = (s.titles || []).length >= 5 || Boolean(s.description) || (s.topics || []).length > 0;
  let level = top.value >= HIGH && evidence && !(rival && rival.value > top.value * 0.75) ? 'high' : top.value >= MEDIUM ? 'medium' : 'low';
  if (wish && level === 'high') level = 'medium';
  if (!main) level = 'low';
  const wishes = [top, ...close].filter((r) => r.value >= MEDIUM && !adopted.has(r.id)).map((r) => r.id);
  return { main, more, level, words: top.words, wishes, official: Boolean(top.official) };
}

/** Lo que decidió el usuario para un canal, si decidió algo. */
export const manual = (s, config) => config.assign[s.key] || (s.handle && config.assign[`${s.platform}:${s.handle.toLowerCase()}`]) || null;

/** La lista de canales puede traer un tema reconocible que aún no es categoría: se añade, salvo que el usuario la quitara. */
function withListed(sources, config) {
  const ids = new Set(sources.flatMap((s) => (s.listed ? [s.listed.main, ...s.listed.more] : [])));
  const extra = CANDIDATES.filter((c) => ids.has(c.id) && !config.merged[c.id] && !config.dismissed.includes(c.id) && !config.added.some((a) => a.id === c.id));
  return extra.length ? { ...config, added: [...config.added, ...extra.map(({ id, name }) => ({ id, name }))] } : config;
}

/** Clasifica todas las fuentes y propone categorías cuando varias comparten un tema sin sitio. */
export function organize(sources, own_ = EMPTY) {
  const config = withListed(sources, own_);
  const cats = catalog(config), result = new Map(), wishes = new Map();
  sources.forEach((s) => {
    const own = manual(s, config) || s.listed, auto = classify(s, config);
    if (!own) auto.wishes.forEach((id) => wishes.set(id, [...(wishes.get(id) || []), s]));
    const pick = own && { main: follow(own.main, config), more: (own.more || []).map((id) => follow(id, config)) };
    if (pick && cats.has(pick.main)) {
      result.set(s.key, { ...auto, main: pick.main, more: [...new Set(pick.more)].filter((id) => cats.has(id) && id !== pick.main), level: manual(s, config) ? 'manual' : 'listed', auto });
    } else result.set(s.key, { ...auto, auto });
  });
  // Rumble y X no dan datos. Si el mismo nombre ya está clasificado en otra plataforma, vale como pista.
  const named = new Map();
  sources.forEach((s) => { const r = result.get(s.key); if (r.main && r.level !== 'low') named.set(slug(s.name), [s, r]); });
  sources.forEach((s) => {
    const r = result.get(s.key), [twin, t] = named.get(slug(s.name)) || [];
    if (r.level === 'low' && twin && twin.key !== s.key) result.set(s.key, { ...r, main: t.main, more: t.more, level: 'medium', twin: twin.platform });
  });
  // Primero el tema que reúne más canales; los siguientes, solo si aportan otros dos que no estuvieran.
  const covered = new Set(), proposals = [];
  [...wishes].sort((a, b) => b[1].length - a[1].length).forEach(([id, list]) => {
    if (config.dismissed.includes(id) || list.filter((s) => !covered.has(s.key)).length < 2) return;
    list.forEach((s) => covered.add(s.key));
    const { name, icon } = CANDIDATES.find((c) => c.id === id);
    proposals.push({ id, name, icon, sources: list });
  });
  return { cats, result, proposals: [...proposals, ...recurring(sources, result, wishes, config)] };
}

const STOP = new Set(('para como este esta estos estas desde hasta sobre entre donde cuando porque todos todas nuevo nueva mejor mejores parte video videos canal canales ahora siempre nunca tiene hacer hecho mundo gente grande primera primer '
  + 'about after again their there these those which while would could should your what when where with from this that have being video videos channel first every world never always best great part episode official live full today people thing things').split(' '));
/** Palabra que se repite en los títulos de tres o más canales sin categoría. El nombre sale de ellos, no de una lista. */
function recurring(sources, result, wishes, config) {
  const loose = sources.filter((s) => result.get(s.key).level === 'low' && ![...wishes.values()].flat().includes(s) && (s.titles || []).length >= 4), seen = new Map();
  loose.forEach((s) => {
    const count = new Map();
    s.titles.forEach((t) => new Set(plain(t).match(/[a-z]{5,}/g) || []).forEach((w) => count.set(w, (count.get(w) || 0) + 1)));
    count.forEach((n, w) => { if (n >= 2 && n / s.titles.length >= 0.25 && !STOP.has(w) && !plain(s.name).includes(w)) seen.set(w, [...(seen.get(w) || []), s]); });
  });
  return [...seen].filter(([w, list]) => new Set(list.map((s) => slug(s.name))).size >= 3 && !config.dismissed.includes(w) && !equivalent(w, config))
    .sort((a, b) => b[1].length - a[1].length).slice(0, 2)
    .map(([w, list]) => ({ id: w, name: w[0].toUpperCase() + w.slice(1), icon: 'tag', words: [w], sources: list }));
}

/** Pertenece a una categoría lo que la tiene como principal, secundaria o por estar en una de sus ramas. */
export function members(id, sources, org) {
  return sources.filter((s) => { const r = org.result.get(s.key); return [r.main, ...r.more].some((c) => c && (c === id || org.cats.get(c)?.parent === id)); });
}

// --- Cambios del usuario. Cada función devuelve una configuración nueva ---

const without = (o, key) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
export const assign = (config, key, main, more = []) => ({ ...config, assign: { ...config.assign, [key]: { main, more: more.filter((id) => id !== main) } } });
export const unassign = (config, key) => ({ ...config, assign: without(config.assign, key) });
export function addCategory(config, { id, name, words }) {
  const twin = equivalent(name, config);
  if (twin) throw new Error(`Ya existe «${twin.name}», que cubre lo mismo`);
  const key = id || `mi-${slug(name) || 'categoria'}`;
  return { ...config, merged: without(config.merged, key), dismissed: config.dismissed.filter((d) => d !== key), added: [...config.added.filter((c) => c.id !== key), { id: key, name: name.trim(), ...(words && { words }) }] };
}
export const rename = (config, id, name) => ({ ...config, names: { ...config.names, [id]: name.trim() } });
export const merge = (config, from, into) => ({ ...config, merged: { ...config.merged, [from]: into } });
export const unmerge = (config, id) => ({ ...config, merged: without(config.merged, id) });
/** Solo se borran las creadas por el usuario. Sus canales vuelven a la clasificación automática. */
export function removeCategory(config, id) {
  const drop = (o, test) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !test(k, v)));
  return { ...config, dismissed: [...new Set([...config.dismissed, id])], added: config.added.filter((c) => c.id !== id), names: drop(config.names, (k) => k === id), merged: drop(config.merged, (k, v) => k === id || v === id),
    assign: Object.fromEntries(Object.entries(config.assign).filter(([, a]) => a.main !== id).map(([k, a]) => [k, { ...a, more: a.more.filter((m) => m !== id) }])) };
}
