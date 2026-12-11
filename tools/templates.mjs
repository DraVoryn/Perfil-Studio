/**
 * Plantillas de estilo: JSON portables con tema y ajustes de fondo.
 * Las integradas viven en tools/templates; las importadas, junto a los perfiles.
 */
import fs from 'node:fs';
import path from 'node:path';

const COLOR_RE = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|rgba?\([^)]+\))$/i;
const MAX_NAME = 60;

const COLOR_KEYS = [
  'accent',
  'accentText',
  'background',
  'cardColor',
  'textColor',
  'mutedColor',
  'borderColor',
];

function isColor(value) {
  return typeof value === 'string' && COLOR_RE.test(value.trim());
}

function numberIn(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function stringOr(value, fallback, max = 200) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Valida y normaliza una plantilla. Devuelve null si no es utilizable. */
export function sanitizeTemplate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = stringOr(raw.name, '', MAX_NAME);
  if (!name) return null;

  const theme = raw.theme;
  if (!theme || typeof theme !== 'object') return null;

  const colors = {};
  for (const key of COLOR_KEYS) {
    if (!isColor(theme[key])) return null;
    colors[key] = theme[key].trim();
  }

  const template = {
    version: 1,
    name,
    theme: {
      ...colors,
      cardOpacity: numberIn(theme.cardOpacity, 0, 1, 0.6),
      cardBlur: numberIn(theme.cardBlur, 0, 40, 16),
      borderOpacity: numberIn(theme.borderOpacity, 0, 1, 0.12),
      radius: numberIn(theme.radius, 0, 48, 24),
      fontFamily: stringOr(
        theme.fontFamily,
        "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        160
      ),
    },
  };

  const background = raw.background;
  if (background && typeof background === 'object') {
    template.background = {
      overlayColor: isColor(background.overlayColor) ? background.overlayColor.trim() : '#000000',
      overlayOpacity: numberIn(background.overlayOpacity, 0, 1, 0.35),
      vignette: background.vignette === true,
      grain: background.grain === true,
    };
  }

  return template;
}

function readTemplateFile(file) {
  try {
    return sanitizeTemplate(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

/** Lista integradas primero y luego las importadas por el usuario. */
export function listTemplates(builtinDir, customDir) {
  const templates = [];

  if (fs.existsSync(builtinDir)) {
    for (const entry of fs.readdirSync(builtinDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const template = readTemplateFile(path.join(builtinDir, entry.name));
      if (!template) continue;
      templates.push({
        id: entry.name.replace(/\.json$/i, ''),
        source: 'builtin',
        ...template,
      });
    }
  }

  if (fs.existsSync(customDir)) {
    for (const entry of fs.readdirSync(customDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const template = readTemplateFile(path.join(customDir, entry.name));
      if (!template) continue;
      templates.push({
        id: entry.name.replace(/\.json$/i, ''),
        source: 'custom',
        ...template,
      });
    }
  }

  return templates;
}

/** Guarda una plantilla importada/creada; nunca pisa una existente. */
export function saveTemplate(customDir, raw) {
  const template = sanitizeTemplate(raw);
  if (!template) return null;

  fs.mkdirSync(customDir, { recursive: true });
  const base = slugify(template.name) || `plantilla-${Date.now().toString(36)}`;
  let id = base;
  let counter = 2;
  while (fs.existsSync(path.join(customDir, `${id}.json`))) {
    id = `${base}-${counter}`;
    counter += 1;
    if (counter > 999) return null;
  }

  fs.writeFileSync(
    path.join(customDir, `${id}.json`),
    `${JSON.stringify(template, null, 2)}\n`
  );
  return { id, source: 'custom', ...template };
}

export function removeTemplate(customDir, id) {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(id)) return false;
  const file = path.join(customDir, `${id}.json`);
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file, { force: true });
  return true;
}

export { slugify };
