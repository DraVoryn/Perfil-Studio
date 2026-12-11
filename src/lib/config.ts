export type Lang = 'es' | 'en' | string;

/** Un texto que puede estar en varios idiomas o ser plano (igual en todos). */
export type Localized = string | Record<string, Lang>;

export interface ScheduleEntry {
  /** 0 = domingo … 6 = sábado */
  day: number;
  /** "HH:MM" en la zona horaria indicada. */
  start: string;
  end?: string;
  title?: Localized;
  platform?: 'twitch' | 'tiktok' | 'both';
}

export interface MediaFit {
  fit: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
  position: string;
  opacity: number;
  blur: number;
  scale: number;
}

export interface LinkBackground {
  src: string;
  opacity?: number;
  blur?: number;
  fit?: string;
  position?: string;
}

export interface SiteConfig {
  meta: {
    siteUrl: string;
    defaultLang: Lang;
    languages: Lang[];
    default?: boolean;
  };
  theme: Record<string, string | number>;
  background: {
    type: 'video' | 'image' | 'css';
    video: MediaFit & { src: string; poster: string };
    image: MediaFit & { src: string };
    overlay: { color: string; opacity: number };
    vignette: boolean;
    grain: boolean;
    parallax: boolean;
  };
  creator: {
    name: Localized;
    handle: string;
    tagline: Localized;
    avatar: { src: string; alt: Localized };
  };
  status: {
    mode: 'auto' | 'manual';
    manual: 'live' | 'offline';
    pollSeconds: number;
    platforms: { id: 'twitch' | 'tiktok'; channel: string; enabled: boolean }[];
  };
  schedule: {
    enabled: boolean;
    title: Localized;
    timezone: string;
    note?: Localized;
    entries: ScheduleEntry[];
  };
  links: {
    id: string;
    icon: string;
    label: Localized;
    description?: Localized;
    url: string;
    primary?: boolean;
    background?: LinkBackground;
  }[];
  music: {
    enabled: boolean;
    src: string;
    title: Localized;
    artist: Localized;
    cover: string;
    volume: number;
    autoplay: boolean;
  };
  seo: {
    title: Localized;
    description: Localized;
    ogImage: string;
    themeColor: string;
  };
  ui: Record<Lang, Record<string, string>>;
}

/** Resuelve un texto bilingüe para el idioma activo, con fallback al primero disponible. */
export function t(
  config: SiteConfig,
  value: Localized | undefined,
  lang: Lang
): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value[config.meta.defaultLang] ?? Object.values(value)[0] ?? '';
}

/** Texto de interfaz con interpolación de variables `{clave}`. */
export function ui(
  config: SiteConfig,
  lang: Lang,
  key: string,
  vars: Record<string, string> = {}
): string {
  const table = config.ui[lang] ?? config.ui[config.meta.defaultLang] ?? {};
  const template = table[key] ?? key;
  return Object.entries(vars).reduce(
    (acc, [name, replacement]) => acc.replaceAll(`{${name}}`, replacement),
    template
  );
}

export function langLabel(lang: Lang): string {
  return lang.toUpperCase();
}

/** URL del canal principal (primera plataforma de stream habilitada). */
export function channelUrl(config: SiteConfig): string {
  const platform = config.status.platforms.find((p) => p.enabled);
  if (!platform) return config.links[0]?.url ?? '#';
  return platform.id === 'twitch'
    ? `https://twitch.tv/${platform.channel}`
    : `https://tiktok.com/@${platform.channel}`;
}

export const PLATFORM_NAMES: Record<string, string> = {
  twitch: 'Twitch',
  tiktok: 'TikTok',
};

/** Hay horario visible solo si está activado y tiene al menos una entrada válida. */
export function hasSchedule(schedule: SiteConfig['schedule']): boolean {
  return Boolean(
    schedule?.enabled &&
      schedule.entries?.some((entry) => entry.start && /^\d{1,2}:\d{2}$/.test(entry.start))
  );
}

/** Entradas ordenadas de lunes a domingo y por hora de inicio. */
export function sortedSchedule(schedule: SiteConfig['schedule']): ScheduleEntry[] {
  const order = (day: number) => (Number(day) + 6) % 7; // lunes primero
  return [...(schedule.entries ?? [])]
    .filter((entry) => entry.start && /^\d{1,2}:\d{2}$/.test(entry.start))
    .sort((a, b) => order(a.day) - order(b.day) || a.start.localeCompare(b.start));
}
