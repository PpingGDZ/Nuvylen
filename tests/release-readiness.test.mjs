import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

test('release gate rejects evidence after a packaged source/license or archive changes', async () => {
  const runtime = path.resolve('.runtime');
  await fs.mkdir(runtime, {recursive: true});
  const fixture = await fs.mkdtemp(path.join(runtime, 'release-gate-test-'));
  const hash = data => createHash('sha256').update(data).digest('hex');
  const write = async (file, value) => {
    const target = path.join(fixture, file);
    await fs.mkdir(path.dirname(target), {recursive: true});
    await fs.writeFile(target, value);
  };
  const json = (file, value) => write(file, JSON.stringify(value));
  const check = () => JSON.parse(execFileSync(process.execPath,
    [path.join(fixture, 'scripts/check-release.mjs'), '--local'],
    {windowsHide: true, encoding: 'utf8', timeout: 15000}));
  try {
    await write('scripts/check-release.mjs', await fs.readFile('scripts/check-release.mjs'));
    const version = '0.1.2', componentVersion = 'fixture-components';
    await json('package.json', {version, license: 'MIT'});
    await write('LICENSE', 'MIT fixture license');
    await write('native/input.cs', 'reviewed source');
    await write('resources/engines/test.exe', 'component fixture');
    await write('release/Nuvylen-0.1.2/resources/app.asar', 'reviewed package');
    await json('electron/release-config.json', {githubRepository: 'example/project'});
    await json('electron/component-catalog.json', {version: componentVersion, files: [
      {name: 'test.exe', size: Buffer.byteLength('component fixture'), sha256: hash('component fixture')},
    ]});
    await json('licenses/source-manifest.json', {status: 'complete'});
    await json('resources/engines/manifest.json', {patchedEngine: {
      binarySha256: 'fixture-engine',
      buildInputs: {'native/input.cs': hash('reviewed source')},
    }});
    await json('test-results/native-reproducibility.json', {passed: true, sha256: 'fixture-engine'});
    for (const file of ['media-integration', 'native-engine-security']) {
      await json(`test-results/${file}.json`, {passed: true, engineSha256: 'fixture-engine'});
    }
    await json('test-results/online-release-verification.json', {
      passed: true, repository: 'example/project', version, componentVersion,
    });
    const evidence = {
      passed: true, version, componentVersion, applicationAsarSha256: hash('reviewed package'),
      inputSha256: {LICENSE: hash('MIT fixture license')},
    };
    await json('test-results/package-verification.json', evidence);
    await json('test-results/clean-machine.json', evidence);
    assert.equal(check().ready, true, 'Matching fixture evidence should pass.');

    await write('LICENSE', 'changed license');
    let result = check();
    assert.equal(result.ready, false);
    assert.ok(result.blockers.some(item => item.includes('LICENSE') && item.includes('重新打包')));

    await write('LICENSE', 'MIT fixture license');
    await write('release/Nuvylen-0.1.2/resources/app.asar', 'changed package');
    result = check();
    assert.equal(result.ready, false);
    assert.ok(result.blockers.some(item => item.includes('成品与源码')));

    await write('release/Nuvylen-0.1.2/resources/app.asar', 'reviewed package');
    await json('test-results/package-verification.json', {...evidence, inputSha256: undefined});
    result = check();
    assert.equal(result.ready, false);
    assert.ok(result.blockers.some(item => item.includes('输入校验记录')));

    await json('test-results/package-verification.json', {
      ...evidence, inputSha256: {'../outside-fixture': hash('irrelevant')},
    });
    result = check();
    assert.equal(result.ready, false);
    assert.ok(result.blockers.some(item => item.includes('无效校验路径')));
  } finally {
    assert.equal(path.dirname(fixture), runtime);
    assert.ok(path.basename(fixture).startsWith('release-gate-test-'));
    await fs.rm(fixture, {recursive: true, force: true, maxRetries: 3});
  }
});
