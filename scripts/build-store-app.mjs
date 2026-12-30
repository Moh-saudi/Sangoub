// Builds the customer app (mobile_app, Flutter) for the browser and places it in
// dist/store-app, where worker.ts serves it as the site's storefront.
//
// It runs on Cloudflare Workers Builds for the main branch only (WORKERS_CI=1),
// or anywhere with BUILD_STORE_APP=1. A failure never stops the site deploy:
// without dist/store-app/index.html the worker keeps serving the React store.
import { spawnSync } from 'node:child_process';
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FLUTTER_VERSION = '3.44.6';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appRoot = path.join(projectRoot, 'mobile_app');
const output = path.join(projectRoot, 'dist', 'store-app');

const onCloudflareMain = process.env.WORKERS_CI === '1' && process.env.WORKERS_CI_BRANCH === 'main';
if (!onCloudflareMain && process.env.BUILD_STORE_APP !== '1') {
  console.log('[store-app] Skipped: built only on Cloudflare for main, or with BUILD_STORE_APP=1.');
  process.exit(0);
}

const run = (command, args, options = {}) => {
  console.log(`[store-app] $ ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) {
    throw new Error(`${command} ${args[0] ?? ''} exited with ${result.status ?? result.signal}`);
  }
};

const exists = async (file) => stat(file).then(() => true, () => false);

async function flutterCommand() {
  const onPath = spawnSync('flutter', ['--version'], { stdio: 'ignore' });
  if (onPath.status === 0) return 'flutter';
  const home = path.join(process.env.STORE_APP_FLUTTER_HOME || os.tmpdir(), `flutter-${FLUTTER_VERSION}`);
  const flutter = path.join(home, 'flutter', 'bin', 'flutter');
  if (!(await exists(flutter))) {
    await mkdir(home, { recursive: true });
    const archive = path.join(home, 'flutter.tar.xz');
    run('curl', ['-sSfL', '--retry', '3', '-o', archive,
      `https://storage.googleapis.com/flutter_infra_release/releases/stable/linux/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz`]);
    run('tar', ['xf', archive, '-C', home]);
    await rm(archive, { force: true });
  }
  // The SDK is a git checkout; the build user may not own it.
  spawnSync('git', ['config', '--global', '--add', 'safe.directory', path.join(home, 'flutter')], { stdio: 'ignore' });
  return flutter;
}

try {
  const started = Date.now();
  await rm(output, { recursive: true, force: true });
  const flutter = await flutterCommand();
  const env = { ...process.env, CI: 'true', FLUTTER_SUPPRESS_ANALYTICS: 'true' };
  run(flutter, ['--disable-analytics'], { cwd: appRoot, env });
  run(flutter, ['pub', 'get', '--enforce-lockfile'], { cwd: appRoot, env });
  run(flutter, [
    'build', 'web', '--release',
    '--base-href', '/store-app/',
    // The rendering engine is served from the site, which its security rules allow.
    '--no-web-resources-cdn',
    '--no-wasm-dry-run',
    // Disable Flutter's deprecated service worker; the page is served at /
    // from /store-app/, where the /store-app/ SW scope stalls load for 4s.
    '--pwa-strategy=none',
    // No code generated at run time, as the page's security rules require.
    '--csp',
  ], { cwd: appRoot, env });
  await cp(path.join(appRoot, 'build', 'web'), output, { recursive: true });
  console.log(`[store-app] Ready in dist/store-app after ${Math.round((Date.now() - started) / 1000)} s.`);
} catch (error) {
  await rm(output, { recursive: true, force: true }).catch(() => {});
  console.warn(`[store-app] WARNING: the app storefront was not built (${error.message}). The site keeps its React store.`);
}
