import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

const PROJECT_ROOT = process.cwd();
const PROFILES_DIR = process.env.PERFILES_DIR
  ? path.resolve(process.env.PERFILES_DIR)
  : path.join(PROJECT_ROOT, 'perfiles');
const OUT_DIR = process.env.ASTRO_OUT_DIR ? path.resolve(process.env.ASTRO_OUT_DIR) : './dist';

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

function readProfileConfig(slug) {
  try {
    return JSON.parse(fs.readFileSync(path.join(PROFILES_DIR, slug, 'perfil.json'), 'utf8'));
  } catch {
    return null;
  }
}

function isDefaultProfile(slug) {
  if (process.env.EXPORT_PROFILE) return slug === process.env.EXPORT_PROFILE;
  return readProfileConfig(slug)?.meta?.default === true;
}

function profileDirs() {
  if (!fs.existsSync(PROFILES_DIR)) return [];
  return fs
    .readdirSync(PROFILES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((slug) => fs.existsSync(path.join(PROFILES_DIR, slug, 'perfil.json')));
}

/** Recorre un directorio y devuelve los archivos con la extensión indicada. */
function walkFiles(dir, extension, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, extension, found);
    else if (entry.name.endsWith(extension)) found.push(full);
  }
  return found;
}

/** Prefijo relativo desde un archivo hasta la raíz del sitio. */
function relativePrefix(outDir, file) {
  const depth = path
    .relative(outDir, path.dirname(file))
    .split(path.sep)
    .filter(Boolean).length;
  return depth === 0 ? './' : '../'.repeat(depth);
}

/**
 * Astro genera los assets con rutas absolutas (`/_astro/...`). Para que el
 * sitio funcione en GitHub Pages o en cualquier subcarpeta, se reescriben a
 * rutas relativas según la profundidad de cada página.
 */
function makePathsRelative(outDir) {
  for (const file of walkFiles(outDir, '.html')) {
    const prefix = relativePrefix(outDir, file);
    const source = fs.readFileSync(file, 'utf8');
    const next = source
      .replace(/(\b(?:href|src|poster)=)"\/(?!\/)/g, `$1"${prefix}`)
      .replace(/url\((["']?)\/(?!\/)/g, `url($1${prefix}`);
    if (next !== source) fs.writeFileSync(file, next);
  }

  for (const file of walkFiles(outDir, '.css')) {
    const prefix = relativePrefix(outDir, file);
    const source = fs.readFileSync(file, 'utf8');
    const next = source.replace(/url\((["']?)\/(?!\/)/g, `url($1${prefix}`);
    if (next !== source) fs.writeFileSync(file, next);
  }
}

/**
 * Sirve `perfiles/<slug>/media` en desarrollo y copia esos archivos al build
 * final. El perfil principal publica en /media, el resto en /p/<slug>/media.
 */
function profileMedia() {
  return {
    name: 'perfil-media',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, res, next) => {
          let pathname = '';
          try {
            pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname);
          } catch {
            return next();
          }

          const match =
            pathname.match(/^\/p\/([\w.-]+)\/media\/(.+)$/) ??
            pathname.match(/^\/media\/(.+)$/);
          if (!match) return next();

          const slug = match.length === 3 ? match[1] : profileDirs().find(isDefaultProfile);
          const relative = match.length === 3 ? match[2] : match[1];
          if (!slug) return next();

          const mediaRoot = path.join(PROFILES_DIR, slug, 'media');
          const file = path.resolve(mediaRoot, relative);
          if (!file.startsWith(path.resolve(mediaRoot)) || !fs.existsSync(file)) return next();

          res.setHeader('content-type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
          res.setHeader('cache-control', 'no-store');
          fs.createReadStream(file).pipe(res);
        });
      },
      'astro:build:done': ({ dir }) => {
        const outDir = fileURLToPath(dir);
        for (const slug of profileDirs()) {
          const source = path.join(PROFILES_DIR, slug, 'media');
          if (!fs.existsSync(source)) continue;
          const target = isDefaultProfile(slug)
            ? path.join(outDir, 'media')
            : path.join(outDir, 'p', slug, 'media');
          fs.mkdirSync(target, { recursive: true });
          fs.cpSync(source, target, { recursive: true });
        }

        makePathsRelative(outDir);
      },
    },
  };
}

// Cambia `site` por el dominio final (Cloudflare Pages) para que OpenGraph y
// el sitemap generen URLs absolutas correctas.
export default defineConfig({
  site: 'https://example.com',
  output: 'static',
  outDir: OUT_DIR,
  trailingSlash: 'always',
  integrations: [profileMedia()],
  vite: {
    plugins: [tailwindcss()],
  },
});
