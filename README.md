# RADAR en GitHub Pages

Página: https://je7remy.github.io/radar-web/

Los últimos videos de los canales de `fuentes.txt`, leídos de sus feeds públicos con GitHub Actions, programado cada media hora. Los videos de YouTube se ven dentro de la página y quedan completados al terminar. Lo que marcas como visto, leído o guardado queda solo en tu navegador.

- **Agregar o quitar canales:** con los botones de la página, uno a uno o importando los favoritos del navegador. El archivo no sale de tu dispositivo; los canales que confirmes sí quedan a la vista, porque este repositorio es público. Abren una petición (issue) ya escrita; al crearla, la tarea la aplica y la cierra. Solo se atienden las del dueño del repositorio.
- **Rumble y X:** no permiten que un programa lea sus páginas, así que RADAR te recuerda revisarlos cada vez que la misma persona publica en YouTube. La reconoce si el canal se llama igual o si enlaza esa cuenta en su descripción. Si no la sigues en YouTube, el recordatorio es diario, desde las 6 p. m. El recordatorio no significa que haya algo nuevo.
- **Recibir avisos:** en la página, Configuración → Activar avisos. Funcionan con RADAR abierto o instalado como app.
- **Avisos inmediatos con todo cerrado:** Configuración → Preparar este dispositivo. Pega el texto en Settings → Secrets and variables → Actions con el nombre `RADAR_PUSH`, una línea por dispositivo. Ese texto es privado: no lo pongas en ningún archivo. Para comprobarlo: Actions → Actualizar RADAR → Run workflow, con la casilla del aviso de prueba.

Secretos opcionales:

| Nombre | Para qué |
|---|---|
| `RADAR_FEEDS` | Feeds de Rumble o X, uno por línea: `CANAL FEED` |
| `RUMBLE_FEED_TEMPLATE` | Dirección del [buzón](buzon/README.md), que lee los avisos por correo de Rumble. También admite Open RSS con token |
| `X_FEED_TEMPLATE` | Dirección del buzón, para los avisos de X del teléfono |
| `X_BEARER_TOKEN` | Leer perfiles de X con su API oficial, de pago. Tope mensual en la variable `X_MONTHLY_POSTS` (500) |
| `YOUTUBE_API_KEY` | API oficial de YouTube; evita las caídas del RSS |

**Categorías:** RADAR las calcula en tu navegador y guarda ahí tus cambios. Para tenerlos en otro dispositivo, usa la copia.

**Copia:** Configuración → Copia de seguridad exporta tus canales, categorías y seguimiento. Sirve para pasarlos a otro navegador o a la versión con servidor.

GitHub puede retrasar o saltarse las tareas programadas, así que un aviso puede tardar bastante más de media hora. Para leer los canales en el momento: Actions → Actualizar RADAR → Run workflow. «Horario silencioso» no se aplica a los avisos con todo cerrado.
