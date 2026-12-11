import { app, BrowserWindow, dialog, Menu, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startStudio } from '../tools/studio.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..');
const PACKAGED = app.isPackaged;
const PORTABLE = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);

const argv = process.argv.slice(1);
const mode = argv.includes('--mode=view') ? 'view' : 'edit';
const profileArg = argv.find((arg) => arg.startsWith('--profile='));
const profile = profileArg ? profileArg.slice('--profile='.length) : null;

let studio = null;
let mainWindow = null;
let dataRoot = APP_ROOT;
let profilesDir = path.join(APP_ROOT, 'perfiles');
let distDir = path.join(APP_ROOT, 'dist');

function logLine(message) {
  try {
    fs.appendFileSync(
      path.join(dataRoot, 'perfil-studio.log'),
      `${new Date().toISOString()} ${message}\n`
    );
  } catch {
    /* el registro es opcional */
  }
}

function copyIfMissing(source, target) {
  if (fs.existsSync(target)) return;
  if (!fs.existsSync(source)) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

/** En la app instalada los datos viven en Documentos, fuera del programa. */
function prepareDataFolder() {
  if (!PACKAGED) return;

  dataRoot = path.join(app.getPath('documents'), 'Perfil Studio');
  profilesDir = path.join(dataRoot, 'perfiles');
  distDir = path.join(dataRoot, 'dist');

  fs.mkdirSync(dataRoot, { recursive: true });
  copyIfMissing(path.join(APP_ROOT, 'perfiles'), profilesDir);
  copyIfMissing(path.join(APP_ROOT, 'dist'), distDir);
}

/** electron-builder omite los .d.ts; Astro los necesita para compilar. */
function ensureAstroTemplates() {
  const target = path.join(APP_ROOT, 'node_modules', 'astro', 'templates', 'content', 'types.d.ts');
  if (fs.existsSync(target)) return true;

  const source = path.join(APP_ROOT, 'tools', 'astro-content-types.txt');
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    return true;
  } catch (error) {
    logLine(`no se pudo preparar Astro: ${error}`);
    return false;
  }
}

/** Recompila con el Astro empaquetado, usando Electron como Node. */
function packagedBuild(extraEnv = {}) {
  ensureAstroTemplates();
  const astro = path.join(APP_ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
  if (!fs.existsSync(astro)) {
    logLine(`build: no se encontró Astro en ${astro}`);
    return Promise.resolve({ ok: false, log: `No se encontró Astro en ${astro}` });
  }

  const outDir = extraEnv.ASTRO_OUT_DIR ?? distDir;
  logLine(`build: iniciando en ${outDir}`);

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [astro, 'build'], {
      cwd: APP_ROOT,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        PERFILES_DIR: profilesDir,
        ASTRO_OUT_DIR: distDir,
        FORCE_COLOR: '0',
        NO_UPDATE_NOTIFIER: '1',
        ...extraEnv,
      },
    });

    let log = '';
    const append = (chunk) => {
      log += chunk.toString();
      if (log.length > 20000) log = log.slice(-20000);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);

    const timer = setTimeout(() => child.kill(), 120000);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, log: `${log}\n${error}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      logLine(`build: terminó con código ${code}`);
      if (code !== 0) logLine(log.slice(-4000));
      resolve({ ok: code === 0, log: log.slice(-10000) });
    });
  });
}

function packagedPublish({ settings, distDir }) {
  const wrangler = path.join(APP_ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!fs.existsSync(wrangler)) {
    return Promise.resolve({ ok: false, log: `No se encontró Wrangler en ${wrangler}` });
  }

  logLine(`publish: subiendo ${distDir} al proyecto ${settings.project}`);

  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        wrangler,
        'pages',
        'deploy',
        distDir,
        '--project-name',
        settings.project,
        '--branch',
        'main',
        '--commit-dirty=true',
      ],
      {
        cwd: APP_ROOT,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          CLOUDFLARE_API_TOKEN: settings.token,
          CLOUDFLARE_ACCOUNT_ID: settings.accountId,
          CI: '1',
          FORCE_COLOR: '0',
          NO_UPDATE_NOTIFIER: '1',
        },
      }
    );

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
      logLine(`publish: terminó con código ${code}`);
      resolve({ ok: code === 0, log: log.slice(-20000) });
    });
  });
}

function openWindow(url, title) {
  const devIcon = path.join(APP_ROOT, 'build', 'icon.png');
  const window = new BrowserWindow({
    width: mode === 'view' ? 1100 : 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#08070c',
    title,
    // Empaquetado, el icono viene del .exe; esto cubre `npm run app`.
    icon: fs.existsSync(devIcon) ? devIcon : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (studio && target.startsWith(studio.url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1100,
          height: 920,
          autoHideMenuBar: true,
          backgroundColor: '#08070c',
          webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
        },
      };
    }
    if (/^https?:/i.test(target)) void shell.openExternal(target);
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, target) => {
    if (studio && target.startsWith(studio.url)) return;
    event.preventDefault();
    if (/^https?:/i.test(target)) void shell.openExternal(target);
  });

  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  mainWindow = window;
  void window.loadURL(url);
}

const nativeDialogs = {
  async chooseFolder({ title, defaultPath } = {}) {
    const options = {
      title: title ?? 'Elige una carpeta',
      defaultPath,
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },

  async chooseSave({ title, defaultPath, filters } = {}) {
    const options = { title: title ?? 'Guardar', defaultPath, filters };
    const result = mainWindow
      ? await dialog.showSaveDialog(mainWindow, options)
      : await dialog.showSaveDialog(options);
    return result.canceled ? null : (result.filePath ?? null);
  },

  async openPath(target) {
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
  },
};

function createShortcuts() {
  if (!PACKAGED || process.platform !== 'win32' || PORTABLE) return;

  try {
    const desktop = app.getPath('desktop');
    const marker = path.join(dataRoot, '.shortcuts');
    if (fs.existsSync(marker)) return;

    shell.writeShortcutLink(path.join(desktop, 'Editar mi pagina.lnk'), {
      target: process.execPath,
      args: '--mode=edit',
      description: 'Editar los perfiles de Perfil Studio',
      icon: process.execPath,
      iconIndex: 0,
    });
    shell.writeShortcutLink(path.join(desktop, 'Ver mi pagina.lnk'), {
      target: process.execPath,
      args: '--mode=view',
      description: 'Ver la pagina publicada en local',
      icon: process.execPath,
      iconIndex: 0,
    });
    fs.writeFileSync(marker, new Date().toISOString());
  } catch {
    /* los accesos directos son opcionales */
  }
}

async function start() {
  prepareDataFolder();

  try {
    studio = await startStudio({
      mode,
      profile,
      port: 0,
      open: false,
      root: APP_ROOT,
      profilesDir,
      distDir,
      editorDir: path.join(APP_ROOT, 'tools', 'editor'),
      buildFn: PACKAGED ? packagedBuild : null,
      publishFn: PACKAGED ? packagedPublish : null,
      dialogs: nativeDialogs,
      documentsDir: app.getPath('documents'),
      settingsFile: path.join(dataRoot, 'publish.json'),
    });
  } catch (error) {
    dialog.showErrorBox(
      'Perfil Studio no pudo iniciar',
      `No se pudo levantar el servidor local.\n\n${error?.stack ?? error}`
    );
    app.quit();
    return;
  }

  const url = mode === 'edit' ? `${studio.url}/editar/` : `${studio.url}/`;
  console.log(`Perfil Studio ${mode} en ${studio.url}`);
  logLine(`servidor ${mode} en ${studio.url}; perfiles=${profilesDir}; dist=${distDir}`);
  openWindow(url, mode === 'edit' ? 'Perfil Studio — Editor' : 'Perfil Studio — Vista');

  if (PACKAGED) {
    createShortcuts();
    // En la primera apertura del editor, reconstruye por si el paquete quedó viejo.
    void studio.lastBuild();
  }
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await start();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void start();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  void studio?.close();
});
