import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {resolveUserDataDirectory,migrateTaskCache} from '../electron/identity.mjs';
import {Store,defaults,ownedWorkDir,cleanTaskCache} from '../electron/core.mjs';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';

test('renames the legacy user-data folder in place without losing files',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nuvylen-identity-'));
 try{
  const legacy=path.join(root,'流光下载器');
  fs.mkdirSync(legacy);
  fs.writeFileSync(path.join(legacy,'liuguang.sqlite'),'database');
  fs.writeFileSync(path.join(legacy,'liuguang.sqlite-wal'),'pending database writes');
  assert.equal(resolveUserDataDirectory(root),path.join(root,'Nuvylen'));
  assert.equal(fs.readFileSync(path.join(root,'Nuvylen','liuguang.sqlite'),'utf8'),'database');
  assert.equal(fs.readFileSync(path.join(root,'Nuvylen','liuguang.sqlite-wal'),'utf8'),'pending database writes');
  assert.equal(fs.existsSync(legacy),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('uses a fresh Nuvylen folder when no legacy profile exists',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nuvylen-identity-'));
 try{assert.equal(resolveUserDataDirectory(root),path.join(root,'Nuvylen'));}
 finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('database migration preserves settings, credentials, consent, records and pending WAL transactions',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nuvylen-db-migration-'));
 try{
  const legacy=path.join(root,'liuguang.sqlite');
  const settings={...defaults(root),theme:'dark',networkMode:'direct',concurrentTasks:4};
  const task={id:'11111111-1111-4111-8111-111111111111',status:'paused',progress:52,secret:'opaque-DPAPI-secret',cacheRoot:root,createdAt:1};
  // Simulate an interrupted previous process, leaving committed data in WAL.
  const writer=spawnSync(process.execPath,['--input-type=module','-e',`
    import {DatabaseSync} from 'node:sqlite';
    const [file,settings,task]=process.argv.slice(1),db=new DatabaseSync(file);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE settings(id INTEGER PRIMARY KEY,data TEXT); CREATE TABLE tasks(id TEXT PRIMARY KEY,data TEXT); CREATE TABLE app_state(key TEXT PRIMARY KEY,data TEXT);');
    db.prepare('INSERT INTO settings VALUES(1,?)').run(settings);
    db.prepare('INSERT INTO tasks VALUES(?,?)').run(JSON.parse(task).id,task);
    db.prepare('INSERT INTO app_state VALUES(?,?)').run('usage-consent',JSON.stringify({version:'known',acceptedAt:'2026-12-01'}));
    process.exit(0);
  `,legacy,JSON.stringify(settings),JSON.stringify(task)],{encoding:'utf8',windowsHide:true});
  assert.equal(writer.status,0,writer.stderr);
  assert.ok(fs.statSync(legacy+'-wal').size>0);
  const store=new Store(root,defaults(root));
  assert.equal(store.settings.theme,'dark');assert.equal(store.settings.concurrentTasks,4);
  assert.equal(store.tasks[0].secret,task.secret);assert.equal(store.tasks[0].progress,52);
  assert.deepEqual(store.getState('usage-consent'),{version:'known',acceptedAt:'2026-12-01'});
  store.close();
  assert.equal(fs.existsSync(legacy),false);assert.ok(fs.existsSync(path.join(root,'nuvylen.sqlite')));
  assert.ok(fs.existsSync(path.join(root,'migration-backups','nuvylen-before-name-migration.sqlite')));
  const reopened=new Store(root,defaults(root));assert.equal(reopened.tasks[0].id,task.id);reopened.close();
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('legacy task caches migrate on access, preserve partial bytes, and still clean safely',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nuvylen-cache-migration-'));
 try{
  const id='22222222-2222-4222-8222-222222222222',legacy=path.join(root,`liuguang-${id}`);
  fs.mkdirSync(path.join(legacy,'source'),{recursive:true});
  fs.writeFileSync(path.join(legacy,'.liuguang-owner'),id);
  fs.writeFileSync(path.join(legacy,'source','input.bin'),'saved partial file');
  const work=ownedWorkDir(root,id);
  assert.equal(path.basename(work),`nuvylen-${id}`);
  assert.equal(fs.readFileSync(path.join(work,'source','input.bin'),'utf8'),'saved partial file');
  assert.equal(fs.existsSync(legacy),false);assert.equal(fs.readFileSync(path.join(work,'.nuvylen-owner'),'utf8'),id);
  assert.equal(ownedWorkDir(root,id),work);
  await cleanTaskCache({id,cacheRoot:root});assert.equal(fs.existsSync(work),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('migration refuses conflicting or unowned data without overwriting either copy',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nuvylen-migration-conflict-'));
 try{
  const id='33333333-3333-4333-8333-333333333333',legacy=path.join(root,`liuguang-${id}`),current=path.join(root,`nuvylen-${id}`);
  fs.mkdirSync(legacy);fs.mkdirSync(current);fs.writeFileSync(path.join(current,'keep'),'existing');
  assert.throws(()=>migrateTaskCache(root,id),/两份任务缓存/);
  assert.equal(fs.readFileSync(path.join(current,'keep'),'utf8'),'existing');
  fs.rmSync(current,{recursive:true});fs.writeFileSync(path.join(legacy,'.liuguang-owner'),'wrong-owner');
  assert.throws(()=>migrateTaskCache(root,id),/归属/);assert.ok(fs.existsSync(legacy));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
