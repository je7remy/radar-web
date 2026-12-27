# RADAR en GitHub Pages

Página: https://je7remy.github.io/radar-web/

Los últimos videos de los canales de `fuentes.txt`, leídos de sus feeds públicos cada media hora con GitHub Actions. Lo que marcas como visto, leído o guardado queda solo en tu navegador.

- **Cambiar canales:** edita `fuentes.txt`. Los de YouTube van por identificador (`youtube.com/channel/UC…`).
- **Recibir avisos:** en la página, Configuración → Preparar este dispositivo. Pega el texto en Settings → Secrets and variables → Actions con el nombre `RADAR_PUSH`, una línea por dispositivo. Ese texto es privado: no lo pongas en ningún archivo.
- **Opcional:** el secreto `YOUTUBE_API_KEY` usa la API oficial y evita las caídas del RSS.

GitHub puede retrasar las tareas programadas, así que un aviso puede tardar más de media hora.
