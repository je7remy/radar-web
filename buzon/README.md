# Buzón de RADAR

Rumble y X no dejan que un programa lea sus páginas, pero sí te avisan a ti. El buzón convierte esos avisos en un feed:

```
Rumble ── correo ──> tu Gmail ──┐
                                ├─> buzón (script en tu cuenta de Google) ──> RADAR
X ── notificación ──> tu Android ┘
```

Es gratis, no usa la API de Rumble ni de X y no necesita tus contraseñas de esas plataformas.

**Qué puede ver.** Google le da permiso para leer tu Gmail, sin enviar ni borrar. El código solo busca correos de rumble.com. Si prefieres separarlo, usa una cuenta de Gmail nueva solo para esto.

## 1. Rumble

1. Entra en Rumble con una cuenta cuyo correo sea de Gmail y sigue el canal.
2. En [tus suscripciones](https://rumble.com/account/channel/subscriptions), desde un ordenador, activa los avisos por correo de ese canal. Si te deja elegir, pon «instant».

## 2. Instalar el buzón (una sola vez)

1. Con esa misma cuenta de Google, abre [script.new](https://script.new).
2. Borra lo que haya y pega [`Codigo.gs`](Codigo.gs).
3. En Configuración del proyecto (la rueda), marca «Mostrar el archivo de manifiesto appsscript.json». Vuelve al editor, abre ese archivo y pega [`appsscript.json`](appsscript.json). Guarda.
4. Elige la función `instalar` y pulsa Ejecutar. Google pedirá permiso y avisará de que la app no está verificada: es tu propio script. Entra en Configuración avanzada y continúa.
5. Copia del registro el texto que empieza por `?clave=`.
6. Implementar → Nueva implementación → Aplicación web. Ejecutar como: tú. Acceso: cualquier usuario. Copia la dirección que termina en `/exec`.
7. Une las dos partes, sin espacios: `https://script.google.com/macros/s/…/exec?clave=…&canal={path}`
8. Guárdala como secreto `RUMBLE_FEED_TEMPLATE` en [los secretos del repositorio](https://github.com/je7remy/radar-web/settings/secrets/actions/new).

Esa dirección es privada: no la pegues en un archivo, un issue ni un chat. Sirve para todos tus canales de Rumble; para sumar otro, síguelo en Rumble con avisos por correo y agrégalo en RADAR.

## 3. X, con un teléfono Android (opcional)

1. En la app de X, abre el perfil, pulsa la campana y elige todas las publicaciones.
2. Instala MacroDroid y crea una macro:
   - **Disparador:** Notificación recibida, app X, que contenga el nombre del perfil.
   - **Acción:** Solicitud HTTP, método POST, a la dirección `/exec` sin nada detrás. Como parámetros: `clave` (la tuya), `canal` = `x/libertalya`, `texto` = el texto de la notificación.
3. Guarda la misma dirección del paso 2.7 también como secreto `X_FEED_TEMPLATE`.

El teléfono debe estar encendido y con conexión. Cada aviso trae el texto que muestra la notificación, que puede salir cortado, y abre el perfil, no la publicación exacta.

## Límites

- Solo llegan los avisos posteriores a activarlo. El buzón mira los últimos 30 días de correo.
- Si cambias el código, publícalo en Implementar → Gestionar implementaciones → editar → Nueva versión; así la dirección no cambia.
- Si los videos salen sin título o no salen, ejecuta `diagnostico` en el editor. Describe el último correo sin mostrar enlaces privados.
