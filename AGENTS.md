# AGENTS.md — Arquitectura y reglas

## Descripción

Perfil Studio: página tipo Linktree con estética Steam, bilingüe, con badge de directo en Twitch/TikTok y horario. Tiene dos caras:

1. **Sitio estático** (Astro SSG) que se publica en Cloudflare Pages.
2. **App de escritorio** (Electron) con editor visual y vista de solo lectura, que guarda perfiles en disco y recompila el sitio sin tocar código.

No existe un editor en el sitio publicado.

## Stack

- Astro 7 (`output: 'static'`), Tailwind CSS 4, scripts nativos en los componentes.
- Electron 45 para la app; servidor local propio sin dependencias (`tools/studio.mjs`).
- Wrangler para publicar en Cloudflare Pages desde la app.
- Cloudflare Pages Functions solo para el proxy de TikTok.

## Estructura

- `perfiles/<slug>/perfil.json` — fuente de verdad de cada canal.
- `perfiles/<slug>/media/` — imágenes, video y audio del perfil.
- `tools/studio.mjs` — servidor local: sirve `dist/`, API de perfiles y medios, build, exportación y publicación. Modos `--mode=edit` y `--mode=view`.
- `tools/export.mjs` — comprobación previa, copia del sitio, ZIP, HTML único y `LEEME.html`.
- `tools/zip.mjs` — ZIP propio (deflate) sin dependencias; exporta sitios y copias de perfil.
- `tools/templates.mjs` + `tools/templates/*.json` — plantillas de estilo integradas, validación e importación/exportación de temas.
- `tools/editor/` — UI del editor (HTML/CSS/JS puro). Nunca se copia a `dist/`.
- `electron/main.mjs` — ventana, carpeta de datos en Documentos, build empaquetado y accesos directos.
- `src/lib/profiles.ts` — lectura de perfiles en build, perfil principal y reescritura de `/media/`.
- `src/lib/config.ts` — tipos y helpers `t(config, value, lang)` / `ui(config, lang, key)`.
- `src/pages/[lang]/index.astro` — perfil principal en la raíz.
- `src/pages/p/[slug]/[lang]/index.astro` — perfiles adicionales.
- `src/pages/p/[slug]/index.astro` — redirección al idioma por defecto.
- `astro.config.mjs` — integración que sirve los medios en dev y los copia al build.
- `functions/api/live/tiktok.ts` — proxy de TikTok.

## Reglas

1. **Datos fuera del código:** nada de nombres, URLs ni colores hardcodeados en componentes. Todo sale del perfil.
2. **Los perfiles se aíslan:** cada uno tiene su JSON y su `media/`. Las rutas internas son `/media/...`; el build las reescribe a `../media/...` (relativas a la página). No guardar rutas absolutas de otro perfil.
3. **El editor no se publica:** no volver a crear un editor en `src/pages/` ni incluirlo en `dist/`. La edición vive solo en `tools/editor/` + `tools/studio.mjs`.
4. **Perfil principal:** el que tiene `meta.default: true`. Publica en `/{lang}/`; el resto en `/p/<slug>/{lang}/`. Solo puede haber uno.
5. **Slugs:** `^[a-z0-9][a-z0-9-]{0,40}$`. El nombre visible se edita sin renombrar la carpeta.
6. **Autoguardado = escribir + compilar:** cada cambio dispara `PUT /api/profile/:slug` y `POST /api/build` con retardo (600 ms). La vista previa se recarga sola. Nunca descartar ediciones hechas mientras el build está en curso (`pendingSave`): se guardan al terminar. Si el build falla, se muestra el log y no se debe ocultar el error.
7. **Medios:** se suben por `POST /api/media/:slug?name=...`; extensiones permitidas en `studio.mjs`, máximo 40 MB. El servidor prioriza la carpeta del perfil sobre `dist/` para que la vista previa vea el archivo recién subido.
8. **Empaquetado:** Electron usa `PERFILES_DIR` y `ASTRO_OUT_DIR` para compilar en `Documentos\Perfil Studio`. `electron-builder` omite los `.d.ts` de Astro, por eso `ensureAstroTemplates()` restaura `templates/content/types.d.ts` desde `tools/astro-content-types.txt` antes de compilar. No eliminar ese archivo.
9. **Publicar:** `POST /api/publish` exige proyecto, Account ID y token; se guardan en `publish.json` fuera del proyecto. Wrangler se ejecuta con el Node de Electron. No imprimir el token en logs ni en la UI.
10. **Exportar:** el flujo principal es `POST /api/export` (`folder`, `zip` o `html`). Compila en una carpeta temporal con `EXPORT_PROFILE`/`EXPORT_LANGS`, copia el sitio sin `p/` y añade `LEEME.html`. Los diálogos nativos llegan por `options.dialogs`; sin ellos se responde `native_required` y el editor usa la descarga.
11. **Rutas portables:** los enlaces internos deben ser relativos (`../media/`, `../<idioma>/`, `./`). `astro.config.mjs` reescribe `/_astro/...` a relativo tras compilar. No introducir rutas absolutas nuevas en HTML ni en CSS, o GitHub Pages en subcarpeta se rompe.
12. **Sin dependencias innecesarias** en el sitio: animaciones con CSS/Tailwind. Electron/Wrangler/`qrcode` solo para la app.
13. **Plantillas:** toda plantilla pasa por `sanitizeTemplate` (colores válidos, números acotados, nombre obligatorio) antes de aplicarse o guardarse. Las integradas son solo lectura; las importadas viven en `plantillas/` (fuera del paquete) y se borran desde la galería. No incluir datos de un perfil (nombre, imágenes) en una plantilla: solo tema y ajustes de fondo.

## Verificación

- `npx astro check` y `npm run build` deben pasar.
- Editor y API: `npm run studio`, comprobar `/editar/`, `/api/profiles`, editar sin pulsar Guardar y que el perfil en disco y `/es/` cambien solos.
- Icono: `npm run icon`; `build/icon.ico` debe contener los tamaños 16–256 y estar dentro del `.exe` tras `npm run pack`.
- Vista: `npm run studio:view`; `/editar/` debe redirigir y toda la API de escritura debe dar 403.
- Exportación: `POST /api/export` con `format: zip` debe producir `index.html`, `es/`, `media/`, `_astro/` y `LEEME.html`; comprobar que las rutas del HTML son relativas y que `format: html` no tiene `<link rel="stylesheet">` ni referencias `../media/`.
- Portabilidad: servir el sitio exportado en una subcarpeta (por ejemplo `/repo/`) y comprobar que CSS, imágenes y cambio de idioma cargan.
- Plantillas: `GET /api/templates` debe listar las 8 integradas; una plantilla inválida responde 400; importar y borrar una personalizada la agrega/quita de la lista y del disco.
- Empaquetado: `npm run pack`; ejecutar `release/win-unpacked/Perfil Studio.exe` y revisar `Documentos\Perfil Studio\perfil-studio.log`; el build interno debe terminar con código 0.
- TikTok solo se puede probar con Pages (`npm run dev:pages`), no con `astro dev`.

## Detección de directo

- Twitch: `POST https://gql.twitch.tv/gql` con el Client-ID público `kimne78kx3ncx6brgo4mv6wki5h1ko`. `stream === null` → offline; con `id` → en vivo. Respaldo: `decapi.me/twitch/uptime`. **No usar `decapi.me/twitch/status`** (devuelve el título guardado).
- TikTok: `tiktok.com/api-live/user/room`, desde el servidor. En vivo solo si `liveRoom.status === 2`; `roomId` no basta.
- Siempre timeout y fallback silencioso: el badge nunca rompe la página.
