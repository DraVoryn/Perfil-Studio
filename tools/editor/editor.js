/* Perfil Studio — editor local. Sin frameworks: estado = perfil.json. */

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const ICONS = [
  'twitch', 'tiktok', 'youtube', 'instagram', 'x', 'discord', 'kick', 'spotify',
  'facebook', 'threads', 'telegram', 'whatsapp', 'patreon', 'kofi', 'buymeacoffee',
  'github', 'website', 'mail', 'link',
];

const DAYS = [
  { value: 1, label: 'Lunes' },
  { value: 2, label: 'Martes' },
  { value: 3, label: 'Miércoles' },
  { value: 4, label: 'Jueves' },
  { value: 5, label: 'Viernes' },
  { value: 6, label: 'Sábado' },
  { value: 0, label: 'Domingo' },
];

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ENTITIES[char]);

const getPath = (object, path) =>
  path.split('.').reduce((cursor, key) => cursor?.[key], object);

function setPath(object, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  let cursor = object;
  for (const key of keys) {
    if (cursor[key] == null || typeof cursor[key] !== 'object') cursor[key] = {};
    cursor = cursor[key];
  }
  cursor[last] = value;
}

const state = {
  profiles: [],
  templates: [],
  slug: null,
  config: null,
  previewLang: 'es',
  dirty: false,
  busy: false,
  pendingUpload: null,
  pendingSave: false,
  saveTimer: null,
  statusTimer: null,
  desktop: false,
  canChooseFolder: false,
  canSaveFile: false,
};

const AUTOSAVE_DELAY = 600;

const toast = $('#toast');
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

function setStatus(text, kind = 'pending') {
  const status = $('#status');
  clearTimeout(state.statusTimer);
  if (!text) {
    status.hidden = true;
    return;
  }
  status.textContent = text;
  status.dataset.kind = kind;
  status.hidden = false;

  if (kind === 'saved') {
    state.statusTimer = setTimeout(() => {
      setStatus('');
    }, 2200);
  }
}

/** Cada cambio se guarda solo: el editor escribe el perfil y refresca la vista. */
function markDirty() {
  state.dirty = true;
  setStatus('Guardando…');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    void save();
  }, AUTOSAVE_DELAY);
}

function clearDirty() {
  state.dirty = false;
  setStatus('Guardado', 'saved');
}

async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `http_${response.status}`);
    error.data = data;
    throw error;
  }
  return data;
}

/* ---------- Perfil actual ---------- */

function currentProfile() {
  return state.profiles.find((profile) => profile.slug === state.slug) ?? state.profiles[0];
}

function mediaUrl(src) {
  if (!src || !src.startsWith('/media/')) return src || '';
  const profile = currentProfile();
  return profile?.isDefault ? src : `/p/${state.slug}/media/${src.slice('/media/'.length)}`;
}

function pageUrl(withCache = false) {
  const profile = currentProfile();
  if (!profile) return '/';
  const base = profile.isDefault
    ? `/${state.previewLang}/`
    : `/p/${state.slug}/${state.previewLang}/`;
  return withCache ? `${base}?v=${Date.now()}` : base;
}

/* ---------- Formularios estáticos ---------- */

function syncFields() {
  $$('[data-path]').forEach((input) => {
    const value = getPath(state.config, input.dataset.path);
    if (input.type === 'checkbox') {
      input.checked = Boolean(value);
    } else if (value !== undefined && value !== null) {
      input.value = String(value);
    }

    if (input.type === 'range' && input.dataset.out) {
      const output = $(`[data-out="${input.dataset.out}"]`);
      if (output) output.textContent = input.value;
    }
  });

  $('#avatar-preview').src = mediaUrl(state.config.creator?.avatar?.src);
  const wallpaper = state.config.background?.image?.src;
  $('#wallpaper-preview').src = mediaUrl(wallpaper);
  $('#wallpaper-preview').style.visibility = wallpaper ? 'visible' : 'hidden';
}

function bindFields() {
  $('#editor').addEventListener('input', (event) => {
    const input = event.target.closest('[data-path]');
    if (!input) return;
    const path = input.dataset.path;
    let value = input.type === 'checkbox' ? input.checked : input.value;
    if (input.dataset.number !== undefined && input.type !== 'checkbox') value = Number(value);

    setPath(state.config, path, value);

    if (input.type === 'range' && input.dataset.out) {
      const output = $(`[data-out="${input.dataset.out}"]`);
      if (output) output.textContent = input.value;
    }

    if (path === 'creator.avatar.src') {
      $('#avatar-preview').src = mediaUrl(value);
    }

    markDirty();
  });
}

/* ---------- Tarjetas ---------- */

function renderLinks() {
  const links = state.config.links ?? [];
  const list = $('#links-list');

  if (!links.length) {
    list.innerHTML = '<p class="hint">No hay tarjetas todavía. Pulsa “Añadir tarjeta”.</p>';
    return;
  }

  list.innerHTML = links
    .map((link, index) => {
      const label = link.label?.es || link.label?.en || 'Tarjeta sin título';
      const bg = link.background?.src;
      return `
        <details class="card-item" data-index="${index}">
          <summary class="card-summary">
            <span class="card-num">${index + 1}</span>
            ${bg ? `<img class="card-bg-thumb" src="${esc(mediaUrl(bg))}" alt="" />` : ''}
            <span class="card-name">${esc(label)}</span>
            <span class="row-actions">
              <button type="button" class="mini" data-act="up" title="Subir">↑</button>
              <button type="button" class="mini" data-act="down" title="Bajar">↓</button>
              <button type="button" class="mini danger" data-act="remove" title="Eliminar">✕</button>
            </span>
          </summary>

          <div class="card-body">
            <div class="grid-2">
              <label class="field">
                <span>Icono</span>
                <select data-key="icon">
                  ${ICONS.map((icon) => `<option value="${icon}" ${link.icon === icon ? 'selected' : ''}>${icon}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>URL</span>
                <input data-key="url" value="${esc(link.url)}" placeholder="https://..." />
              </label>
              <label class="field">
                <span>Título (ES)</span>
                <input data-key="label.es" value="${esc(link.label?.es)}" />
              </label>
              <label class="field">
                <span>Título (EN)</span>
                <input data-key="label.en" value="${esc(link.label?.en)}" />
              </label>
              <label class="field">
                <span>Descripción (ES)</span>
                <input data-key="description.es" value="${esc(link.description?.es)}" />
              </label>
              <label class="field">
                <span>Descripción (EN)</span>
                <input data-key="description.en" value="${esc(link.description?.en)}" />
              </label>
            </div>

            <label class="check">
              <input type="checkbox" data-key="primary" ${link.primary ? 'checked' : ''} />
              Tarjeta destacada
            </label>

            <div class="inline-btns">
              <button type="button" class="btn ghost" data-act="pick-bg">${bg ? 'Cambiar fondo de la tarjeta' : 'Añadir fondo a la tarjeta'}</button>
              ${bg ? '<button type="button" class="btn ghost danger" data-act="clear-bg">Quitar fondo</button>' : ''}
            </div>

            ${bg ? `
              <div class="bg-controls">
                <label class="field">
                  <span>Opacidad del fondo</span>
                  <input type="range" min="0" max="1" step="0.01" data-key="background.opacity" data-number value="${link.background?.opacity ?? 0.5}" />
                </label>
                <label class="field">
                  <span>Desenfoque</span>
                  <input type="range" min="0" max="16" step="1" data-key="background.blur" data-number value="${link.background?.blur ?? 0}" />
                </label>
              </div>
            ` : ''}
          </div>
        </details>
      `;
    })
    .join('');
}

function bindLinks() {
  const list = $('#links-list');

  list.addEventListener('input', (event) => {
    const input = event.target.closest('[data-key]');
    const item = event.target.closest('[data-index]');
    if (!input || !item) return;

    const link = state.config.links[Number(item.dataset.index)];
    if (!link) return;

    const value =
      input.type === 'checkbox'
        ? input.checked
        : input.dataset.number !== undefined
          ? Number(input.value)
          : input.value;

    setPath(link, input.dataset.key, value);
    markDirty();

    if (input.dataset.key === 'label.es' || input.dataset.key === 'label.en') {
      const name = item.querySelector('.card-name');
      if (name) name.textContent = link.label?.es || link.label?.en || 'Tarjeta sin título';
    }
  });

  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();

    const item = button.closest('[data-index]');
    const index = Number(item?.dataset.index);
    const links = state.config.links ?? [];
    const action = button.dataset.act;

    if (!Number.isInteger(index) || !links[index]) return;

    if (action === 'up' && index > 0) {
      [links[index - 1], links[index]] = [links[index], links[index - 1]];
      renderLinks();
      markDirty();
    } else if (action === 'down' && index < links.length - 1) {
      [links[index + 1], links[index]] = [links[index], links[index + 1]];
      renderLinks();
      markDirty();
    } else if (action === 'remove') {
      links.splice(index, 1);
      renderLinks();
      markDirty();
    } else if (action === 'pick-bg') {
      state.pendingUpload = { kind: 'card-bg', index };
      $('#file-input').accept = 'image/*';
      $('#file-input').click();
    } else if (action === 'clear-bg') {
      delete links[index].background;
      renderLinks();
      markDirty();
    }
  });

  $('#add-link').addEventListener('click', () => {
    state.config.links ??= [];
    state.config.links.push({
      id: `card-${Date.now()}`,
      icon: 'link',
      label: { es: 'Nueva tarjeta', en: 'New card' },
      description: { es: '', en: '' },
      url: 'https://',
    });
    renderLinks();
    markDirty();
    const last = $('#links-list').lastElementChild;
    if (last) last.open = true;
  });
}

/* ---------- Directos ---------- */

function platformState(id) {
  state.config.status ??= { platforms: [] };
  state.config.status.platforms ??= [];
  let platform = state.config.status.platforms.find((item) => item.id === id);
  if (!platform) {
    platform = { id, channel: '', enabled: false };
    state.config.status.platforms.push(platform);
  }
  return platform;
}

function renderPlatforms() {
  $('#platforms-list').innerHTML = [
    { id: 'twitch', label: 'Twitch' },
    { id: 'tiktok', label: 'TikTok' },
  ]
    .map(({ id, label }) => {
      const platform = platformState(id);
      return `
        <div class="grid-2" data-platform="${id}">
          <label class="check">
            <input type="checkbox" data-key="enabled" ${platform.enabled ? 'checked' : ''} />
            ${label}
          </label>
          <label class="field">
            <span>Usuario o canal de ${label}</span>
            <input data-key="channel" value="${esc(platform.channel)}" placeholder="usuario" />
          </label>
        </div>
      `;
    })
    .join('');
}

function bindPlatforms() {
  $('#platforms-list').addEventListener('input', (event) => {
    const input = event.target.closest('[data-key]');
    const row = event.target.closest('[data-platform]');
    if (!input || !row) return;
    const platform = platformState(row.dataset.platform);
    platform[input.dataset.key] = input.type === 'checkbox' ? input.checked : input.value;
    markDirty();
  });
}

/* ---------- Horario ---------- */

function renderSchedule() {
  const entries = state.config.schedule?.entries ?? [];
  const list = $('#schedule-list');

  if (!entries.length) {
    list.innerHTML = '<p class="hint">Sin franjas. Si el horario está desactivado, no aparece en la página.</p>';
    return;
  }

  list.innerHTML = entries
    .map(
      (entry, index) => `
        <div class="schedule-item" data-index="${index}">
          <label class="field">
            <span>Día</span>
            <select data-key="day">
              ${DAYS.map((day) => `<option value="${day.value}" ${Number(entry.day) === day.value ? 'selected' : ''}>${day.label}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Inicio</span>
            <input type="time" data-key="start" value="${esc(entry.start)}" />
          </label>
          <label class="field">
            <span>Fin</span>
            <input type="time" data-key="end" value="${esc(entry.end)}" />
          </label>
          <button type="button" class="mini danger" data-act="remove" title="Eliminar">✕</button>
        </div>
      `
    )
    .join('');
}

function bindSchedule() {
  const list = $('#schedule-list');

  list.addEventListener('input', (event) => {
    const input = event.target.closest('[data-key]');
    const item = event.target.closest('[data-index]');
    if (!input || !item) return;
    const entry = state.config.schedule.entries[Number(item.dataset.index)];
    if (!entry) return;
    entry[input.dataset.key] = input.dataset.key === 'day' ? Number(input.value) : input.value;
    markDirty();
  });

  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-act="remove"]');
    if (!button) return;
    const item = button.closest('[data-index]');
    state.config.schedule.entries.splice(Number(item.dataset.index), 1);
    renderSchedule();
    markDirty();
  });

  $('#add-schedule').addEventListener('click', () => {
    state.config.schedule ??= { enabled: true, title: {}, timezone: 'America/Argentina/Buenos_Aires', entries: [] };
    state.config.schedule.entries ??= [];
    state.config.schedule.entries.push({
      day: 1,
      start: '20:00',
      end: '22:00',
      platform: 'twitch',
    });
    state.config.schedule.enabled = true;
    syncFields();
    renderSchedule();
    markDirty();
  });
}

/* ---------- Idiomas de la vista previa ---------- */

function renderLanguages() {
  const languages = state.config.meta?.languages ?? ['es'];
  if (!languages.includes(state.previewLang)) state.previewLang = state.config.meta?.defaultLang ?? languages[0];

  $('#preview-lang').innerHTML = languages
    .map(
      (code) =>
        `<button type="button" class="seg" data-lang="${code}" aria-pressed="${code === state.previewLang}">${code.toUpperCase()}</button>`
    )
    .join('');
}

/* ---------- Vista previa ---------- */

function refreshPreview() {
  const frame = $('#preview');
  frame.src = pageUrl(true);
  $('#view-page').href = pageUrl(false);
}

function bindPreviewControls() {
  $('#preview-lang').addEventListener('click', (event) => {
    const button = event.target.closest('[data-lang]');
    if (!button) return;
    state.previewLang = button.dataset.lang;
    renderLanguages();
    refreshPreview();
  });

  $$('[data-device]').forEach((button) => {
    button.addEventListener('click', () => {
      const phone = button.dataset.device === 'phone';
      $('#frame-wrap').classList.toggle('phone', phone);
      $$('[data-device]').forEach((item) => {
        item.setAttribute('aria-pressed', String(item === button));
      });
    });
  });
}

/* ---------- Subidas ---------- */

const UPLOAD_BASE = {
  avatar: 'avatar',
  wallpaper: 'wallpaper',
  track: 'track',
  'track-cover': 'track-cover',
};

async function uploadFile(file, base) {
  const extension = (file.name.split('.').pop() || 'bin').toLowerCase();
  const name = `${base}.${extension}`;
  const response = await fetch(
    `/api/media/${state.slug}?name=${encodeURIComponent(name)}`,
    { method: 'POST', body: file }
  );
  if (!response.ok) throw new Error('upload_failed');
  return `/media/${name}`;
}

function applyUpload(kind, path, index) {
  if (kind === 'avatar') {
    state.config.creator.avatar.src = path;
    $('#avatar-preview').src = mediaUrl(path);
  } else if (kind === 'wallpaper') {
    state.config.background.image.src = path;
    state.config.background.type = 'image';
    $('#wallpaper-preview').src = mediaUrl(path);
    $('#wallpaper-preview').style.visibility = 'visible';
  } else if (kind === 'track') {
    state.config.music.src = path;
  } else if (kind === 'track-cover') {
    state.config.music.cover = path;
  } else if (kind === 'card-bg') {
    const link = state.config.links[index];
    if (link) {
      link.background = {
        src: path,
        opacity: 0.5,
        blur: 0,
        fit: 'cover',
        position: 'center center',
      };
    }
  }
}

function bindUploads() {
  $$('[data-pick]').forEach((button) => {
    button.addEventListener('click', () => {
      const kind = button.dataset.pick;
      state.pendingUpload = { kind };
      $('#file-input').accept = kind === 'track' ? 'audio/*' : 'image/*';
      $('#file-input').click();
    });
  });

  $('#file-input').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    const pending = state.pendingUpload;
    event.target.value = '';
    if (!file || !pending) return;

    try {
      const base =
        pending.kind === 'card-bg'
          ? `card-${state.config.links[pending.index]?.id || pending.index}`
          : UPLOAD_BASE[pending.kind];

      const path = await uploadFile(file, base);
      applyUpload(pending.kind, path, pending.index);
      renderLinks();
      syncFields();
      markDirty();
      await save();
    } catch {
      showToast('No se pudo subir el archivo.');
    } finally {
      state.pendingUpload = null;
    }
  });
}

/* ---------- Guardar ---------- */

async function save() {
  clearTimeout(state.saveTimer);

  if (state.busy) {
    state.pendingSave = true;
    return;
  }
  if (!state.dirty) {
    setStatus('Guardado', 'saved');
    return;
  }

  state.busy = true;
  state.pendingSave = false;
  const snapshot = JSON.stringify(state.config);

  try {
    await api(`/api/profile/${state.slug}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: snapshot,
    });

    // Si el usuario siguió escribiendo mientras se guardaba, queda pendiente.
    if (JSON.stringify(state.config) === snapshot) clearDirty();

    setStatus('Actualizando la vista…');

    const build = await api('/api/build', { method: 'POST' }).catch((error) => ({
      ok: false,
      log: error?.data?.log ?? String(error),
    }));

    const log = $('#build-log');
    if (!build.ok) {
      log.hidden = false;
      log.textContent = build.log || 'La página no pudo compilar.';
      setStatus('Error al compilar', 'error');
    } else {
      log.hidden = true;
      refreshPreview();
      if (!state.dirty) setStatus('Guardado', 'saved');
    }
  } catch {
    setStatus('No se pudo guardar', 'error');
    showToast('No se pudo guardar el perfil.');
  } finally {
    state.busy = false;
    if (state.pendingSave) {
      state.pendingSave = false;
      state.saveTimer = setTimeout(() => {
        void save();
      }, 60);
    }
  }
}

/* ---------- Perfiles ---------- */

function renderProfileSelect() {
  $('#profile-select').innerHTML = state.profiles
    .map(
      (profile) =>
        `<option value="${profile.slug}" ${profile.slug === state.slug ? 'selected' : ''}>${esc(profile.name)}${profile.isDefault ? ' · principal' : ''}</option>`
    )
    .join('');
}

async function createProfile(action) {
  const verb = action === 'duplicate' ? 'duplicar' : 'crear';
  const name = prompt(`Nombre del perfil a ${verb}:`, action === 'duplicate' ? `${currentProfile().name} (copia)` : '');
  if (!name) return;

  try {
    const data = await api('/api/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, name, from: state.slug }),
    });
    location.href = `/editar/?perfil=${encodeURIComponent(data.slug)}`;
  } catch {
    showToast('No se pudo crear el perfil.');
  }
}

function bindProfiles() {
  $('#profile-select').addEventListener('change', (event) => {
    if (state.dirty && !confirm('Hay cambios sin guardar. ¿Cambiar de perfil igualmente?')) {
      event.target.value = state.slug;
      return;
    }
    location.href = `/editar/?perfil=${encodeURIComponent(event.target.value)}`;
  });

  $('#new-profile').addEventListener('click', () => createProfile('create'));
  $('#duplicate-profile').addEventListener('click', () => createProfile('duplicate'));

  $('#delete-profile').addEventListener('click', async () => {
    const profile = currentProfile();
    if (profile.isDefault) {
      showToast('El perfil principal no se puede eliminar.');
      return;
    }
    if (!confirm(`¿Eliminar el perfil “${profile.name}” y todas sus imágenes?`)) return;

    try {
      await api(`/api/profiles/${state.slug}`, { method: 'DELETE' });
      location.href = '/editar/';
    } catch {
      showToast('No se pudo eliminar el perfil.');
    }
  });
}

/* ---------- Publicar ---------- */

function bindPublish() {
  const dialog = $('#publish-dialog');

  $('#publish').addEventListener('click', async () => {
    try {
      const settings = await api('/api/publish');
      $('#publish-project').value = settings.project || '';
      $('#publish-account').value = settings.accountId || '';
      $('#publish-token').value = '';
      $('#publish-token').placeholder = settings.configured
        ? 'Ya guardado — dejar vacío para conservarlo'
        : 'Pega el token de Cloudflare';
      dialog.showModal();
    } catch {
      showToast('No se pudo abrir la conexión con Cloudflare.');
    }
  });

  $('#publish-cancel').addEventListener('click', () => dialog.close());

  $('#publish-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#publish-run');
    const log = $('#build-log');

    button.disabled = true;
    button.textContent = 'Publicando…';
    log.hidden = true;

    try {
      const result = await api('/api/publish', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project: $('#publish-project').value.trim(),
          accountId: $('#publish-account').value.trim(),
          token: $('#publish-token').value.trim(),
        }),
      });

      dialog.close();
      showToast(result.url ? `Publicado en ${result.url}` : 'Página publicada.');
      if (result.url) window.open(result.url, '_blank', 'noopener');
    } catch (error) {
      const data = error.data ?? {};
      const messages = {
        missing_credentials: 'Completa proyecto, cuenta y token.',
        invalid_project: 'El nombre del proyecto no es válido.',
        invalid_account: 'El Account ID debe tener 32 caracteres.',
      };
      showToast(messages[data.error] ?? 'No se pudo publicar. Revisa el detalle abajo.');
      if (data.log) {
        log.hidden = false;
        log.textContent = data.log;
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Publicar ahora';
    }
  });
}

/* ---------- Plantillas ---------- */

function templateKey(template) {
  return `${template.source}:${template.id}`;
}

function templateStyle(template) {
  const { theme } = template;
  return [
    `--t-accent:${theme.accent}`,
    `--t-accent-text:${theme.accentText}`,
    `--t-bg:${theme.background}`,
    `--t-card:${theme.cardColor}`,
    `--t-text:${theme.textColor}`,
    `--t-muted:${theme.mutedColor}`,
    `--t-radius:${theme.radius}px`,
  ].join(';');
}

function renderPresets() {
  $('#presets').innerHTML = state.templates
    .map(
      (template) =>
        `<button type="button" class="preset" data-template-key="${templateKey(template)}" title="Aplicar ${esc(template.name)}"><i style="background:${template.theme.accent}"></i>${esc(template.name)}</button>`
    )
    .join('');
}

function renderTemplates() {
  const grid = $('#template-grid');
  if (!state.templates.length) {
    grid.innerHTML = '<p class="hint">No hay plantillas disponibles.</p>';
    return;
  }

  grid.innerHTML = state.templates
    .map(
      (template) => `
        <article class="template-card" style="${templateStyle(template)}">
          <div class="template-preview" aria-hidden="true">
            <span class="tp-name">${esc(template.name)}</span>
            <span class="tp-card">
              <span class="tp-dot"></span>
              <span class="tp-lines"><i></i><i></i></span>
            </span>
            <span class="tp-pill">Enlace</span>
          </div>
          <div class="template-meta">
            <strong>${esc(template.name)}</strong>
            <small>${template.source === 'builtin' ? 'Integrada' : 'Importada'}</small>
          </div>
          <div class="template-actions">
            <button type="button" class="btn primary" data-template-use>Aplicar</button>
            <button type="button" class="mini" data-template-share title="Compartir esta plantilla" aria-label="Compartir plantilla">↓</button>
            ${template.source === 'custom' ? '<button type="button" class="mini danger" data-template-delete title="Eliminar plantilla">✕</button>' : ''}
          </div>
        </article>`
    )
    .join('');
}

async function loadTemplates() {
  try {
    const data = await api('/api/templates');
    state.templates = data.templates ?? [];
  } catch {
    state.templates = [];
  }
  renderPresets();
  renderTemplates();
}

function applyTemplate(template) {
  if (!template) return;
  Object.entries(template.theme).forEach(([key, value]) => setPath(state.config, `theme.${key}`, value));

  if (template.background) {
    setPath(state.config, 'background.overlay.color', template.background.overlayColor);
    setPath(state.config, 'background.overlay.opacity', template.background.overlayOpacity);
    setPath(state.config, 'background.vignette', template.background.vignette);
    setPath(state.config, 'background.grain', template.background.grain);
  }

  syncFields();
  markDirty();
  showToast(`Plantilla “${template.name}” aplicada.`);
  $('#templates-dialog').close();
}

function currentStyleTemplate() {
  const theme = state.config.theme ?? {};
  const background = state.config.background ?? {};
  return {
    version: 1,
    name: `${currentProfile()?.name ?? 'Mi'} estilo`,
    theme: {
      accent: theme.accent,
      accentText: theme.accentText,
      background: theme.background,
      cardColor: theme.cardColor,
      cardOpacity: theme.cardOpacity,
      cardBlur: theme.cardBlur,
      textColor: theme.textColor,
      mutedColor: theme.mutedColor,
      borderColor: theme.borderColor,
      borderOpacity: theme.borderOpacity,
      radius: theme.radius,
      fontFamily: theme.fontFamily,
    },
    background: {
      overlayColor: background.overlay?.color ?? '#000000',
      overlayOpacity: background.overlay?.opacity ?? 0.35,
      vignette: Boolean(background.vignette),
      grain: Boolean(background.grain),
    },
  };
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

function templateFilename(template) {
  const base = (template.name || 'estilo')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `plantilla-${base || 'estilo'}.json`;
}

async function importTemplateFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const response = await api('/api/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    await loadTemplates();
    showToast(`Plantilla “${response.template.name}” importada.`);
  } catch (error) {
    showToast(error?.data?.error === 'invalid_template' ? 'La plantilla no es válida.' : 'No se pudo importar la plantilla.');
  }
}

function bindTemplates() {
  $('#open-templates').addEventListener('click', () => {
    renderTemplates();
    $('#templates-dialog').showModal();
  });

  $('#templates-close').addEventListener('click', () => $('#templates-dialog').close());

  $('#presets').addEventListener('click', (event) => {
    const button = event.target.closest('[data-template-key]');
    if (!button) return;
    applyTemplate(state.templates.find((template) => templateKey(template) === button.dataset.templateKey));
  });

  const grid = $('#template-grid');

  grid.addEventListener('click', async (event) => {
    const card = event.target.closest('.template-card');
    if (!card) return;
    const index = [...grid.children].indexOf(card);
    const template = state.templates[index];
    if (!template) return;

    if (event.target.closest('[data-template-use]')) {
      applyTemplate(template);
    } else if (event.target.closest('[data-template-share]')) {
      downloadJson(templateFilename(template), {
        version: 1,
        name: template.name,
        theme: template.theme,
        background: template.background,
      });
    } else if (event.target.closest('[data-template-delete]')) {
      if (!confirm(`¿Eliminar la plantilla “${template.name}”?`)) return;
      try {
        await api(`/api/templates/${encodeURIComponent(template.id)}`, { method: 'DELETE' });
        await loadTemplates();
        showToast('Plantilla eliminada.');
      } catch {
        showToast('No se pudo eliminar la plantilla.');
      }
    }
  });

  $('#template-share').addEventListener('click', () => {
    const template = currentStyleTemplate();
    downloadJson(templateFilename(template), template);
    showToast('Estilo descargado: compártelo o guárdalo.');
  });

  $('#template-import').addEventListener('click', () => $('#template-input').click());

  $('#template-input').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    void importTemplateFile(file);
  });
}

/* ---------- Copia del perfil ---------- */

function bindProfileCopy() {
  $('#export-profile').addEventListener('click', () => {
    window.location.href = `/api/profiles/${encodeURIComponent(state.slug)}/export`;
  });

  $('#import-profile').addEventListener('click', () => $('#profile-input').click());

  $('#profile-input').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    showToast('Restaurando la copia…');

    try {
      const response = await fetch('/api/profiles/import', { method: 'POST', body: file });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'import_failed');
      location.href = `/editar/?perfil=${encodeURIComponent(data.slug)}`;
    } catch (error) {
      const messages = {
        invalid_zip: 'El archivo no es una copia válida.',
        missing_profile: 'La copia no contiene un perfil.',
        invalid_profile: 'El perfil de la copia está dañado.',
      };
      showToast(messages[error.message] ?? 'No se pudo restaurar la copia.');
    }
  });
}

/* ---------- Exportar ---------- */

const exportState = { check: null, result: null, qrTimer: null };

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function setExportStep(step) {
  $$('.export-step').forEach((section) => {
    const active = Number(section.dataset.step) === step;
    section.hidden = !active;
    section.classList.toggle('is-in', active);
  });

  $$('#export-steps li').forEach((item) => {
    const number = Number(item.dataset.stepDot);
    item.classList.toggle('active', number === step);
    item.classList.toggle('done', number < step);
  });

  $('.export-body').scrollTop = 0;
}

function selectedFormat() {
  return document.querySelector('input[name="export-format"]:checked')?.value ?? 'zip';
}

function syncExportControls() {
  const format = selectedFormat();
  const folderMode = format === 'zip' && state.canChooseFolder;
  const saveMode = format === 'html' && state.canSaveFile;
  const native = folderMode || saveMode;

  const run = $('#export-run');
  run.hidden = !native;
  run.textContent = format === 'html' ? 'Guardar HTML…' : 'Elegir carpeta…';

  const download = $('#export-zip');
  download.textContent = format === 'html' ? 'Descargar HTML' : 'Descargar ZIP';
  download.classList.toggle('primary', !native);
  download.classList.toggle('ghost', native);

  $('#single-lang-row').hidden = format === 'html';
  $('#export-hint').textContent =
    format === 'html'
      ? 'Todo quedará dentro de un único archivo, con las imágenes incluidas. Puede pesar varios MB.'
      : native
        ? 'Se generará una carpeta con la página lista para arrastrarla a tu hosting. También puedes bajar un ZIP.'
        : 'Se descargará un ZIP con la página lista para arrastrarla a tu hosting.';
}

async function runCheck() {
  const summary = $('#check-summary');
  const list = $('#check-list');
  summary.textContent = 'Revisando…';
  summary.dataset.kind = '';
  list.innerHTML = '';

  try {
    const data = await api(`/api/check/${encodeURIComponent(state.slug)}`);
    exportState.check = data;
    const errors = data.issues.filter((issue) => issue.level === 'error').length;
    const warnings = data.issues.filter((issue) => issue.level === 'warn').length;

    if (!data.issues.length) {
      summary.textContent = 'Todo listo: no encontré problemas.';
      summary.dataset.kind = 'ok';
      return;
    }

    summary.textContent = errors
      ? `${errors} cosa(s) por corregir${warnings ? ` y ${warnings} aviso(s)` : ''}. Puedes exportar igualmente.`
      : `${warnings} aviso(s). Puedes exportar igualmente.`;
    summary.dataset.kind = errors ? 'error' : 'warn';
    list.innerHTML = data.issues
      .map(
        (issue, index) =>
          `<li data-level="${issue.level}" style="--i:${index}"><strong>${issue.level === 'error' ? 'Corregir' : 'Aviso'}: ${esc(issue.title)}</strong>${issue.detail ? `<small>${esc(issue.detail)}</small>` : ''}</li>`
      )
      .join('');
  } catch {
    summary.textContent = 'No se pudo revisar el perfil.';
    summary.dataset.kind = 'error';
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Espera a que el autoguardado termine antes de compilar la exportación. */
async function settleSaves() {
  let saves = 0;
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (!state.busy && !state.dirty) return true;
    if (!state.busy && state.dirty) {
      // Si guardar falla dos veces seguidas, no bloqueamos la exportación.
      if (saves >= 2) return false;
      saves += 1;
      await save();
    }
    await sleep(120);
  }
  return false;
}

async function openExportDialog() {
  const dialog = $('#export-dialog');
  if (!dialog.open) dialog.showModal();
  setExportStep(1);
  setStatus('Preparando…');
  await settleSaves();
  await runCheck();
  setStatus('');
  syncExportControls();
}

function showExportResult({ title, detail, folder, page }) {
  exportState.result = { folder, page };
  $('#export-result').innerHTML = `<strong>${esc(title)}</strong>${detail ? `<code>${esc(detail)}</code>` : ''}`;
  const canFolder = Boolean(folder && state.canChooseFolder);
  const canPage = Boolean(page && state.canChooseFolder);
  $('#export-actions').hidden = !(canFolder || canPage);
  $('#open-export-folder').hidden = !canFolder;
  $('#open-export-page').hidden = !canPage;
}

function showExportLog(text) {
  const log = $('#export-log');
  log.hidden = !text;
  log.textContent = text || '';
}

async function downloadExport(format, singleLang) {
  const response = await fetch('/api/export', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ slug: state.slug, format, singleLang }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.error || `http_${response.status}`);
    error.data = data;
    throw error;
  }

  const disposition = response.headers.get('content-disposition') || '';
  const name = disposition.match(/filename="([^"]+)"/)?.[1] ?? `mi-pagina.${format === 'html' ? 'html' : 'zip'}`;
  const blob = await response.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  return { name, size: blob.size };
}

async function performExport(format) {
  const singleLang = format === 'html' ? true : $('#export-single-lang').checked;
  const run = $('#export-run');
  const download = $('#export-zip');
  const back = $('#export-back');

  run.disabled = true;
  download.disabled = true;
  back.disabled = true;
  showExportLog('');
  setStatus('Exportando…');

  try {
    await settleSaves();

    const native = (format === 'zip' && state.canChooseFolder) || (format === 'html' && state.canSaveFile);

    if (native) {
      const result = await api('/api/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: state.slug, format, singleLang }),
      });
      if (result.canceled) return;

      if (format === 'html') {
        showExportResult({
          title: 'Archivo guardado',
          detail: `${result.file} (${formatBytes(result.bytes)})`,
          page: result.file,
        });
      } else {
        showExportResult({
          title: 'Carpeta lista',
          detail: `${result.folder} — ${result.files} archivos, ${formatBytes(result.bytes)}`,
          folder: result.folder,
          page: `${result.folder}/index.html`,
        });
      }
    } else {
      const { name, size } = await downloadExport(format === 'html' ? 'html' : 'zip', singleLang);
      showExportResult({
        title: 'Descarga lista',
        detail: `${name} — ${formatBytes(size)}. Está en tu carpeta de Descargas.`,
      });
    }

    setExportStep(3);
    setStatus('Guardado', 'saved');
  } catch (error) {
    const data = error.data ?? {};
    if (data.error === 'native_required') {
      showExportLog('Este entorno no puede abrir el diálogo de carpetas. Usa “Descargar ZIP”.');
    } else {
      showExportLog(data.log || 'No se pudo exportar. Revisa el detalle.');
    }
    setStatus('Error al exportar', 'error');
  } finally {
    run.disabled = false;
    download.disabled = false;
    back.disabled = false;
  }
}

async function openExported(target) {
  try {
    await api('/api/export/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target }),
    });
  } catch {
    showToast('No se pudo abrir la carpeta.');
  }
}

function bindExport() {
  const dialog = $('#export-dialog');

  $('#export').addEventListener('click', () => {
    void openExportDialog();
  });

  $('#export-close').addEventListener('click', () => dialog.close());
  $('#export-done').addEventListener('click', () => dialog.close());

  $('#export-next').addEventListener('click', () => {
    setExportStep(2);
    syncExportControls();
  });

  $('#export-back').addEventListener('click', () => setExportStep(1));
  $('#export-again').addEventListener('click', () => {
    setExportStep(2);
    syncExportControls();
  });

  $('#check-refresh').addEventListener('click', () => void runCheck());

  $$('input[name="export-format"]').forEach((input) => {
    input.addEventListener('change', syncExportControls);
  });

  $('#export-run').addEventListener('click', () => void performExport(selectedFormat()));
  $('#export-zip').addEventListener('click', () => void performExport(selectedFormat()));

  $('#open-export-folder').addEventListener('click', () => void openExported('folder'));
  $('#open-export-page').addEventListener('click', () => void openExported('page'));

  $$('.guide-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.guide-tab').forEach((item) => item.classList.toggle('active', item === tab));
      $$('.guide').forEach((guide) => {
        const active = guide.dataset.guide === tab.dataset.guide;
        guide.hidden = !active;
        guide.classList.toggle('is-in', active);
      });
    });
  });

  $('#export-url').addEventListener('input', () => {
    clearTimeout(exportState.qrTimer);
    exportState.qrTimer = setTimeout(() => {
      const value = $('#export-url').value.trim();
      const image = $('#export-qr');
      if (!/^https?:\/\/[^\s]+$/i.test(value)) {
        image.hidden = true;
        image.removeAttribute('src');
        return;
      }
      image.onload = () => {
        image.hidden = false;
      };
      image.onerror = () => {
        image.hidden = true;
      };
      image.src = `/api/qr?text=${encodeURIComponent(value)}&v=${Date.now()}`;
    }, 350);
  });
}

/* ---------- Arranque ---------- */

async function boot() {
  try {
    const data = await api('/api/profiles');
    state.profiles = data.profiles ?? [];
  } catch {
    document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">No se pudo conectar con el servidor local.</p>';
    return;
  }

  if (!state.profiles.length) {
    document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">No hay perfiles. Crea una carpeta en perfiles/ con un perfil.json.</p>';
    return;
  }

  try {
    const health = await api('/api/health');
    state.desktop = Boolean(health.desktop);
    state.canChooseFolder = Boolean(health.canChooseFolder);
    state.canSaveFile = Boolean(health.canSaveFile);
  } catch {
    state.desktop = false;
  }

  const requested = new URLSearchParams(location.search).get('perfil');
  state.slug = state.profiles.some((profile) => profile.slug === requested)
    ? requested
    : state.profiles[0].slug;

  state.config = await api(`/api/profile/${state.slug}`);
  state.previewLang = state.config.meta?.defaultLang ?? 'es';
  state.config.links ??= [];
  state.config.schedule ??= { enabled: false, entries: [] };
  state.config.schedule.entries ??= [];
  state.config.music ??= {};
  state.config.background ??= {};

  await loadTemplates();
  renderProfileSelect();
  renderLanguages();
  syncFields();
  renderLinks();
  renderPlatforms();
  renderSchedule();
  refreshPreview();
  clearDirty();

  bindFields();
  bindLinks();
  bindPlatforms();
  bindSchedule();
  bindPreviewControls();
  bindUploads();
  bindProfiles();
  bindPublish();
  bindExport();
  bindProfileCopy();
  bindTemplates();

  $('#save').addEventListener('click', () => save());

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      save();
    }
  });

  window.addEventListener('beforeunload', (event) => {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

boot();
