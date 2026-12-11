#!/usr/bin/env node
/**
 * Perfil Studio — servidor local.
 *
 * Modos:
 *   --mode=edit   editor visual + API de guardado
 *   --mode=view   solo la página final, sin API de escritura
 *
 * Sin dependencias: usa únicamente Node. Se puede importar desde Electron.
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { readZip } from './zip.mjs';
import { checkProfile, copySite, guidePage, inlineSingleFile, zipDirectory } from './export.mjs';
import { listTemplates, saveTemplate, removeTemplate } from './templates.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const MEDIA_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.svg', '.mp4', '.webm', '.mp3', '.ogg', '.wav']);
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const MAX_UPLOAD = 40 * 1024 * 1024;

function mime(file) {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function sendFile(res, file, cache = 'no-store') {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  res.writeHead(200, { 'content-type': mime(file), 'cache-control': cache });
  fs.createReadStream(file).pipe(res);
  return true;
}

function readBody(req, limit = MAX_UPLOAD) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req, 5 * 1024 * 1024);
  return JSON.parse(raw.toString('utf8') || '{}');
}

function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function safeName(value) {
  const name = path.basename(String(value ?? '')).replace(/[^\w.\- ]+/g, '-').trim();
  if (!name || name.startsWith('.')) return '';
  if (!MEDIA_EXT.has(path.extname(name).toLowerCase())) return '';
  return name.slice(0, 120);
}

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function isLocalRequest(req, port) {
  const host = String(req.headers.host ?? '').toLowerCase();
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (!allowedHosts.has(host)) return false;

  const origin = req.headers.origin;
  if (origin) {
    try {
      if (!allowedHosts.has(new URL(origin).host.toLowerCase())) return false;
    } catch {
      return false;
    }
  }

  const site = req.headers['sec-fetch-site'];
  return !site || site === 'same-origin' || site === 'none';
}

export async function startStudio(options = {}) {
  const root = path.resolve(options.root ?? PROJECT_ROOT);
  const profilesDir = path.resolve(options.profilesDir ?? path.join(root, 'perfiles'));
  const distDir = path.resolve(options.distDir ?? path.join(root, 'dist'));
  const editorDir = path.resolve(options.editorDir ?? path.join(HERE, 'editor'));
  const builtinTemplatesDir = path.resolve(options.builtinTemplatesDir ?? path.join(HERE, 'templates'));
  const templatesDir = path.resolve(
    options.templatesDir ?? path.join(profilesDir, '..', 'plantillas')
  );
  const mode = options.mode === 'view' ? 'view' : 'edit';
  const initialProfile = options.profile ?? null;
  const buildFn = options.buildFn ?? null;
  const publishFn = options.publishFn ?? null;
  const dialogs = options.dialogs ?? null;
  const documentsDir = path.resolve(options.documentsDir ?? os.homedir());
  const settingsFile = path.resolve(
    options.settingsFile ?? path.join(profilesDir, '..', 'publish.json')
  );

  fs.mkdirSync(profilesDir, { recursive: true });

  const listProfiles = () =>
    fs
      .readdirSync(profilesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const file = path.join(profilesDir, entry.name, 'perfil.json');
        if (!fs.existsSync(file)) return null;
        try {
          const config = JSON.parse(fs.readFileSync(file, 'utf8'));
          return {
            slug: entry.name,
            name: config.creator?.name?.es || config.creator?.name?.en || entry.name,
            handle: config.creator?.handle ?? '',
            avatar: config.creator?.avatar?.src ?? '',
            isDefault: config.meta?.default === true,
            languages: config.meta?.languages ?? ['es'],
            defaultLang: config.meta?.defaultLang ?? 'es',
            updatedAt: fs.statSync(file).mtimeMs,
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return a.slug.localeCompare(b.slug);
      });

  const getProfileFile = (slug) => path.join(profilesDir, slug, 'perfil.json');

  function defaultSlug() {
    return listProfiles()[0]?.slug ?? null;
  }

  function profileUrl(slug) {
    const profiles = listProfiles();
    const profile = profiles.find((item) => item.slug === slug) ?? profiles[0];
    if (!profile) return '/';
    return profile.isDefault
      ? `/${profile.defaultLang}/`
      : `/p/${profile.slug}/${profile.defaultLang}/`;
  }

  /* ---------- Build ---------- */

  let buildChain = Promise.resolve();
  let lastBuild = { ok: null, at: null, log: '' };

  function runBuild(extraEnv = {}) {
    const task = () =>
      new Promise((resolve) => {
        if (buildFn) {
          Promise.resolve(buildFn(extraEnv))
            .then((result) => {
              lastBuild = { ok: result?.ok !== false, at: Date.now(), log: result?.log ?? '' };
              resolve(lastBuild);
            })
            .catch((error) => {
              lastBuild = { ok: false, at: Date.now(), log: String(error?.stack ?? error) };
              resolve(lastBuild);
            });
          return;
        }

        const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
        const child = spawn(npm, ['run', 'build'], {
          cwd: root,
          env: { ...process.env, ...extraEnv, FORCE_COLOR: '0', NO_UPDATE_NOTIFIER: '1' },
          shell: process.platform === 'win32',
        });

        let log = '';
        const append = (chunk) => {
          log += chunk.toString();
          if (log.length > 40000) log = log.slice(-40000);
        };
        child.stdout.on('data', append);
        child.stderr.on('data', append);

        const timer = setTimeout(() => child.kill(), 180000);
        child.on('error', (error) => {
          clearTimeout(timer);
          lastBuild = { ok: false, at: Date.now(), log: `${log}\n${error}` };
          resolve(lastBuild);
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          lastBuild = { ok: code === 0, at: Date.now(), log: log.slice(-12000) };
          resolve(lastBuild);
        });
      });

    buildChain = buildChain.then(task, task);
    return buildChain;
  }

  /* ---------- Publicación ---------- */

  function readPublishSettings() {
    try {
      return JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    } catch {
      return {};
    }
  }

  function runWrangler(settings) {
    return new Promise((resolve) => {
      const local = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
      const args = [
        'pages',
        'deploy',
        distDir,
        '--project-name',
        settings.project,
        '--branch',
        'main',
        '--commit-dirty=true',
      ];

      const hasLocal = fs.existsSync(local);
      const command = hasLocal ? process.execPath : process.platform === 'win32' ? 'npx.cmd' : 'npx';
      const commandArgs = hasLocal ? [local, ...args] : ['wrangler', ...args];

      const child = spawn(command, commandArgs, {
        cwd: root,
        env: {
          ...process.env,
          CLOUDFLARE_API_TOKEN: settings.token,
          CLOUDFLARE_ACCOUNT_ID: settings.accountId,
          CI: '1',
          FORCE_COLOR: '0',
          NO_UPDATE_NOTIFIER: '1',
        },
        shell: !hasLocal && process.platform === 'win32',
      });

      let log = '';
      const append = (chunk) => {
        log += chunk.toString();
        if (log.length > 60000) log = log.slice(-60000);
      };
      child.stdout.on('data', append);
      child.stderr.on('data', append);

      const timer = setTimeout(() => child.kill(), 300000);
      child.on('error', (error) => {
        clearTimeout(timer);
        resolve({ ok: false, log: `${log}\n${error}` });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ ok: code === 0, log: log.slice(-20000) });
      });
    });
  }

  /* ---------- Perfiles ---------- */

  function defaultConfig(slug) {
    const profiles = listProfiles();
    const baseSlug = profiles.find((item) => item.isDefault)?.slug ?? profiles[0]?.slug;
    const baseFile = baseSlug ? getProfileFile(baseSlug) : null;
    const base = baseFile ? JSON.parse(fs.readFileSync(baseFile, 'utf8')) : {};

    const config = JSON.parse(JSON.stringify(base));
    config.meta = {
      ...(config.meta ?? {}),
      default: false,
      defaultLang: config.meta?.defaultLang ?? 'es',
      languages: config.meta?.languages ?? ['es', 'en'],
      // Cada perfil empieza sin dominio: se rellena solo si tiene uno propio.
      siteUrl: '',
    };
    config.creator = {
      ...(config.creator ?? {}),
      name: { es: 'Nuevo perfil', en: 'New profile' },
      handle: `@${slug}`,
      tagline: { es: '', en: '' },
      avatar: {
        src: '/media/avatar.svg',
        alt: { es: 'Avatar del perfil', en: 'Profile avatar' },
      },
    };
    config.background = {
      ...(config.background ?? {}),
      type: 'css',
      image: { ...(config.background?.image ?? {}), src: '' },
      video: { ...(config.background?.video ?? {}), src: '', poster: '' },
    };
    config.links = [];
    config.schedule = {
      ...(config.schedule ?? {}),
      enabled: false,
      entries: [],
    };
    config.music = { ...(config.music ?? {}), enabled: false, src: '', cover: '' };
    config.status = {
      ...(config.status ?? {}),
      mode: 'auto',
      platforms: [],
    };
    config.seo = {
      ...(config.seo ?? {}),
      title: { es: 'Nuevo perfil', en: 'New profile' },
      description: { es: '', en: '' },
      ogImage: '/media/avatar.svg',
    };
    return config;
  }

  function createAvatarSvg(dir) {
    const file = path.join(dir, 'avatar.svg');
    if (fs.existsSync(file)) return;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b98cff"/><stop offset="1" stop-color="#4b2a7a"/></linearGradient></defs><rect width="128" height="128" rx="64" fill="url(#g)"/><circle cx="64" cy="50" r="22" fill="#f4edff" opacity=".85"/><path d="M24 112c6-24 22-34 40-34s34 10 40 34" fill="#f4edff" opacity=".85"/></svg>`;
    fs.writeFileSync(file, svg);
  }

  /* ---------- Exportación ---------- */

  let lastExport = null;

  function profileName(slug) {
    return listProfiles().find((item) => item.slug === slug)?.name ?? slug;
  }

  function uniqueDir(parent, base) {
    let candidate = path.join(parent, base);
    let counter = 2;
    while (fs.existsSync(candidate)) {
      candidate = path.join(parent, `${base}-${counter}`);
      counter += 1;
    }
    return candidate;
  }

  /** Compila el perfil como si fuera el principal, en una carpeta temporal. */
  async function exportSite(slug, languages) {
    const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'perfil-export-'));
    const env = { EXPORT_PROFILE: slug, ASTRO_OUT_DIR: outDir };
    if (languages?.length) env.EXPORT_LANGS = languages.join(',');

    const result = await runBuild(env);
    if (!result.ok) {
      await fsp.rm(outDir, { recursive: true, force: true });
      const error = new Error('build_failed');
      error.log = result.log;
      throw error;
    }
    return outDir;
  }

  function writeGuide(target, slug) {
    const html = guidePage(profileName(slug));
    fs.writeFileSync(path.join(target, 'LEEME.html'), html);
    return Buffer.byteLength(html);
  }

  async function buildExportFolder(slug, languages) {
    const siteDir = await exportSite(slug, languages);
    const staging = await fsp.mkdtemp(path.join(os.tmpdir(), 'perfil-zip-'));
    try {
      const counts = copySite(siteDir, staging);
      const guideBytes = writeGuide(staging, slug);
      return { staging, files: counts.files + 1, bytes: counts.bytes + guideBytes };
    } finally {
      await fsp.rm(siteDir, { recursive: true, force: true });
    }
  }

  async function exportAsFolder(slug, languages) {
    if (!dialogs?.chooseFolder) {
      const error = new Error('native_required');
      error.code = 'native_required';
      throw error;
    }
    const parent = await dialogs.chooseFolder({
      title: 'Elige dónde guardar tu página',
      defaultPath: documentsDir,
    });
    if (!parent) return { canceled: true };

    const target = uniqueDir(parent, `mi-pagina-${slug}`);
    const siteDir = await exportSite(slug, languages);
    try {
      const counts = copySite(siteDir, target);
      const guideBytes = writeGuide(target, slug);
      lastExport = { folder: target, page: path.join(target, 'index.html') };
      return {
        ok: true,
        format: 'folder',
        folder: target,
        files: counts.files + 1,
        bytes: counts.bytes + guideBytes,
      };
    } finally {
      await fsp.rm(siteDir, { recursive: true, force: true });
    }
  }

  async function exportZipBuffer(slug, languages) {
    const { staging } = await buildExportFolder(slug, languages);
    try {
      return zipDirectory(staging);
    } finally {
      await fsp.rm(staging, { recursive: true, force: true });
    }
  }

  async function exportSingleHtml(slug) {
    const profile = listProfiles().find((item) => item.slug === slug);
    const lang = profile?.defaultLang ?? 'es';
    const siteDir = await exportSite(slug, [lang]);
    try {
      return inlineSingleFile(siteDir, lang);
    } finally {
      await fsp.rm(siteDir, { recursive: true, force: true });
    }
  }

  /* ---------- API ---------- */

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]

    if (mode === 'view') {
      return json(res, 403, { error: 'read_only' });
    }

    if (parts[1] === 'health') {
      return json(res, 200, {
        ok: true,
        mode,
        lastBuild,
        desktop: Boolean(process.versions.electron),
        canChooseFolder: Boolean(dialogs?.chooseFolder),
        canSaveFile: Boolean(dialogs?.chooseSave),
      });
    }

    if (parts[1] === 'qr' && req.method === 'GET') {
      const text = String(url.searchParams.get('text') ?? '').slice(0, 600);
      if (!text) return json(res, 400, { error: 'text_required' });
      const svg = await QRCode.toString(text, {
        type: 'svg',
        margin: 1,
        width: 240,
        color: { dark: '#140f22', light: '#ffffff' },
      });
      res.writeHead(200, {
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(svg);
      return;
    }

    if (parts[1] === 'profiles') {
      if (req.method === 'GET' && parts[2] && parts[3] === 'export') {
        const slug = parts[2];
        if (!SLUG_RE.test(slug) || !fs.existsSync(getProfileFile(slug))) {
          return json(res, 404, { error: 'not_found' });
        }
        const zip = zipDirectory(path.join(profilesDir, slug));
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="perfil-${slug}.zip"`,
          'cache-control': 'no-store',
        });
        res.end(zip);
        return;
      }

      if (req.method === 'GET') return json(res, 200, { profiles: listProfiles() });

      if (req.method === 'POST' && parts[2] === 'import') {
        const raw = await readBody(req, 150 * 1024 * 1024);
        let entries;
        try {
          entries = readZip(raw);
        } catch {
          return json(res, 400, { error: 'invalid_zip' });
        }

        const configEntry =
          entries.find((entry) => entry.name === 'perfil.json') ??
          entries.find((entry) => /^[^/]+\/perfil\.json$/.test(entry.name));
        if (!configEntry) return json(res, 400, { error: 'missing_profile' });

        let config;
        try {
          config = JSON.parse(configEntry.data.toString('utf8'));
        } catch {
          return json(res, 400, { error: 'invalid_profile' });
        }
        if (!config?.meta || !config?.creator) return json(res, 400, { error: 'invalid_profile' });

        const prefix = configEntry.name.includes('/')
          ? configEntry.name.slice(0, configEntry.name.lastIndexOf('/') + 1)
          : '';
        const desired =
          slugify(config.creator.name?.es || config.creator.name?.en || '') || 'perfil-importado';
        const existing = new Set(listProfiles().map((item) => item.slug));
        let slug = desired;
        let counter = 2;
        while (existing.has(slug)) {
          slug = `${desired}-${counter}`;
          counter += 1;
        }

        const target = path.join(profilesDir, slug);
        const mediaDir = path.join(target, 'media');
        fs.mkdirSync(mediaDir, { recursive: true });

        config.meta = { ...config.meta, default: false };
        config.meta.languages = config.meta.languages?.length ? config.meta.languages : ['es'];
        fs.writeFileSync(path.join(target, 'perfil.json'), `${JSON.stringify(config, null, 2)}\n`);

        for (const entry of entries) {
          if (!entry.name.startsWith(`${prefix}media/`)) continue;
          const name = safeName(path.basename(entry.name));
          if (!name) continue;
          fs.writeFileSync(path.join(mediaDir, name), entry.data);
        }

        await runBuild();
        return json(res, 201, { slug });
      }

      if (req.method === 'POST') {
        const body = await readJson(req);
        const action = body.action === 'duplicate' ? 'duplicate' : 'create';
        const source = body.from;
        const name = String(body.name ?? '').trim();
        if (!name) return json(res, 400, { error: 'name_required' });

        let slug = slugify(name) || `perfil-${Date.now().toString(36)}`;
        const existing = new Set(listProfiles().map((item) => item.slug));
        if (existing.has(slug)) {
          let counter = 2;
          while (existing.has(`${slug}-${counter}`)) counter += 1;
          slug = `${slug}-${counter}`;
        }

        const targetDir = path.join(profilesDir, slug);

        let config;

        if (action === 'duplicate') {
          const from = String(source ?? '');
          if (!SLUG_RE.test(from) || !fs.existsSync(getProfileFile(from))) {
            return json(res, 400, { error: 'invalid_source' });
          }
          fs.cpSync(path.join(profilesDir, from), targetDir, { recursive: true });
          config = JSON.parse(fs.readFileSync(path.join(targetDir, 'perfil.json'), 'utf8'));
        } else {
          fs.mkdirSync(path.join(targetDir, 'media'), { recursive: true });
          createAvatarSvg(path.join(targetDir, 'media'));
          config = defaultConfig(slug);
        }

        const file = path.join(targetDir, 'perfil.json');
        config.meta = { ...config.meta, default: false };
        config.creator = config.creator ?? {};
        config.creator.name = { es: name, en: name };
        if (action === 'create') {
          config.creator.handle = `@${slug}`;
          config.seo = { ...config.seo, title: { es: name, en: name } };
        }
        fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
        await runBuild();

        return json(res, 201, { slug, profile: listProfiles().find((item) => item.slug === slug) });
      }

      if (req.method === 'DELETE') {
        const slug = parts[2];
        if (!SLUG_RE.test(slug ?? '')) return json(res, 400, { error: 'invalid_slug' });
        const profile = listProfiles().find((item) => item.slug === slug);
        if (!profile) return json(res, 404, { error: 'not_found' });
        if (profile.isDefault) return json(res, 400, { error: 'cannot_delete_default' });
        fs.rmSync(path.join(profilesDir, slug), { recursive: true, force: true });
        void runBuild();
        return json(res, 200, { ok: true });
      }

      return json(res, 405, { error: 'method_not_allowed' });
    }

    if (parts[1] === 'profile' && parts[2]) {
      const slug = parts[2];
      if (!SLUG_RE.test(slug)) return json(res, 400, { error: 'invalid_slug' });
      const file = getProfileFile(slug);

      if (req.method === 'GET') {
        if (!fs.existsSync(file)) return json(res, 404, { error: 'not_found' });
        return json(res, 200, JSON.parse(fs.readFileSync(file, 'utf8')));
      }

      if (req.method === 'PUT') {
        const body = await readJson(req);
        if (!body?.meta || !body?.creator) return json(res, 400, { error: 'invalid_profile' });
        if (!fs.existsSync(file)) return json(res, 404, { error: 'not_found' });
        const temp = `${file}.tmp`;
        await fsp.writeFile(temp, `${JSON.stringify(body, null, 2)}\n`);
        await fsp.rename(temp, file);
        return json(res, 200, { ok: true, savedAt: Date.now() });
      }

      return json(res, 405, { error: 'method_not_allowed' });
    }

    if (parts[1] === 'media' && parts[2] && req.method === 'POST') {
      const slug = parts[2];
      if (!SLUG_RE.test(slug)) return json(res, 400, { error: 'invalid_slug' });
      if (!fs.existsSync(getProfileFile(slug))) return json(res, 404, { error: 'not_found' });

      const name = safeName(url.searchParams.get('name'));
      if (!name) return json(res, 400, { error: 'invalid_name' });

      const dir = path.join(profilesDir, slug, 'media');
      fs.mkdirSync(dir, { recursive: true });
      const body = await readBody(req);
      if (!body.length) return json(res, 400, { error: 'empty_body' });
      await fsp.writeFile(path.join(dir, name), body);
      return json(res, 200, { ok: true, name, path: `/media/${name}` });
    }

    if (parts[1] === 'media' && parts[2] && req.method === 'DELETE') {
      const slug = parts[2];
      if (!SLUG_RE.test(slug)) return json(res, 400, { error: 'invalid_slug' });
      const name = safeName(url.searchParams.get('name'));
      if (!name) return json(res, 400, { error: 'invalid_name' });
      fs.rmSync(path.join(profilesDir, slug, 'media', name), { force: true });
      return json(res, 200, { ok: true });
    }

    if (parts[1] === 'build' && req.method === 'POST') {
      const result = await runBuild();
      return json(res, result.ok ? 200 : 500, result);
    }

    if (parts[1] === 'templates') {
      if (req.method === 'GET') {
        return json(res, 200, { templates: listTemplates(builtinTemplatesDir, templatesDir) });
      }

      if (req.method === 'POST') {
        const body = await readJson(req);
        const saved = saveTemplate(templatesDir, body);
        if (!saved) return json(res, 400, { error: 'invalid_template' });
        return json(res, 201, { template: saved });
      }

      if (req.method === 'DELETE' && parts[2]) {
        if (!removeTemplate(templatesDir, parts[2])) {
          return json(res, 404, { error: 'not_found' });
        }
        return json(res, 200, { ok: true });
      }

      return json(res, 405, { error: 'method_not_allowed' });
    }

    if (parts[1] === 'check' && parts[2] && req.method === 'GET') {
      const slug = parts[2];
      if (!SLUG_RE.test(slug) || !fs.existsSync(getProfileFile(slug))) {
        return json(res, 404, { error: 'not_found' });
      }
      return json(res, 200, checkProfile(profilesDir, slug));
    }

    if (parts[1] === 'export' && parts[2] === 'open' && req.method === 'POST') {
      if (!dialogs?.openPath) return json(res, 400, { error: 'native_required' });
      const body = await readJson(req);
      const target =
        body.target === 'page'
          ? (lastExport?.page ?? lastExport?.file)
          : (lastExport?.folder ?? (lastExport?.file ? path.dirname(lastExport.file) : null));
      if (!target || !fs.existsSync(target)) return json(res, 404, { error: 'nothing_exported' });
      await dialogs.openPath(target);
      return json(res, 200, { ok: true });
    }

    if (parts[1] === 'export' && req.method === 'POST') {
      const body = await readJson(req);
      const slug = SLUG_RE.test(body.slug ?? '') ? body.slug : defaultSlug();
      if (!slug || !fs.existsSync(getProfileFile(slug))) {
        return json(res, 404, { error: 'not_found' });
      }

      const profile = listProfiles().find((item) => item.slug === slug);
      const defaultLang = profile?.defaultLang ?? 'es';
      const format = ['html', 'zip', 'folder'].includes(body.format) ? body.format : 'zip';
      const singleLang = format === 'html' || body.singleLang === true;
      const languages = singleLang ? [defaultLang] : null;
      const filename = `mi-pagina-${slug}`;

      try {
        if (format === 'folder') {
          if (!dialogs?.chooseFolder) return json(res, 400, { error: 'native_required' });
          const result = await exportAsFolder(slug, languages);
          return json(res, 200, result);
        }

        if (format === 'html') {
          const html = await exportSingleHtml(slug);
          if (dialogs?.chooseSave) {
            const file = await dialogs.chooseSave({
              title: 'Guardar la página como un solo archivo',
              defaultPath: path.join(documentsDir, `${filename}.html`),
              filters: [{ name: 'Página HTML', extensions: ['html'] }],
            });
            if (!file) return json(res, 200, { canceled: true });
            fs.writeFileSync(file, html.html);
            lastExport = { ...(lastExport ?? {}), file, page: file };
            return json(res, 200, { ok: true, format: 'html', file, bytes: html.bytes });
          }

          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'content-disposition': `attachment; filename="${filename}.html"`,
            'cache-control': 'no-store',
          });
          res.end(html.html);
          return;
        }

        const zip = await exportZipBuffer(slug, languages);
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="${filename}.zip"`,
          'content-length': zip.length,
          'cache-control': 'no-store',
        });
        res.end(zip);
        return;
      } catch (error) {
        if (error?.code === 'native_required') return json(res, 400, { error: 'native_required' });
        if (error?.message === 'build_failed') {
          return json(res, 500, { error: 'build_failed', log: error.log });
        }
        return json(res, 500, { error: 'export_failed', log: String(error?.stack ?? error) });
      }
    }

    if (parts[1] === 'publish') {
      const saved = readPublishSettings();

      if (req.method === 'GET') {
        return json(res, 200, {
          configured: Boolean(saved.project && saved.accountId && saved.token),
          project: saved.project ?? '',
          accountId: saved.accountId ?? '',
        });
      }

      if (req.method === 'POST') {
        const body = await readJson(req);
        const settings = {
          project: String(body.project ?? saved.project ?? '').trim(),
          accountId: String(body.accountId ?? saved.accountId ?? '').trim(),
          token: String(body.token ?? saved.token ?? '').trim(),
        };

        if (!settings.project || !settings.accountId || !settings.token) {
          return json(res, 400, { error: 'missing_credentials' });
        }
        if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(settings.project)) {
          return json(res, 400, { error: 'invalid_project' });
        }
        if (!/^[a-f0-9]{32}$/i.test(settings.accountId)) {
          return json(res, 400, { error: 'invalid_account' });
        }

        fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });

        const build = await runBuild();
        if (!build.ok) {
          return json(res, 500, { ok: false, stage: 'build', log: build.log });
        }

        const published = publishFn
          ? await publishFn({ settings, distDir, root })
          : await runWrangler(settings);

        const match = String(published.log ?? '').match(/https:\/\/[a-z0-9.-]+\.pages\.dev[^\s]*/i);
        return json(res, published.ok ? 200 : 502, {
          ok: published.ok,
          stage: 'publish',
          log: published.log,
          url: match?.[0] ?? '',
        });
      }

      return json(res, 405, { error: 'method_not_allowed' });
    }

    return json(res, 404, { error: 'not_found' });
  }

  /* ---------- Servidor ---------- */

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        return json(res, 400, { error: 'bad_path' });
      }

      const port = server.address()?.port;
      if (!isLocalRequest(req, port)) {
        return json(res, 403, { error: 'forbidden_origin' });
      }

      if (pathname.startsWith('/api/')) return await handleApi(req, res, url);

      // Editor: solo existe en modo edición.
      if (mode === 'edit') {
        if (pathname === '/' || pathname === '/editar') {
          res.writeHead(302, { location: '/editar/' });
          return res.end();
        }
        if (pathname === '/editar/') {
          if (!sendFile(res, path.join(editorDir, 'index.html'))) return json(res, 404, { error: 'editor_missing' });
          return;
        }
        if (pathname.startsWith('/__editor/')) {
          const relative = pathname.slice('/__editor/'.length);
          const file = path.resolve(editorDir, relative);
          if (isWithin(editorDir, file) && sendFile(res, file)) return;
          return json(res, 404, { error: 'not_found' });
        }
      }

      if (mode === 'view' && (pathname === '/' || pathname === '/editar' || pathname === '/editar/')) {
        if (pathname !== '/') {
          res.writeHead(302, { location: '/' });
          return res.end();
        }
        const slug = SLUG_RE.test(initialProfile ?? '') ? initialProfile : defaultSlug();
        if (!slug) return json(res, 404, { error: 'no_profiles' });
        res.writeHead(302, { location: profileUrl(slug) });
        return res.end();
      }

      // Medios del perfil (prioriza la carpeta editable sobre el último build).
      const mediaMatch =
        pathname.match(/^\/p\/([\w.-]+)\/media\/(.+)$/) ?? pathname.match(/^\/media\/(.+)$/);
      if (mediaMatch) {
        const explicitSlug = mediaMatch.length === 3 ? mediaMatch[1] : null;
        const relative = mediaMatch.length === 3 ? mediaMatch[2] : mediaMatch[1];
        const slug = explicitSlug ?? defaultSlug();
        if (slug && SLUG_RE.test(slug)) {
          const mediaRoot = path.join(profilesDir, slug, 'media');
          const file = path.resolve(mediaRoot, relative);
          if (isWithin(mediaRoot, file) && sendFile(res, file)) return;
        }
        // Si no está en el perfil, cae al archivo ya compilado.
      }

      // Sitio compilado.
      const relative = pathname.replace(/^\/+/, '');
      let file = path.resolve(distDir, relative);
      if (!isWithin(distDir, file)) return json(res, 404, { error: 'not_found' });
      if (pathname.endsWith('/')) file = path.join(file, 'index.html');
      if (sendFile(res, file, pathname.startsWith('/_astro/') ? 'public, max-age=31536000, immutable' : 'no-store')) return;

      // Rutas limpias sin barra final.
      if (!path.extname(file) && sendFile(res, path.join(file, 'index.html'))) return;

      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('No encontrado');
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`Error del servidor: ${error?.message ?? error}`);
    }
  });

  const requestedPort = Number(options.port ?? 4310);
  const port = await new Promise((resolve, reject) => {
    let attempt = 0;
    const tryPort = (candidate) => {
      server.once('error', (error) => {
        if (error.code === 'EADDRINUSE' && attempt < 20) {
          attempt += 1;
          tryPort(candidate + 1);
        } else {
          reject(error);
        }
      });
      server.listen(candidate, '127.0.0.1', () => resolve(server.address().port));
    };
    tryPort(requestedPort);
  });

  const url = `http://127.0.0.1:${port}`;

  if (options.open) {
    const target = mode === 'edit' ? `${url}/editar/` : `${url}/`;
    const command =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', target]]
        : process.platform === 'darwin'
          ? ['open', [target]]
          : ['xdg-open', [target]];
    spawn(command[0], command[1], { detached: true, stdio: 'ignore' }).unref();
  }

  return {
    server,
    port,
    url,
    mode,
    lastBuild: () => lastBuild,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

/* ---------- CLI ---------- */

function parseArgs(argv) {
  const args = {};
  for (const arg of argv) {
    const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
    if (!match) continue;
    args[match[1]] = match[2] ?? 'true';
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const studio = await startStudio({
    mode: args.mode === 'view' ? 'view' : 'edit',
    profile: typeof args.profile === 'string' ? args.profile : null,
    port: Number(args.port ?? 4310),
    open: args.open !== 'false',
  });
  console.log(`Perfil Studio (${studio.mode}) en ${studio.url}`);
  if (studio.mode === 'view') console.log(`Perfil: ${args.profile ?? 'por defecto'}`);
  console.log('Cierra esta ventana para detener el servidor.');
}
