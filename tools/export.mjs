/**
 * Exportación del sitio: carpeta portable, ZIP, HTML único, comprobación
 * previa y hoja de instrucciones para subirlo a un hosting gratuito.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createZip } from './zip.mjs';

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const MAX_FILE = 25 * 1024 * 1024; // límite de Cloudflare Pages por archivo

function readConfig(profilesDir, slug) {
  return JSON.parse(fs.readFileSync(path.join(profilesDir, slug, 'perfil.json'), 'utf8'));
}

function mediaRefs(config) {
  const refs = new Set();
  const add = (value) => {
    if (typeof value === 'string' && value.startsWith('/media/')) refs.add(value);
  };

  add(config.creator?.avatar?.src);

  const background = config.background ?? {};
  if (background.type === 'video' && background.video?.src) {
    add(background.video.src);
    add(background.video.poster);
  } else if (background.image?.src && background.type !== 'css') {
    add(background.image.src);
  }

  for (const link of config.links ?? []) add(link.background?.src);

  if (config.music?.enabled) {
    add(config.music.src);
    add(config.music.cover);
  }

  add(config.seo?.ogImage);
  return [...refs];
}

function parseColor(value) {
  const text = String(value ?? '').trim();
  const short = text.match(/^#([0-9a-f]{3})$/i);
  if (short) {
    const [r, g, b] = short[1].split('').map((char) => parseInt(char + char, 16));
    return { r, g, b };
  }
  const full = text.match(/^#([0-9a-f]{6})$/i);
  if (full) {
    return {
      r: parseInt(full[1].slice(0, 2), 16),
      g: parseInt(full[1].slice(2, 4), 16),
      b: parseInt(full[1].slice(4, 6), 16),
    };
  }
  const rgb = text.match(/^rgba?\((\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  return null;
}

function luminance({ r, g, b }) {
  const channel = (value) => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Revisa el perfil antes de exportar. Devuelve avisos y errores legibles para
 * el asistente; no bloquea la exportación, solo informa.
 */
export function checkProfile(profilesDir, slug) {
  const issues = [];
  let config;
  try {
    config = readConfig(profilesDir, slug);
  } catch {
    return { ok: false, issues: [{ level: 'error', title: 'No se pudo leer el perfil', detail: '' }] };
  }

  const nameEs = config.creator?.name?.es || config.creator?.name?.en || '';
  if (!String(nameEs).trim()) {
    issues.push({ level: 'error', title: 'Falta el nombre', detail: 'Aparece en la tarjeta y en el título de la página.' });
  }

  const languages = config.meta?.languages ?? [];
  if (!languages.length) {
    issues.push({ level: 'error', title: 'No hay idiomas configurados', detail: 'Activa al menos un idioma.' });
  }

  const links = config.links ?? [];
  if (!links.length) {
    issues.push({ level: 'warn', title: 'La página no tiene tarjetas', detail: 'Añade al menos un enlace.' });
  }

  const seen = new Map();
  links.forEach((link, index) => {
    const url = String(link.url ?? '').trim();
    const label = link.label?.es || link.label?.en || `Tarjeta ${index + 1}`;
    if (!url || url === 'https://' || url === 'http://') {
      issues.push({ level: 'error', title: `“${label}” no tiene dirección`, detail: 'Escribe la URL de esa tarjeta.' });
      return;
    }
    if (!/^(https?:\/\/|mailto:)/i.test(url)) {
      issues.push({ level: 'warn', title: `La URL de “${label}” parece incompleta`, detail: url });
    }
    if (seen.has(url)) {
      issues.push({ level: 'warn', title: 'Hay dos tarjetas con la misma dirección', detail: url });
    } else {
      seen.set(url, label);
    }
  });

  const media = mediaRefs(config);
  let total = 0;
  for (const ref of media) {
    const file = path.join(profilesDir, slug, ref.replace(/^\/media\//, 'media/'));
    if (!fs.existsSync(file)) {
      issues.push({ level: 'error', title: 'Falta un archivo de imagen o audio', detail: ref });
      continue;
    }
    const { size } = fs.statSync(file);
    total += size;
    if (size > MAX_FILE) {
      issues.push({
        level: 'error',
        title: 'Un archivo supera el límite de 25 MB de Cloudflare Pages',
        detail: `${ref} (${(size / 1024 / 1024).toFixed(1)} MB)`,
      });
    } else if (size > 8 * 1024 * 1024) {
      issues.push({
        level: 'warn',
        title: 'Archivo pesado: la página tardará en cargar',
        detail: `${ref} (${(size / 1024 / 1024).toFixed(1)} MB)`,
      });
    }
  }
  if (total > 60 * 1024 * 1024) {
    issues.push({
      level: 'warn',
      title: 'La página pesa más de 60 MB',
      detail: 'Comprime las imágenes o el audio antes de publicarla.',
    });
  }

  const text = parseColor(config.theme?.textColor);
  const background = parseColor(config.theme?.background);
  if (text && background) {
    const ratio = contrastRatio(text, background);
    if (ratio < 4.5) {
      issues.push({
        level: 'warn',
        title: 'Poco contraste entre texto y fondo',
        detail: `Relación ${ratio.toFixed(1)}:1; lo recomendable es 4.5:1 o más.`,
      });
    }
  }

  const siteUrl = String(config.meta?.siteUrl ?? '').trim();
  if (siteUrl && !/^https?:\/\/[^/\s]+\.[^\s]+$/i.test(siteUrl)) {
    issues.push({ level: 'warn', title: 'La dirección del sitio no parece una URL', detail: siteUrl });
  }

  if (config.seo?.ogImage) {
    const file = path.join(profilesDir, slug, config.seo.ogImage.replace(/^\/media\//, 'media/'));
    if (config.seo.ogImage.startsWith('/media/') && !fs.existsSync(file)) {
      issues.push({ level: 'warn', title: 'Falta la imagen para compartir', detail: config.seo.ogImage });
    }
  }

  return {
    ok: !issues.some((issue) => issue.level === 'error'),
    issues,
    summary: { media: media.length, bytes: total, links: links.length },
  };
}

/** Copia el sitio generado a una carpeta de destino, sin los perfiles secundarios. */
export function copySite(siteDir, targetDir, options = {}) {
  const skip = new Set(options.skip ?? ['p']);
  let files = 0;
  let bytes = 0;

  const copy = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (entry.name === '.DS_Store') continue;
      const source = path.join(from, entry.name);
      const target = path.join(to, entry.name);
      if (entry.isDirectory()) {
        if (to === targetDir && skip.has(entry.name)) continue;
        fs.mkdirSync(target, { recursive: true });
        copy(source, target);
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(source, target);
        files += 1;
        bytes += fs.statSync(target).size;
      }
    }
  };

  fs.mkdirSync(targetDir, { recursive: true });
  copy(siteDir, targetDir);
  return { files, bytes };
}

function walk(dir, base = dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, list);
    else list.push({ full, name: path.relative(base, full).split(path.sep).join('/') });
  }
  return list;
}

export function zipDirectory(dir) {
  const entries = walk(dir).map(({ full, name }) => ({ name, data: fs.readFileSync(full) }));
  return createZip(entries);
}

/** Convierte el sitio exportado en un único HTML autocontenido. */
export function inlineSingleFile(siteDir, defaultLang) {
  const pageFile = path.join(siteDir, defaultLang, 'index.html');
  let html = fs.readFileSync(pageFile, 'utf8');

  const toDataUri = (file) => {
    const extension = path.extname(file).toLowerCase();
    const mime = MIME[extension] ?? 'application/octet-stream';
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  };

  // Imágenes, audio y vídeo del perfil.
  html = html.replace(/(\.\.\/media\/|\.\/media\/)([^"'()\s]+)/g, (match, _prefix, name) => {
    const file = path.join(siteDir, 'media', name);
    return fs.existsSync(file) ? toDataUri(file) : match;
  });

  // Hoja de estilos: se incrusta para que no dependa de la carpeta _astro.
  html = html.replace(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_match, href) => {
    const file = path.resolve(path.dirname(pageFile), href);
    if (!fs.existsSync(file)) return '';
    return `<style>${fs.readFileSync(file, 'utf8')}</style>`;
  });

  html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>/g, '');

  html = html.replace(/<link[^>]+rel="icon"[^>]*href="([^"]+)"[^>]*>/g, (match, href) => {
    const file = path.resolve(path.dirname(pageFile), href);
    return fs.existsSync(file) ? `<link rel="icon" href="${toDataUri(file)}" />` : match;
  });

  return { html, bytes: Buffer.byteLength(html) };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

/** Hoja de instrucciones incluida junto al sitio exportado. */
export function guidePage(name) {
  const title = escapeHtml(name || 'Mi página');
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} — cómo subir tu página</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 2rem 1.25rem 4rem; background: #0b0910; color: #f2eaff; font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 720px; margin: 0 auto; }
  h1 { font-size: 1.6rem; margin: 0 0 .25rem; }
  p.lead { color: #b9a8d6; margin: 0 0 2rem; }
  section { border: 1px solid #2a2140; border-radius: 16px; padding: 1.1rem 1.25rem; margin: 0 0 1rem; background: #141020; }
  h2 { font-size: 1.05rem; margin: 0 0 .6rem; display: flex; gap: .5rem; align-items: baseline; }
  h2 span { color: #b98cff; font-size: .8rem; font-weight: 600; }
  ol { margin: 0; padding-left: 1.2rem; }
  li { margin: .35rem 0; }
  a { color: #c9a7ff; }
  code { background: #241b36; padding: .1rem .35rem; border-radius: 6px; font-size: .9em; }
  .note { color: #b9a8d6; font-size: .9rem; margin-top: .6rem; }
  .page-link { display: inline-block; margin: 0 0 1.5rem; padding: .6rem 1rem; border-radius: 999px; background: #b98cff; color: #180a2b; font-weight: 700; text-decoration: none; }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <p class="lead">Tu página está lista en esta carpeta. Elige un hosting gratuito, sin pagar dominio.</p>
  <a class="page-link" href="./index.html">Ver mi página</a>

  <section>
    <h2>Cloudflare Pages <span>gratis · recomendado</span></h2>
    <ol>
      <li>Entra en <a href="https://dash.cloudflare.com/" target="_blank" rel="noopener">dash.cloudflare.com</a> y crea una cuenta gratuita.</li>
      <li>En <strong>Workers &amp; Pages</strong> pulsa <strong>Create</strong> → <strong>Pages</strong> → <strong>Upload assets</strong>.</li>
      <li>Ponle un nombre y arrastra <strong>toda esta carpeta</strong>.</li>
      <li>Pulsa <strong>Deploy site</strong>. Tu dirección será <code>nombre.pages.dev</code>.</li>
    </ol>
    <p class="note">Para actualizar: vuelve a exportar, entra al proyecto y sube la carpeta de nuevo.</p>
  </section>

  <section>
    <h2>Netlify Drop <span>gratis · sin cuenta al principio</span></h2>
    <ol>
      <li>Abre <a href="https://app.netlify.com/drop" target="_blank" rel="noopener">app.netlify.com/drop</a>.</li>
      <li>Arrastra esta carpeta a la página.</li>
      <li>Te dará una dirección <code>algo.netlify.app</code> al instante.</li>
      <li>Crea una cuenta gratuita si quieres conservarla y poder actualizarla.</li>
    </ol>
  </section>

  <section>
    <h2>GitHub Pages <span>gratis · para quien ya usa GitHub</span></h2>
    <ol>
      <li>Crea un repositorio público nuevo en <a href="https://github.com/new" target="_blank" rel="noopener">github.com/new</a>.</li>
      <li>En el repositorio pulsa <strong>Add file</strong> → <strong>Upload files</strong> y sube el contenido de esta carpeta (incluida la carpeta <code>es</code> y <code>_astro</code>).</li>
      <li>Ve a <strong>Settings</strong> → <strong>Pages</strong> y elige <strong>Deploy from a branch</strong> → <code>main</code> → <code>/ (root)</code>.</li>
      <li>En unos minutos estará en <code>tuusuario.github.io/nombre-del-repo</code>.</li>
    </ol>
    <p class="note">Las rutas de esta exportación son relativas, así que funciona dentro de una subcarpeta.</p>
  </section>

  <section>
    <h2>Dominio propio <span>opcional</span></h2>
    <ol>
      <li>Compra un dominio (unos 10–12 USD al año) en cualquier registrador.</li>
      <li>En Cloudflare Pages abre tu proyecto → <strong>Custom domains</strong> → añade el dominio y sigue el DNS que te indique.</li>
      <li>También puedes usar un subdominio, por ejemplo <code>links.tudominio.com</code>.</li>
    </ol>
  </section>

  <section>
    <h2>Consejos</h2>
    <ul>
      <li>No cambies los nombres de las carpetas: las rutas son relativas.</li>
      <li>Si usas un solo idioma, exporta solo ese idioma para que no queden enlaces vacíos.</li>
      <li>Vuelve a exportar y reemplaza los archivos cada vez que edites tu perfil.</li>
    </ul>
  </section>
</main>
</body>
</html>`;
}
