# Conectar Rumble y X

YouTube funciona sin configurar nada. Rumble y X no: sus condiciones no dejan que un programa lea sus páginas. Con una de estas conexiones, sus publicaciones llegan solas a la misma lista. Sin ninguna, RADAR solo te recuerda cuándo revisar esos canales.

Precios y condiciones consultados el 27 de diciembre de 2026. Compruébalos antes de pagar.

## X, con su API oficial

**Coste.** Es de pago por uso, sin cuota mensual: 0,005 USD por publicación leída y 0,010 USD por perfil, una vez al agregarlo. RADAR solo pide lo posterior a lo último que leyó. Un perfil que publica 5 veces al día cuesta unos 0,75 USD al mes. X no aclara si cobra aparte las imágenes adjuntas; míralo en su consola los primeros días.

1. Entra en [console.x.com](https://console.x.com) con tu cuenta y crea una aplicación de desarrollador.
2. Compra crédito y pon ahí mismo un límite de gasto por ciclo.
3. Copia el **Bearer Token** de la aplicación. Solo permite leer datos públicos; no hace falta ninguna otra clave.
4. En este repositorio: Settings → Secrets and variables → Actions → **New repository secret**. Nombre `X_BEARER_TOKEN`, valor el token.
5. Actions → Actualizar RADAR → **Run workflow**. La primera lectura trae las 10 últimas publicaciones de cada perfil.

RADAR deja de leer X al llegar a 500 publicaciones en el mes (unos 2,50 USD). Para cambiarlo, crea en la pestaña **Variables** (no en Secrets) `X_MONTHLY_POSTS` con otro número. El gasto se ve en Configuración → Estado.

No se incluyen respuestas ni reposts.

## Rumble, con un feed externo

Rumble no tiene una API pública ni RSS por canal. Un servicio externo hace de intermediario; RADAR nunca consulta rumble.com. Elige uno:

| Opción | Coste | Detalles |
|---|---|---|
| [Open RSS](https://openrss.org/feed/token) | Gratis | Pide un token por correo para los canales que aún no conoce. Sin garantías |
| [RSS.app](https://rss.app) | Desde unos 8,32 USD al mes con pago anual, 15 feeds | Admite cualquier canal público de Rumble y también perfiles de X. Prueba de 7 días |
| [Buzón por correo](buzon/README.md) | Gratis | Lee los avisos que Rumble te envía por correo. Más pasos |

Con un feed por canal, crea el secreto **`RADAR_FEEDS`** con una línea por canal: el enlace del canal, un espacio y la dirección de su feed.

```
https://rumble.com/c/UnCanal https://direccion-del-feed-1
https://x.com/unperfil https://direccion-del-feed-2
```

El canal tiene que estar antes en RADAR. Si la dirección sirve para todos los canales y solo cambia `c/Canal`, usa mejor el secreto `RUMBLE_FEED_TEMPLATE`, con `{path}` en ese lugar.

Después, Actions → Actualizar RADAR → **Run workflow**.

## Privacidad de las claves

Guárdalas solo en *Secrets*. RADAR no las escribe en `data.json`, ni en la página, ni en el registro de las ejecuciones. No las pegues en `fuentes.txt`, en una petición ni en un chat: este repositorio es público.

## Si algo falla

El error aparece en Mis fuentes, dentro del canal, y lo ya leído se conserva. RADAR lo reintenta solo, cada vez con más espera; **Run workflow** lo hace en el momento.

| Mensaje | Qué revisar |
|---|---|
| X rechazó el token | Cópialo de nuevo en `X_BEARER_TOKEN` |
| Tu cuenta de la API de X no tiene saldo | Compra crédito o sube el límite en la consola de X |
| Se alcanzó el tope de publicaciones | Sube `X_MONTHLY_POSTS` o espera al día 1 |
| El servidor del feed respondió 4xx o 5xx | La dirección del feed cambió o el servicio está caído |
| `RADAR_FEEDS, línea N` en el registro | Esa línea está mal escrita o el canal no está en la lista |
