# Perfil Studio

Página tipo Linktree con estética Steam para canales de creador, con **editor visual sin código** y **perfiles independientes**. La edición y la vista previa corren en el equipo; la página se **exporta** como sitio estático para subirla a un hosting gratuito (Cloudflare Pages, Netlify Drop, GitHub Pages o cualquiera).

## Instalar

Hay dos paquetes en `release/`:

- `Perfil-Studio-Instalador-0.1.1.exe` — instala el programa y crea los accesos **Editar mi página** y **Ver mi página**.
- `Perfil-Studio-Portatil-0.1.1.exe` — no instala nada; se abre directamente.

No hace falta tener Node instalado para usar los paquetes. En la primera apertura se crea la carpeta de trabajo en `Documentos\Perfil Studio` con los perfiles, las imágenes y el sitio compilado.

## Usar

1. Abre **Perfil Studio**.
2. Elige un perfil en la lista superior (por ejemplo, *Perfil Demo*).
3. Edita con el formulario de la izquierda. La derecha muestra la página real y **se actualiza sola**: al dejar de escribir se guarda el perfil, se recompila y la vista previa se recarga. Cambia entre **Escritorio** y **Celular**.
4. El estado arriba a la derecha indica *Guardando…*, *Actualizando la vista…* o *Guardado*.
5. **Guardar** no es necesario (todo se guarda solo); sirve para forzar el guardado al instante. **Ver** abre la página final en otra ventana, sin controles de edición.

### Tarjetas

- **+ Añadir tarjeta** crea un enlace nuevo.
- Cada tarjeta tiene icono, título y descripción en español e inglés, URL y opción de **destacada**.
- **Añadir fondo a la tarjeta** usa una imagen propia de esa tarjeta, con opacidad y desenfoque.
- Las flechas reordenan y la ✕ elimina.

### Perfiles

- **+ Nuevo** crea un perfil genérico desde cero, sin enlaces ni imagen de nadie.
- **Duplicar** copia el perfil actual con su contenido e imágenes.
- **Eliminar** borra el perfil y su carpeta (el perfil principal no se puede borrar).
- Cada perfil se publica en una ruta distinta: el principal en la raíz del dominio y los demás en `/p/<nombre>/`.

### Imágenes y música

Avatar, fondo de página, fondo de cada tarjeta, portada y canción se suben desde el editor y quedan en la carpeta del perfil. Nada se sube a internet hasta que exportes y subas la carpeta.

### Copia y estilos

- **Guardar copia (.zip)** descarga el perfil completo (textos, colores e imágenes).
- **Restaurar copia** importa ese ZIP como un perfil nuevo; sirve para moverlo de PC o compartir un tema.
- **Galería de plantillas** aplica estilos completos (colores, bordes y ajustes de fondo) con una vista previa. Incluye ocho integradas y las que importes.
- **Compartir mi estilo** descarga un `.json` con el tema actual; **Importar plantilla** restaura ese archivo en otro equipo o perfil. Las plantillas importadas se pueden borrar desde la galería.

## Exportar tu página

El botón **Exportar** abre un asistente de tres pasos:

1. **Revisar**: comprueba nombre, enlaces repetidos o vacíos, imágenes que faltan, peso de los archivos y contraste del texto. Los avisos no impiden exportar.
2. **Exportar**: elige **Carpeta o ZIP** (recomendado) o **Un solo archivo HTML**. En la app se puede elegir la carpeta de destino; si no, se descarga el ZIP. La opción *Exportar solo el idioma principal* quita el selector de idioma.
3. **Subir**: muestra guías paso a paso para Cloudflare Pages, Netlify Drop, GitHub Pages y dominio propio, además de un QR si pegas la dirección final.

La carpeta exportada incluye `index.html`, `es/`, `en/`, `media/`, `_astro/`, `.nojekyll` y un **`LEEME.html`** con las mismas instrucciones. El sitio usa **rutas relativas**, así que funciona igual en la raíz de un dominio que en una subcarpeta como `usuario.github.io/mi-pagina/`.

- **Actualizar**: vuelve a exportar y reemplaza los archivos en el mismo hosting.
- **Un solo HTML**: mete estilos, scripts e imágenes dentro del archivo (pesa más). No incluye el `LEEME`.
- **GitHub Pages**: sube el *contenido* de la carpeta, incluidas `es/`, `_astro/` y `.nojekyll`; ese archivo evita que GitHub ignore `_astro/` y la página salga sin estilos. Las rutas ya son relativas.

## Publicar (opcional)

Si ya tienes cuenta de Cloudflare, el botón **Publicar** compila y sube el sitio directo a Cloudflare Pages sin pasar por la carpeta. La primera vez pide:

- **Proyecto**: el nombre del proyecto en Cloudflare Pages.
- **Account ID**: el identificador de la cuenta (32 caracteres).
- **API Token**: un token con permiso *Cloudflare Pages: Edit*.

Después queda guardado en `Documentos\Perfil Studio\publish.json` y solo se pulsa **Publicar**. El token se guarda en texto plano en ese archivo: no compartas la carpeta.

La función de TikTok (`functions/`) se despliega junto con el sitio. Twitch funciona en cualquier hosting; TikTok en vivo necesita Cloudflare Pages.

## Estructura de datos

```
perfiles/
  demo/
    perfil.json      contenido completo del canal
    media/           avatar, fondos, portadas
  otro-canal/
    perfil.json
    media/
```

Las rutas de las imágenes se guardan como `/media/archivo.jpg` y al compilar se reescriben a rutas relativas (`../media/...`), de modo que funcionan en la app, en un dominio y en una subcarpeta. Por eso un perfil se puede duplicar sin que las imágenes se mezclen.

**Copia de seguridad:** copia `Documentos\Perfil Studio\perfiles` (o `perfiles/` en el proyecto) para conservar todos los perfiles.

## Icono y firma

El icono de la app está en `build/icon.ico` y `build/icon.png`, y lo usan el instalador, el acceso directo y la ventana. Se regenera con:

```bash
npm run icon
```

El dibujo está en `tools/make-icon.mjs` (un SVG); cambia ahí los colores o la forma y vuelve a ejecutar el comando y `npm run pack`.

Por ahora los paquetes se distribuyen **sin firmar**: la firma se deja para cuando tengas un certificado o Azure Trusted Signing con reputación. Sin firma, Windows muestra *Editor desconocido* y SmartScreen puede pedir confirmación; eso pasa con cualquier programa descargado de internet. Cuando toque firmar, hay tres caminos:

1. **Certificado de firma de código comprado** (OV o EV). Se configura en `electron-builder.yml` y se firma al empaquetar:
   ```yaml
   win:
     publisherName: "Tu nombre o empresa"
     signtoolOptions:
       certificateFile: build/certificado.pfx
       certificatePassword: ${env.CSC_KEY_PASSWORD}
       rfc3161TimeStampServer: http://timestamp.digicert.com
   ```
   Y al compilar: `CSC_KEY_PASSWORD=... npm run pack`. Si el certificado está en el almacén de Windows (token USB con su software instalado), en vez de `certificateFile` se usa `certificateSubjectName: "Tu nombre o empresa"`. Los OV/EV actuales suelen venir en token o nube, no como `.pfx`.
2. **Azure Trusted Signing** (unos 10 USD/mes): firma en la nube sin token y electron-builder 26 la soporta con `win.azureSignOptions`:
   ```yaml
   win:
     azureSignOptions:
       publisherName: "Tu nombre o empresa"
       endpoint: https://eus.codesigning.azure.net
       certificateProfileName: perfil-de-firma
       codeSigningAccountName: cuenta-de-firma
   ```
   Requiere una cuenta de Azure, validar la identidad (para personas físicas Microsoft pide antigüedad; para empresas, datos fiscales) y las credenciales de la app registration en el entorno. No se puede combinar con `signtoolOptions`.
3. **Certificado autofirmado** (gratis, solo para ti): Windows seguirá avisando en otros equipos hasta que instalen el certificado en *Entidades de certificación raíz de confianza*. Sirve para probar, no para repartir el programa.

Incluso firmado, SmartScreen puede avisar hasta que el archivo gane reputación (descargas durante días o semanas). Un certificado EV la da antes.

## Desarrollo

```bash
npm install
npm run build          # genera dist/ con todos los perfiles
npm run studio         # editor local en http://127.0.0.1:4310/editar/
npm run studio:view    # vista de solo lectura
npm run app            # editor dentro de Electron
npm run pack           # portátil + instalador en release/
```

- `npx astro check` verifica tipos y componentes.
- El editor **no se publica**: vive en `tools/editor/` y solo lo sirve el servidor local. `dist/` no contiene formularios de edición.
- Astro usa `PERFILES_DIR` y `ASTRO_OUT_DIR` para compilar desde la app empaquetada. La exportación añade `EXPORT_PROFILE` (el perfil elegido pasa a la raíz) y `EXPORT_LANGS` (limita idiomas).
- `tools/export.mjs` genera la carpeta, el HTML único, el `LEEME` y el comprobador; `tools/zip.mjs` escribe y lee ZIP sin dependencias. El QR usa el paquete `qrcode`.
- `tools/templates/*.json` son las plantillas integradas; `tools/templates.mjs` las valida y gestiona. Las importadas se guardan en `plantillas/` junto a los perfiles (en la app, `Documentos\Perfil Studio\plantillas`), fuera del proyecto empaquetado.
- La app empaquetada pasa los diálogos nativos (carpeta, guardar, abrir) desde `electron/main.mjs` a `tools/studio.mjs`.
- Los perfiles y el sitio exportado también se pueden generar a mano con `npm run build` y subir `dist/` a cualquier hosting estático.
