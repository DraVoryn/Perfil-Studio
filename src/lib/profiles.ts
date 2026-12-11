import fs from 'node:fs';
import path from 'node:path';
import type { SiteConfig } from './config';

/**
 * Los perfiles viven fuera del código, en `perfiles/<slug>/perfil.json` con su
 * propia carpeta `media/`. Este módulo solo se ejecuta en el build (Node).
 */
export const profilesRoot =
  process.env.PERFILES_DIR || path.join(process.cwd(), 'perfiles');

/** En una exportación, el perfil elegido pasa a ocupar la raíz del sitio. */
export const exportProfileSlug = process.env.EXPORT_PROFILE || '';

/** `EXPORT_LANGS=es` limita el sitio exportado a esos idiomas. */
export function effectiveLanguages(config: SiteConfig): string[] {
  const languages = config.meta?.languages?.length ? config.meta.languages : ['es'];
  const filter = process.env.EXPORT_LANGS;
  if (!filter) return languages;
  const allowed = filter.split(',').map((code) => code.trim()).filter(Boolean);
  const filtered = languages.filter((code) => allowed.includes(code));
  return filtered.length ? filtered : languages;
}

export interface ProfileEntry {
  slug: string;
  dir: string;
  config: SiteConfig;
  isDefault: boolean;
}

function readJson(file: string): SiteConfig {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as SiteConfig;
}

/** Lista todos los perfiles válidos, con el perfil por defecto primero. */
export function readProfiles(): ProfileEntry[] {
  if (!fs.existsSync(profilesRoot)) return [];

  const entries = fs
    .readdirSync(profilesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = path.join(profilesRoot, entry.name);
      const file = path.join(dir, 'perfil.json');
      if (!fs.existsSync(file)) return null;
      try {
        return { slug: entry.name, dir, config: readJson(file), isDefault: false };
      } catch {
        return null;
      }
    })
    .filter((entry): entry is ProfileEntry => entry !== null);

  if (!entries.length) return [];

  const preferred =
    entries.find((entry) => entry.slug === exportProfileSlug) ??
    entries.find((entry) => entry.config.meta?.default === true) ??
    entries.find((entry) => entry.slug === 'demo') ??
    [...entries].sort((a, b) => a.slug.localeCompare(b.slug))[0];

  entries.forEach((entry) => {
    entry.isDefault = entry.slug === preferred.slug;
  });

  return entries.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.slug.localeCompare(b.slug);
  });
}

export function findProfile(slug: string): ProfileEntry | null {
  return readProfiles().find((entry) => entry.slug === slug) ?? null;
}

export function defaultProfile(): ProfileEntry | null {
  return readProfiles()[0] ?? null;
}

/** Ruta pública del perfil: el principal vive en la raíz, el resto en /p/<slug>. */
export function profileBasePath(profile: Pick<ProfileEntry, 'slug' | 'isDefault'>): string {
  return profile.isDefault ? '' : `/p/${profile.slug}`;
}

/**
 * Reescribe las rutas `/media/...` del perfil a una ruta relativa a la página.
 * Todas las páginas viven un nivel bajo la raíz de su perfil (…/<idioma>/), así
 * que `../media/` funciona igual en la app, en un subdirectorio de GitHub Pages
 * o en cualquier hosting. El JSON sigue guardando `/media/...`.
 */
export function withMediaBase(config: SiteConfig, mediaPrefix = '../media/'): SiteConfig {
  const prefix = mediaPrefix;

  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return value.startsWith('/media/') ? `${prefix}${value.slice('/media/'.length)}` : value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, walk(item)])
      );
    }
    return value;
  };

  return walk(config) as SiteConfig;
}
