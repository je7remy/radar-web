// Une los videos detectados al momento con la lista publicada. Sin red: lo usan la página y la función de avisos.
const NAMES = { rumble: 'Rumble', x: 'X' };
const isReminder = (i) => i.kind === 'reminder' || Boolean(i.reminder);

/** ¿No hay que avisar de esto? `muted` es { "youtube:ID": true }. Silenciar un canal calla también los recordatorios que provoca. */
export function isMuted(data, muted, s, i) {
  if (muted?.[`${s.platform}:${s.external_id}`]) return true;
  if (!isReminder(i) || !i.external_id.startsWith('revisar:')) return false;
  const cause = i.external_id.slice(8);
  return data.sources.some((y) => y.platform === 'youtube' && muted?.[`youtube:${y.external_id}`] && y.items.some((v) => v.external_id === cause));
}

/** Añade a `data` los videos que la lista publicada todavía no trae, y los recordatorios de Rumble y X que provocan. */
export function merge(data, posts) {
  const channels = new Map(data.sources.filter((s) => s.platform === 'youtube').map((s) => [s.external_id, s])), fresh = [];
  for (const p of posts) {
    const s = channels.get(p.channel_id);
    if (!s || s.items.some((i) => i.external_id === p.id)) continue;
    const item = { id: 1e9 + p.n * 100, external_id: p.id, kind: 'post', title: p.title, url: `https://www.youtube.com/watch?v=${p.id}`, thumbnail: `https://i.ytimg.com/vi/${p.id}/hqdefault.jpg`,
      published_at: new Date(p.published_at).toISOString(), detected_at: new Date(p.detected_at).toISOString() };
    s.items.unshift(item);
    fresh.push({ s, item });
  }
  fresh.sort((a, b) => (a.item.published_at < b.item.published_at ? 1 : -1));
  // Como en la lectura programada: un solo recordatorio por canal, el del video más reciente.
  data.sources.filter((s) => s.mode === 'reminder' && s.review_days !== 0).forEach((s, n) => {
    const cause = fresh.find((f) => s.follows?.includes(f.s.name));
    if (!cause) return;
    const name = NAMES[s.platform], { item } = cause;
    s.items = [{ id: item.id + n + 1, external_id: `revisar:${item.external_id}`, kind: 'reminder', title: `${cause.s.name} publicó en YouTube. Revisa ${name}`,
      text: `«${item.title.slice(0, 150)}». Puede haber algo también en ${name}; ábrelo para comprobarlo.`, url: s.url, thumbnail: null, published_at: item.detected_at, detected_at: item.detected_at },
    ...s.items.filter((i) => !isReminder(i))];
  });
  return data;
}
