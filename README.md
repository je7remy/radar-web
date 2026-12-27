# RADAR en GitHub Pages

Página: https://je7remy.github.io/radar-web/

Los últimos videos de los canales de `fuentes.txt`, leídos de sus feeds públicos con GitHub Actions, programado cada media hora. Lo que marcas como visto, leído o guardado queda solo en tu navegador.

- **Agregar o quitar canales:** con los botones de la página. Abren una petición (issue) ya escrita; al crearla, la tarea la aplica y la cierra. Solo se atienden las del dueño del repositorio.
- **Rumble y X:** no permiten que un programa lea sus páginas, así que RADAR recuerda cuándo toca revisarlos (cada día desde las 6 p. m., o lo que elijas dentro del canal). El recordatorio no significa que haya algo nuevo.
- **Recibir avisos:** en la página, Configuración → Activar avisos. Funcionan con RADAR abierto o instalado como app.
- **Avisos inmediatos con todo cerrado:** Configuración → Preparar este dispositivo. Pega el texto en Settings → Secrets and variables → Actions con el nombre `RADAR_PUSH`, una línea por dispositivo. Ese texto es privado: no lo pongas en ningún archivo.

Secretos opcionales:

| Nombre | Para qué |
|---|---|
| `RUMBLE_FEED_TEMPLATE` | Dirección del [buzón](buzon/README.md), que lee los avisos por correo de Rumble. También admite Open RSS con token |
| `X_FEED_TEMPLATE` | Dirección del buzón, para los avisos de X del teléfono |
| `X_BEARER_TOKEN` | Leer perfiles de X con su API oficial, de pago |
| `YOUTUBE_API_KEY` | API oficial de YouTube; evita las caídas del RSS |

**Copia:** Configuración → Copia de seguridad exporta tus canales y tu seguimiento. Sirve para pasarlos a otro navegador o a la versión con servidor.

GitHub puede retrasar o saltarse las tareas programadas, así que un aviso puede tardar bastante más de media hora. Para leer los canales en el momento: Actions → RADAR → Run workflow. «Horario silencioso» no se aplica a los avisos con todo cerrado.
