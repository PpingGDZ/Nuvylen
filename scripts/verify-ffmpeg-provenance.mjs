import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

// Read-only upstream checks. No token, browser profile, build-script execution,
// large artifact download or change to trusted component hashes.
const root = path.resolve(import.meta.dirname, '..');
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
const sources = await readJson('licenses/source-manifest.json');
const engines = await readJson('resources/engines/manifest.json');
const catalog = await readJson('electron/component-catalog.json');
const upstream = sources.upstreamBuild;
const cache = upstream.sourceCache;
assert.equal(upstream.repository, 'FFmpeg-Builds/FFmpeg-Builds');
assert.match(upstream.recipeCommit, /^[a-f0-9]{40}$/);
for (const value of [upstream.runId, upstream.buildJobId, cache.artifactId]) {
  assert.ok(Number.isSafeInteger(value) && value > 0);
}
assert.match(upstream.tag, /^autobuild-[\d-]+$/);

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function github(endpoint) {
  const url = new URL(`https://api.github.com/repos/${upstream.repository}/${endpoint}`);
  const signal = AbortSignal.timeout(25000);
  const response = await fetch(url, {
    headers: {'User-Agent': 'Nuvylen-release-review', Accept: 'application/vnd.github+json'},
    credentials: 'omit',
    redirect: 'error',
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Upstream metadata unavailable: HTTP ${response.status} (${endpoint})`);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 2 * 1024 * 1024) throw new Error('Upstream metadata exceeds limit.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const [tag, run, job, release, artifact] = await Promise.all([
  github(`git/ref/tags/${upstream.tag}`),
  github(`actions/runs/${upstream.runId}`),
  github(`actions/jobs/${upstream.buildJobId}`),
  github(`releases/tags/${upstream.tag}`),
  github(`actions/artifacts/${cache.artifactId}`),
]);
assert.equal(tag.object.type, 'commit');
assert.equal(tag.object.sha, upstream.recipeCommit);
assert.equal(run.id, upstream.runId);
assert.equal(run.head_sha, upstream.recipeCommit);
assert.equal(run.event, 'schedule');
assert.equal(run.conclusion, 'success');
assert.equal(job.run_id, upstream.runId);
assert.equal(job.name, upstream.buildJobName);
assert.equal(job.conclusion, 'success');
assert.equal(release.tag_name, upstream.tag);
assert.equal(release.draft, false);
assert.ok(Date.parse(release.published_at) >= Date.parse(job.completed_at));
const asset = release.assets.find(item => item.name === upstream.assetName);
const original = engines.assets.find(item => item.name === 'FFmpeg');
assert.ok(asset && original);
assert.equal(asset.browser_download_url, original.url);
assert.equal(asset.digest, `sha256:${original.sha256}`);
assert.equal(asset.size, upstream.assetSize);
assert.equal(artifact.id, cache.artifactId);
assert.equal(artifact.name, cache.name);
assert.equal(artifact.size_in_bytes, cache.size);
assert.equal(artifact.digest, `sha256:${cache.sha256}`);
assert.equal(artifact.workflow_run.id, upstream.runId);
assert.equal(artifact.workflow_run.head_sha, upstream.recipeCommit);

for (const item of sources.archives) {
  assert.match(item.file, /^(?:prepared-upstream\/)?[\w.-]+\.(?:tar\.gz|zip)$/);
  const file = path.join(root, '.runtime/third-party-sources', item.file);
  assert.equal((await fs.stat(file)).size, item.size, `Source size: ${item.name}`);
  assert.equal(await digest(file), item.sha256, `Source SHA256: ${item.name}`);
}
for (const item of catalog.files.filter(item => item.name !== 'N_m3u8DL-RE.exe')) {
  assert.equal(await digest(path.join(root, 'resources/engines', item.name)), item.sha256);
}
const recipe = sources.archives.find(item => item.file.includes(upstream.recipeCommit));
assert.ok(recipe, 'No matching recipe source archive.');
const recipeFile = path.join(root, '.runtime/third-party-sources', recipe.file);
const recipeRoot = `FFmpeg-Builds-${upstream.recipeCommit}/`;
function tar(args) {
  return execFileSync('tar.exe', args, {windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024});
}
const scripts = tar(['-tf', recipeFile]).split(/\r?\n/).filter(file =>
  file.startsWith(`${recipeRoot}scripts.d/`) && file.endsWith('.sh'));
const recipeInventory = [];
for (const file of scripts) {
  assert.ok(!file.includes('..') && !file.includes('\\') && !file.includes('\0'));
  const text = tar(['-xOf', recipeFile, file]);
  // Parse literals only. Never source/execute downloaded shell scripts. This
  // intentionally inventories disabled recipes too; it is not a license SBOM.
  const literal = name => new RegExp(`^${name}="([^"\\r\\n]*)"`, 'm').exec(text)?.[1] || null;
  recipeInventory.push({
    script: file.slice(recipeRoot.length),
    sha256: createHash('sha256').update(text).digest('hex'),
    repository: literal('SCRIPT_REPO'),
    revision: literal('SCRIPT_COMMIT'),
    licenseReview: 'pending',
  });
}
const localCache = process.env.NUVYLEN_SOURCE_CACHE_ARCHIVE?
  path.resolve(process.env.NUVYLEN_SOURCE_CACHE_ARCHIVE):
  path.join(root, '.runtime/third-party-sources', cache.file);
let cacheCollected = false;
try {
  assert.equal((await fs.stat(localCache)).size, cache.size, 'Source-cache artifact size mismatch.');
  assert.equal(await digest(localCache), cache.sha256, 'Source-cache artifact SHA256 mismatch.');
  cacheCollected = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const report = {
  passed: true,
  scope: 'Upstream recipe provenance and current local FFmpeg binary hashes; not complete source/license clearance.',
  recipeCommit: upstream.recipeCommit,
  runId: run.id,
  buildJobId: job.id,
  upstreamAssetSha256: original.sha256,
  metadataUrls: {
    tag: tag.url,
    run: run.html_url,
    job: job.html_url,
    release: release.html_url,
  },
  sourceCache: {
    artifactId: cache.artifactId,
    size: cache.size,
    sha256: cache.sha256,
    expired: artifact.expired,
    collectedAndHashed: cacheCollected,
    downloadPage: cache.downloadPage,
  },
  recipeInventory,
  limitations: [
    'Recipe inventory includes disabled targets/variants; entries are not proof that each library is linked.',
    'Transitive sources, submodules, generated/vendor sources and third-party notices still need review.',
    'The workflow uses mutable build-image tags; image digests/toolchain provenance remain to be established.',
    'A downloaded source-cache artifact is not automatically approved as complete corresponding source.',
  ],
};
await fs.mkdir(path.join(root, 'test-results'), {recursive: true});
await fs.writeFile(path.join(root, 'test-results/ffmpeg-provenance.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Matched release tag, successful build, asset digest and nine media binaries to recipe ${upstream.recipeCommit}.`);
console.log(`Inventoried ${recipeInventory.length} dependency recipes without executing them.`);
console.log(`Source cache: ${cacheCollected ? 'collected and hashed; review still required' : 'not collected'}; upstream expired=${artifact.expired}.`);
console.log('Complete source/license review remains pending.');
