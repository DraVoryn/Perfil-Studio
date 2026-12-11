# Perfil Studio

Página tipo Linktree con estética Steam para canales de creador. Editor visual **sin código**, varios perfiles independientes y exportación a un sitio estático gratis (Cloudflare Pages, Netlify Drop, GitHub Pages o cualquier hosting).

Todo se edita en tu PC: nada se sube a internet hasta que exportas y publicas la carpeta.

![Editor de Perfil Studio](docs/editor.png)

## Qué hace

- **Editar y ver a la vez** — formulario a la izquierda, página real a la derecha, con vista de escritorio y celular.
- **Guardado automático** — al dejar de escribir se guarda, se recompila y la vista previa se recarga sola.
- **Tarjetas de enlace** — icono, título y descripción en español e inglés, URL, destacada y fondo propio.
- **Estado de directo** — Twitch y TikTok, manual o automático, más horario semanal.
- **Estilos completos** — colores, opacidad, desenfoque, bordes y fondos con vídeo o imagen; ocho plantillas incluidas.
- **Exportar en un clic** — carpeta, ZIP o un solo `.html`, con revisión previa y guías de publicación.
- **Dos idiomas** — español e inglés con selector, o solo el principal.
- **Rutas relativas** — la página funciona igual en la raíz de un dominio que en una subcarpeta (`usuario.github.io/mi-pagina/`).

![Página exportada](docs/preview.png)

## Descargar

Los paquetes están en [**Releases**](https://github.com/DraVoryn/Perfil-Studio/releases):

| Archivo | Qué hace |
| --- | --- |
| `Perfil-Studio-Instalador-0.1.1.exe` | Instala el programa y crea los accesos **Editar mi página** y **Ver mi página**. |
| `Perfil-Studio-Portatil-0.1.1.exe` | No instala nada; se abre directamente. |

- Windows 10 u 11, 64 bits. No hace falta tener Node instalado.
- Los `.exe` **no están firmados** (proyecto abierto, sin certificado). Windows mostrará *Editor desconocido* y SmartScreen puede pedir confirmación; es lo normal en programas nuevos descargados de internet.

La primera vez que abres la app se crea la carpeta de trabajo `Documentos\Perfil Studio` con los perfiles, las imágenes y el sitio compilado. Ahí puedes guardar tus copias de seguridad y ahí se queda también el token de Cloudflare si publicas desde la app.

## Primeros pasos

1. Abre **Perfil Studio**. Viene con un perfil de ejemplo llamado *Perfil Demo*.
2. Elige el perfil arriba, edita el formulario y mira cómo cambia la página a la derecha.
3. Pulsa **Exportar**, revisa los avisos y elige **Carpeta o ZIP**.
4. Sube esa carpeta a tu hosting y pega la dirección final en el asistente para generar el QR.

**Guardar** no es obligatorio (todo se guarda solo); sirve para forzar el guardado. **Ver** abre la página final en otra ventana, sin controles de edición. **Publicar** sube el sitio directo a Cloudflare Pages si configuras tus credenciales.

### Tarjetas

**+ Añadir tarjeta** crea un enlace nuevo. Cada tarjeta tiene icono, título y descripción en los dos idiomas, URL y opción de **destacada**; **Añadir fondo a la tarjeta** usa una imagen propia con opacidad y desenfoque. Las flechas reordenan y la ✕ elimina.

### Perfiles

- **+ Nuevo** crea un perfil desde cero, sin enlaces ni imagen de nadie.
- **Duplicar** copia el perfil actual con su contenido e imágenes.
- **Eliminar** borra el perfil y su carpeta (el principal no se puede borrar).
- Cada perfil se publica en una ruta distinta: el principal en la raíz del dominio y los demás en `/p/<nombre>/`.

### Imágenes, música y copias

Avatar, fondo de página, fondo de cada tarjeta, portada y canción se suben desde el editor y quedan en la carpeta del perfil.

- **Guardar copia (.zip)** descarga el perfil completo (textos, colores e imágenes); **Restaurar copia** lo importa como perfil nuevo. Sirve para moverlo de PC o compartir un tema.
- **Galería de plantillas** aplica estilos completos con vista previa: ocho integradas más las que importes.
- **Compartir mi estilo** descarga un `.json` con el tema actual; **Importar plantilla** lo restaura en otro equipo o perfil.

## Exportar y publicar

El botón **Exportar** abre un asistente de tres pasos:

1. **Revisar** — nombre, enlaces repetidos o vacíos, imágenes que faltan, peso de los archivos y contraste del texto. Los avisos no impiden exportar.
2. **Exportar** — **Carpeta o ZIP** (recomendado) o **Un solo archivo HTML**. La opción *Exportar solo el idioma principal* quita el selector de idioma.
3. **Subir** — guías paso a paso para Cloudflare Pages, Netlify Drop, GitHub Pages y dominio propio, más un QR si pegas la dirección final.

La carpeta incluye `index.html`, `es/`, `en/`, `media/`, `_astro/`, `.nojekyll` y un **`LEEME.html`** con las mismas instrucciones.

- **Actualizar** — vuelve a exportar y reemplaza los archivos en el mismo hosting.
- **Un solo HTML** — estilos, scripts e imágenes dentro del archivo (pesa más, no incluye el `LEEME`).
- **GitHub Pages** — sube el *contenido* de la carpeta, incluidas `es/`, `_astro/` y `.nojekyll` (ese archivo evita que GitHub ignore `_astro/` y la página salga sin estilos).

### Publicar en Cloudflare (opcional)

Con cuenta de Cloudflare, **Publicar** compila y sube el sitio sin pasar por la carpeta. La primera vez pide **Proyecto**, **Account ID** (32 caracteres) y un **API Token** con permiso *Cloudflare Pages: Edit*.

Se guarda en `Documentos\Perfil Studio\publish.json`, en texto plano y fuera del proyecto: **no compartas esa carpeta ni ese archivo**. Nunca se incluye en las exportaciones.

La función de TikTok (`functions/`) se despliega junto con el sitio: Twitch funciona en cualquier hosting, TikTok en vivo necesita Cloudflare Pages.

## Datos y privacidad

```
Documentos\Perfil Studio\
  perfiles\
    demo\
      perfil.json      contenido completo del canal
      media\           avatar, fondos, portadas
    otro-canal\
      perfil.json
      media\
  plantillas\          plantillas importadas
  publish.json         credenciales de Cloudflare (si las usas)
```

Las imágenes se guardan como `/media/archivo.jpg` y al compilar se reescriben a rutas relativas (`../media/...`), así un perfil se puede duplicar sin mezclar imágenes.

**Copia de seguridad:** copia `Documentos\Perfil Studio\perfiles`. Desinstalar la app no borra esa carpeta.

## Desarrollo

```bash
npm install
npm run build          # genera dist/ con todos los perfiles
npm run studio         # editor local en http://127.0.0.1:4310/editar/
npm run studio:view    # vista de solo lectura
npm run app            # editor dentro de Electron
npm run pack           # portátil + instalador en release/
npm run icon           # regenera build/icon.ico y build/icon.png
```

- `npx astro check` verifica tipos y componentes.
- El editor **no se publica**: vive en `tools/editor/` y solo lo sirve el servidor local. `dist/` no contiene formularios de edición.
- Astro usa `PERFILES_DIR` y `ASTRO_OUT_DIR` para compilar desde la app empaquetada. La exportación añade `EXPORT_PROFILE` (el perfil elegido pasa a la raíz) y `EXPORT_LANGS` (limita idiomas).
- `tools/export.mjs` genera la carpeta, el HTML único, el `LEEME` y el comprobador; `tools/zip.mjs` escribe y lee ZIP sin dependencias. El QR usa `qrcode`.
- `tools/templates/*.json` son las plantillas integradas y `tools/templates.mjs` las valida. Las importadas se guardan en `plantillas/` junto a los perfiles, fuera del proyecto empaquetado.
- La app empaquetada pasa los diálogos nativos (carpeta, guardar, abrir) desde `electron/main.mjs` a `tools/studio.mjs`.
- El icono se genera desde el SVG de `tools/make-icon.mjs`: cambia ahí colores o forma y ejecuta `npm run icon` y `npm run pack`.
- Los perfiles y el sitio se pueden generar a mano con `npm run build` y subir `dist/` a cualquier hosting estático.

## Licencia

[MIT](LICENSE) © 2026 DraVoryn. Puedes usar, modificar y redistribuir el proyecto citando la licencia.
