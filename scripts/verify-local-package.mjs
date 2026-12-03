import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';

const require = createRequire(import.meta.url);
const asar = require('@electron/asar');
const root = path.resolve(import.meta.dirname, '..');
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const pkg = await readJson('package.json');
const catalog = await readJson('electron/component-catalog.json');
const application = path.join(root, 'release', `Nuvylen-${pkg.version}`);
const archive = path.join(application, 'resources', 'app.asar');
const entries = asar.listPackage(archive).map(file => file.replaceAll('\\', '/'));
const extract = file => asar.extractFile(archive, path.normalize(file));
const checked = [];
const inputSha256 = {};
const excludedDirectories = new Set([
  'licenses/ffmpeg-distribution/include',
  'licenses/ffmpeg-distribution/lib',
  'licenses/ffmpeg-distribution/presets',
]);

async function compareFile(file) {
  const expected = sha256(await fs.readFile(path.join(root, file)));
  assert.equal(sha256(extract(file)), expected, `Outdated packaged file: ${file}`);
  checked.push(file);
  inputSha256[file] = expected;
}

async function compareDirectory(relative) {
  for (const entry of await fs.readdir(path.join(root, relative), {withFileTypes: true})) {
    const file = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) {
      if (!excludedDirectories.has(file)) await compareDirectory(file);
    } else {
      await compareFile(file);
    }
  }
}

for (const dir of ['electron', 'shared', 'dist', 'licenses']) await compareDirectory(dir);
for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'native/NuvylenNetworkPolicy.cs', 'native/build.json', 'patches/re-nuvylen.patch']) {
  await compareFile(file);
}
for (const prefix of ['/node_modules/react/', '/node_modules/react-dom/', '/node_modules/lucide-react/', '/node_modules/playwright/', '/test-results/', '/.runtime/', '/tests/']) {
  assert.ok(!entries.some(file => file.startsWith(prefix)), `Unexpected packaged development files: ${prefix}`);
}
assert.ok(!entries.some(file => /\.(?:sqlite|db|mp4|m4s|exe|dll)$/i.test(file)), 'Unexpected database, media or component in app.asar');
await fs.access(path.join(application, 'LICENSES.chromium.html'));
await fs.access(path.join(application, 'LICENSE.electron.txt'));
const bundledPackage = JSON.parse(extract('package.json').toString());
assert.equal(bundledPackage.version, pkg.version);
assert.equal(bundledPackage.productName, pkg.productName);
assert.equal(bundledPackage.license, pkg.license);
assert.equal(bundledPackage.author, pkg.author);
// electron-builder transforms package.json, so record the source hash after
// checking its published identity fields separately.
inputSha256['package.json'] = sha256(await fs.readFile(path.join(root, 'package.json')));

const prefix = `Nuvylen-components-${catalog.version.slice(0, 12)}`;
const componentZip = path.join(root, 'release', `${prefix}.zip`);
for (const file of catalog.files) {
  const payload = execFileSync('tar.exe', ['-xOf', componentZip, `${prefix}-${file.name}.gz`], {
    windowsHide: true,
    maxBuffer: 128 * 1024 * 1024,
  });
  assert.equal(payload.length, file.packedSize, `Packed component size: ${file.name}`);
  assert.equal(sha256(payload), file.packedSha256, `Packed component checksum: ${file.name}`);
}

async function directorySize(dir) {
  let size = 0;
  for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
    const file = path.join(dir, entry.name);
    size += entry.isDirectory() ? await directorySize(file) : (await fs.stat(file)).size;
  }
  return size;
}
const sizes = {
  applicationMiB: await directorySize(application) / 1048576,
  asarMiB: (await fs.stat(archive)).size / 1048576,
  componentExpandedMiB: catalog.files.reduce((total, file) => total + file.size, 0) / 1048576,
};
const artifacts = {};
const sums = await fs.readFile(path.join(root, 'release', 'SHA256SUMS.txt'), 'utf8');
for (const name of [
  `Nuvylen-${pkg.version}-win-x64-setup.exe`,
  `Nuvylen-${pkg.version}-win-x64.zip`,
  `${prefix}.zip`,
]) {
  const bytes = await fs.readFile(path.join(root, 'release', name));
  const digest = sha256(bytes);
  assert.ok(sums.split(/\r?\n/).includes(`${digest}  ${name}`), `Release checksum mismatch: ${name}`);
  sizes[name] = bytes.length / 1048576;
  artifacts[name] = {size: bytes.length, sha256: digest};
}
const report = {
  passed: true,
  version: pkg.version,
  componentVersion: catalog.version,
  applicationAsarSha256: sha256(await fs.readFile(archive)),
  checkedFiles: checked.length,
  inputSha256,
  sizes,
  artifacts,
};
await fs.mkdir(path.join(root, 'test-results'), {recursive: true});
await fs.writeFile(path.join(root, 'test-results/package-verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
