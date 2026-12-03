import fs from 'node:fs';
import path from 'node:path';

export function resolveUserDataDirectory(appDataPath, {
  productName = 'Nuvylen',
  legacyNames = ['流光下载器'],
  onConflict = () => {},
} = {}) {
  const current = path.join(appDataPath, productName);
  if (fs.existsSync(current)) {
    const conflict=legacyNames.map(name=>path.join(appDataPath,name)).find(dir=>
      fs.existsSync(path.join(dir,'liuguang.sqlite'))||fs.existsSync(path.join(dir,'nuvylen.sqlite')));
    if(conflict)onConflict({current,legacy:conflict,reason:'two-profiles'});
    return current;
  }

  for (const legacyName of legacyNames) {
    const legacy = path.join(appDataPath, legacyName);
    if (!fs.existsSync(legacy)) continue;
    try {
      // Both folders live under the same AppData directory, so a rename keeps
      // the database, WAL files, credentials and cached tasks together.
      fs.renameSync(legacy, current);
      return current;
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      // Preserve the old data if the filesystem cannot move the folder.
      onConflict({ current, legacy, reason: 'cross-device' });
      return legacy;
    }
  }
  return current;
}

// Run only before Store opens a database. Checkpoint with SQLite itself, rather
// than copying a live main file and risking loss of its WAL transactions.
export function migrateDatabaseName(dir,DatabaseSync){
  const current=path.join(dir,'nuvylen.sqlite'),legacy=path.join(dir,'liuguang.sqlite');
  if(!fs.existsSync(legacy))return current;
  if(fs.existsSync(current))throw new Error('发现两份历史数据库，已保留全部数据。请先联系开发者合并记录。');
  const db=new DatabaseSync(legacy);
  try{
    const result=db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    if(result.busy)throw new Error('旧版程序仍在使用下载记录，请退出旧版后重试。');
  }finally{db.close();}
  // A backup stays in the profile; upgrades and uninstall never remove it.
  const backups=path.join(dir,'migration-backups');
  fs.mkdirSync(backups,{recursive:true});
  const backup=path.join(backups,'nuvylen-before-name-migration.sqlite');
  if(!fs.existsSync(backup))fs.copyFileSync(legacy,backup,fs.constants.COPYFILE_EXCL);
  fs.renameSync(legacy,current);
  return current;
}

export function migrateTaskCache(cacheDir,id){
  const current=path.join(cacheDir,`nuvylen-${id}`),legacy=path.join(cacheDir,`liuguang-${id}`);
  if(!fs.existsSync(legacy)){
    // Recover a power loss between the directory and marker renames.
    const oldMarker=path.join(current,'.liuguang-owner');
    if(fs.existsSync(oldMarker)&&!fs.existsSync(path.join(current,'.nuvylen-owner'))){
      if(fs.lstatSync(current).isSymbolicLink()||fs.lstatSync(oldMarker).isSymbolicLink()||fs.readFileSync(oldMarker,'utf8')!==id)
        throw new Error('旧缓存归属检查失败，已保留原文件。');
      fs.renameSync(oldMarker,path.join(current,'.nuvylen-owner'));
    }
    return current;
  }
  if(fs.existsSync(current))throw new Error('发现两份任务缓存，已保留原文件，请先联系开发者检查。');
  const stat=fs.lstatSync(legacy),marker=path.join(legacy,'.liuguang-owner');
  if(!stat.isDirectory()||stat.isSymbolicLink()||fs.lstatSync(marker).isSymbolicLink()||fs.readFileSync(marker,'utf8')!==id)
    throw new Error('旧缓存归属检查失败，已保留原文件。');
  fs.renameSync(legacy,current);
  try{fs.renameSync(path.join(current,'.liuguang-owner'),path.join(current,'.nuvylen-owner'));}
  catch(error){fs.renameSync(current,legacy);throw error;}
  return current;
}
