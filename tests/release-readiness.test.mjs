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
    await json('licenses/source-manifest.json', {status: 'prepared-locally'});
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
    await write('scripts/verify-ffmpeg-delivery.py', await fs.readFile('scripts/verify-ffmpeg-delivery.py'));
    await write('scripts/prepare-ffmpeg-delivery.py', '# Source-generation fixture, not executable evidence.');
    await json('distribution/ffmpeg/LICENSE_REVIEW.json', {passed: true});
    // Tiny synthetic archives exercise the real standalone verifier. They
    // deliberately contain fixture bytes, never third-party source or claims.
    execFileSync('python', ['-c', `
import hashlib,json,sys,zipfile
from pathlib import Path
root=Path(sys.argv[1]); out=root/'release/ffmpeg-source-44902425207';out.mkdir()
digest=lambda b:hashlib.sha256(b).hexdigest()
def asset(name,names,kind):
    members=[]
    with zipfile.ZipFile(out/name,'w') as z:
        for n in names:
            data=b'fixture';z.writestr(n,data)
            members.append(dict(file=n,bytes=len(data),sha256=digest(data)))
    data=(out/name).read_bytes()
    return dict(file=name,bytes=len(data),sha256=digest(data),kind=kind,members=members)
sources=asset('sources.zip',[f'source-cache/{i}.xz' for i in range(84)]+[f'rav1e-registry/{i}.crate' for i in range(275)],'source-archives')
metadata=asset('metadata.zip',['verify-ffmpeg-delivery.py','SOURCE_ACCESS.md','REBUILD.md','evidence/LICENSE_REVIEW.json',
    'binary-notices/THIRD_PARTY_NOTICES.txt','binary-notices/NOTICE_INDEX.json',
    'binary-notices/LICENSE_SELECTIONS.json','binary-notices/SOURCE_ACCESS.md'],'evidence-and-notices')
inputs=['licenses/source-manifest.json','electron/component-catalog.json','resources/engines/manifest.json',
    'distribution/ffmpeg/LICENSE_REVIEW.json','scripts/prepare-ffmpeg-delivery.py','scripts/verify-ffmpeg-delivery.py']
delivery=dict(schemaVersion=1,passed=True,releaseCleared=False,selectedStages=89,selectedSourceArchives=84,
    rav1eRegistryArchives=275,rustPackageReviews=658,upstreamRunId=44902425207,uploaded=False,
    assets=[sources,metadata],sourceInventory=sorted(sources['members'],key=lambda r:r['file']),
    sourceArchiveCount=359,sourceArchiveBytes=359*7,inputSha256={f:digest((root/f).read_bytes()) for f in inputs})
(out/'SOURCE_DELIVERY.json').write_text(json.dumps(delivery),encoding='utf-8')
(out/'SHA256SUMS.txt').write_text(''.join(f"{a['sha256']}  {a['file']}\\n" for a in delivery['assets']),encoding='utf-8')
`, fixture], {windowsHide: true, encoding: 'utf8', timeout: 15000});
    const sourceManifest='release/ffmpeg-source-44902425207/SOURCE_DELIVERY.json';
    await json('test-results/online-source-verification.json', {
      passed: true, anonymousAccess: true, repository: 'example/project', componentVersion,
      manifestSha256: hash(await fs.readFile(path.join(fixture, sourceManifest))),
    });
    assert.equal(check().ready, true, 'Matching fixture evidence should pass.');

    await json('electron/release-config.json', {
      githubRepository: 'example/project', componentsRepository: 'example/components',
    });
    let split = check();
    assert.ok(split.blockers.some(item => item.includes('在线安装')));
    assert.ok(split.blockers.some(item => item.includes('匿名在线访问')));
    await json('test-results/online-release-verification.json', {
      passed: true, repository: 'example/project', componentsRepository: 'example/components',
      version, componentVersion,
    });
    await json('test-results/online-source-verification.json', {
      passed: true, anonymousAccess: true, repository: 'example/components', componentVersion,
      manifestSha256: hash(await fs.readFile(path.join(fixture, sourceManifest))),
    });
    assert.equal(check().ready, true, 'Separate component hosting must match its own evidence.');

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

    await json('test-results/package-verification.json', evidence);
    await write('distribution/ffmpeg/LICENSE_REVIEW.json', '{"passed":false}');
    result = check();
    assert.ok(result.blockers.some(item => item.includes('本地源码交付材料')));
    await json('distribution/ffmpeg/LICENSE_REVIEW.json', {passed: true});
    await write('release/ffmpeg-source-44902425207/sources.zip', 'changed source archive');
    result = check();
    assert.ok(result.blockers.some(item => item.includes('附件回读校验失败')));
    await json('licenses/source-manifest.json', {status: 'complete'});
    result = check();
    assert.equal(result.ready, false, 'A status string cannot replace source asset verification.');
  } finally {
    assert.equal(path.dirname(fixture), runtime);
    assert.ok(path.basename(fixture).startsWith('release-gate-test-'));
    await fs.rm(fixture, {recursive: true, force: true, maxRetries: 3});
  }
});
