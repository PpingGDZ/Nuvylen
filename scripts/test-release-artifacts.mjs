import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {_electron} from 'playwright';
import {getPath7za} from 'app-builder-lib/out/toolsets/7zip.js';

const execute = promisify(execFile);
const workspace = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(await fs.readFile(path.join(workspace, 'package.json'), 'utf8'));
const root = await fs.mkdtemp(path.join(workspace, '.runtime/release-artifacts-'));
const profile = path.join(root, 'profile');
const packaged = path.join(workspace, 'release', `Nuvylen-${pkg.version}`);
const portable = path.join(root, 'portable');
const payload = path.join(root, 'installer-payload');
const previous = path.resolve(process.env.NUVYLEN_PREVIOUS_PACKAGE || '');
assert.equal(path.dirname(previous), path.join(workspace, '.runtime'));
assert.match(path.basename(previous), /^Nuvylen-package-before-\d+$/);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hashFile = async file => digest(await fs.readFile(file));
const report = {
  passed: false, version: pkg.version, checks: [],
  installedRegistrationChanged: false,
  limitation: 'Installer payload extraction and isolated-profile upgrade are tested here. This does not execute NSIS installation/uninstallation or replace clean-Windows acceptance.',
};
let app;
const errors = [];

async function inventory(directory, prefix = '') {
  const files = {};
  for (const entry of await fs.readdir(path.join(directory, prefix), {withFileTypes: true})) {
    const name = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) Object.assign(files, await inventory(directory, name));
    else {
      assert.equal(entry.isFile(), true, `Unexpected link or special file: ${name}`);
      files[name] = await hashFile(path.join(directory, name));
    }
  }
  return files;
}

async function launch(directory) {
  app = await _electron.launch({
    executablePath: path.join(directory, 'Nuvylen.exe'), args: [],
    env: {...process.env, NUVYLEN_DATA_DIR: profile, NUVYLEN_DEV_URL: ''},
    timeout: 45000,
  });
  await app.evaluate(({session}) => {
    const system = session.fromPartition('download-system-proxy');
    const original = system.fetch.bind(system);
    system.fetch = async (url, options) =>
      String(url).startsWith('https://api.github.com/repos/PpingGDZ/Nuvylen/releases?')
        ? new Response('{"message":"Not Found"}', {status: 404})
        : original(url, options);
  });
  const page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForLoadState('domcontentloaded');
  return page;
}

async function call(page, name, input) {
  const result = await page.evaluate(({name, input}) => window.desktop[name](input), {name, input});
  assert.equal(result.ok, true, `${name}: ${result.error}`);
  return result.value;
}

async function quit(page) {
  const exited = new Promise(resolve => app.process().once('exit', resolve));
  await call(page, 'quitApp');
  await exited;
  app = null;
}

const retained = state => ({
  settings: state.settings, tasks: state.tasks, sourcePages: state.sourcePages,
  consent: state.consent, language: state.language,
});

try {
  const sevenZip = await getPath7za();
  for (const directory of [portable, payload]) await fs.mkdir(directory);
  const zip = path.join(workspace, 'release', `Nuvylen-${pkg.version}-win-x64.zip`);
  const setup = path.join(workspace, 'release', `Nuvylen-${pkg.version}-win-x64-setup.exe`);
  await execute('tar.exe', ['-xf', zip, '-C', portable], {windowsHide: true});
  // Extraction reads the NSIS container. It never launches the installer.
  // The pinned 7-Zip tool locates the embedded 7z application payload directly.
  await execute(sevenZip, ['x', '-y', `-o${payload}`, setup], {windowsHide: true});
  await fs.access(path.join(payload, 'Nuvylen.exe'));
  const expected = await inventory(packaged);
  // NSIS adds its elevation helper after the portable target has been built.
  // It is not an application dependency and is intentionally absent in ZIP.
  const portableExpected = {...expected};
  delete portableExpected['resources/elevate.exe'];
  assert.deepEqual(await inventory(portable), portableExpected, 'portable ZIP differs from the verified application');
  assert.deepEqual(await inventory(payload), expected, 'NSIS payload differs from the verified application');
  report.applicationFiles = Object.keys(expected).length;
  report.applicationAsarSha256 = expected['resources/app.asar'];
  report.artifacts = {
    portableSha256: await hashFile(zip), installerSha256: await hashFile(setup),
    previousAsarSha256: await hashFile(path.join(previous, 'resources/app.asar')),
  };
  report.checks.push('Every application file extracted from the actual portable ZIP and NSIS payload matches by SHA256; only NSIS contains its installation elevation helper.');

  let page = await launch(previous);
  await call(page, 'saveLanguage', 'en');
  await page.getByRole('heading', {name: 'Before you begin, read the terms', exact: true}).waitFor();
  await page.locator('.terms-scroll').evaluate(element => { element.scrollTop = element.scrollHeight; });
  await page.getByRole('checkbox').check();
  await page.locator('.welcome-actions .primary').click();
  if (!(await call(page, 'snapshot')).components.complete) {
    await app.evaluate(({dialog}, directory) => {
      dialog.showOpenDialog = async () => ({canceled: false, filePaths: [directory]});
    }, path.join(workspace, '.runtime/release-components'));
    await page.getByRole('button', {name: /Install from folder|Choose component folder/}).click();
  }
  await page.locator('.page-header').waitFor({timeout: 90000});
  const initial = await call(page, 'snapshot');
  await call(page, 'saveSettings', {
    ...initial.settings, theme: 'dark', networkMode: 'direct', autoResume: false,
    autoCheckUpdates: false, notifications: false, saveDir: path.join(root, 'downloads'),
    cacheDir: path.join(root, 'cache'),
  });
  await call(page, 'saveSourceRule', {
    rule: {origin: 'https://cdn.example', directory: '/', referer: 'https://site.example/'},
  });
  await call(page, 'addTasks', {
    items: [{url: 'https://example.invalid/upgrade.bin', title: 'upgrade-history.bin'}],
    startNow: false,
  });
  const before = retained(await call(page, 'snapshot'));
  await quit(page);
  for (const [kind, directory] of [['portable ZIP', portable], ['NSIS payload', payload]]) {
    page = await launch(directory);
    await page.locator('.page-header').waitFor({timeout: 45000});
    const state = await call(page, 'snapshot');
    assert.equal(state.components.complete, true, `${kind}: components retained`);
    assert.deepEqual(retained(state), before, `${kind}: user state retained`);
    await quit(page);
    report.checks.push(`${kind} starts with the previous package's profile and retains language, settings, source rules, consent, installed components and task IDs.`);
  }
  assert.deepEqual(errors, []);
  report.passed = true;
} catch (error) {
  report.error = error.stack;
  throw error;
} finally {
  if (app) await app.close();
  await fs.writeFile(path.join(workspace, 'test-results/release-artifacts.json'), JSON.stringify(report, null, 2) + '\n');
  if (report.passed) {
    assert.equal(path.dirname(root), path.join(workspace, '.runtime'));
    assert.match(path.basename(root), /^release-artifacts-/);
    await fs.rm(root, {recursive: true, force: true, maxRetries: 5});
  }
}
console.log(JSON.stringify(report, null, 2));
