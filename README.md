# RADAR en GitHub Pages

Página: https://je7remy.github.io/radar-web/

Los últimos videos de los canales de `fuentes.txt`, leídos de sus feeds públicos con GitHub Actions. Lo recién publicado aparece antes: YouTube avisa a Supabase en cuanto un canal sube algo. Los videos de YouTube se ven dentro de la página y quedan completados al terminar. Lo que marcas como visto, leído o guardado queda en tu navegador y, si entras con tu cuenta, en todos tus dispositivos.

- **Agregar o quitar canales:** con los botones de la página, uno a uno o importando los favoritos del navegador. El archivo no sale de tu dispositivo; los canales que confirmes sí quedan a la vista, porque este repositorio es público. Abren una petición (issue) ya escrita; al crearla, la tarea la aplica y la cierra. Solo se atienden las del dueño del repositorio.
- **Rumble y X:** no permiten que un programa lea sus páginas, así que RADAR te recuerda revisarlos cada vez que la misma persona publica en YouTube. La reconoce si el canal se llama igual o si enlaza esa cuenta en su descripción. Si no la sigues en YouTube, el recordatorio es diario, desde las 6 p. m. El recordatorio no significa que haya algo nuevo.
- **Tu cuenta:** en Configuración, crea la cuenta con tu correo y entra con ella en cada dispositivo. Se comparten los completados, guardados, leídos, categorías y preferencias. Solo se admite una cuenta. Los datos están en Supabase y solo los puede leer su dueño; la clave que se ve en `web/js/cloud.js` es pública por diseño.
- **Recibir avisos:** Configuración → Avisos con RADAR cerrado → Activar, en cada dispositivo donde los quieras. Salen en cuanto YouTube comunica el video, y respetan tu horario silencioso.

- **Elegir de quién te avisa:** la campana de cada canal, en Mis fuentes. Silenciado, el canal sigue en RADAR, pero no avisa ni aparece en Notificaciones, y tampoco provoca recordatorios de Rumble y X. «Silenciar todos» sirve para luego activar solo algunos. Se comparte entre tus dispositivos.

Secretos opcionales:

| Nombre | Para qué |
|---|---|
| `RADAR_FEEDS` | Feeds de Rumble o X, uno por línea: `CANAL FEED` |
| `RUMBLE_FEED_TEMPLATE` | Dirección del [buzón](buzon/README.md), que lee los avisos por correo de Rumble. También admite Open RSS con token |
| `X_FEED_TEMPLATE` | Dirección del buzón, para los avisos de X del teléfono |
| `X_BEARER_TOKEN` | Leer perfiles de X con su API oficial, de pago. Tope mensual en la variable `X_MONTHLY_POSTS` (500) |
| `YOUTUBE_API_KEY` | API oficial de YouTube; evita las caídas del RSS |

**Categorías:** RADAR las calcula en tu navegador. Tus cambios se comparten si entras con tu cuenta.

**Copia:** Configuración → Copia de seguridad exporta tus canales, categorías y seguimiento. Sirve para pasarlos a otro navegador o a la versión con servidor.

GitHub puede retrasar o saltarse las tareas programadas; por eso las novedades no dependen de él. Para actualizar la lista completa en el momento: Actions → Actualizar RADAR → Run workflow.
