import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { normalizeSourceRule, sourceRuleKey, sourceRuleConflict } from './source-pages.mjs';
import {migrateDatabaseName,migrateTaskCache} from './identity.mjs';

export const ACTIVE = ['probing', 'downloading', 'merge-wait', 'merging', 'verifying', 'pausing'];
export function defaults(base) {
  return { saveDir: path.join(base, 'Videos'), cacheDir: path.join(base, 'Cache'), concurrentTasks: 10, threads: 0, globalConnections:0, networkMode:'system', closeBehavior:'tray', collision:'rename', retries: 5, timeout: 30, speedLimit: 0, quality: 'best', output: 'mp4', transcode: false, cleanup: true, autoStart: true, autoResume: false, notifications: true, autoCheckUpdates: true, theme: 'system', pageSize: 25, proxy: '', userAgent: 'Mozilla/5.0', allowLocalNetwork: false };
}
export function validateSettings(s) {
  if (!s || typeof s !== 'object') throw new Error('设置格式无效');
  if(!['tray','exit'].includes(s.closeBehavior))throw new Error('关闭窗口选项无效');
  if(!['direct','system','custom'].includes(s.networkMode)||!Number.isInteger(s.globalConnections)||s.globalConnections<0||s.globalConnections>32)throw new Error('网络模式或全局连接上限无效');
  if(!['rename','error'].includes(s.collision||'rename'))throw new Error('同名文件处理选项无效');
  if(s.networkMode==='custom'&&!s.proxy)throw new Error('指定代理模式下请填写代理地址');
  for (const k of ['saveDir', 'cacheDir']) if (typeof s[k] !== 'string' || !path.isAbsolute(s[k]) || s[k].length > 1000) throw new Error('保存和缓存位置必须是完整路径');
  for (const [key, lo, hi] of [['concurrentTasks',1,10],['threads',0,32],['retries',0,20],['timeout',5,300],['speedLimit',0,1024],['pageSize',10,100]]) if (!Number.isInteger(s[key]) || s[key] < lo || s[key] > hi) throw new Error(`${key} 超出允许范围`);
  for (const k of ['cleanup','autoStart','autoResume','notifications','autoCheckUpdates','transcode','allowLocalNetwork']) if (typeof s[k] !== 'boolean') throw new Error('设置值无效');
  if (!['light','dark','system'].includes(s.theme) || !['best','1080','720','480'].includes(s.quality) || !['mp4','mkv'].includes(s.output)) throw new Error('设置选项无效');
  if (typeof s.proxy !== 'string' || (s.proxy && !/^https?:\/\/[^\s]+$/.test(s.proxy))) throw new Error('代理地址应为 http:// 或 https:// 地址');
  if(s.proxy){const proxy=new URL(s.proxy);if(proxy.username||proxy.password)throw new Error('当前版本不在设置中保存代理账号密码，请使用本机无凭据代理。');}
  if (typeof s.userAgent !== 'string' || /[\r\n]/.test(s.userAgent) || s.userAgent.length > 500) throw new Error('User-Agent 无效');
  return s;
}
export function safeName(value) {
  const name = String(value || '未命名视频').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0,100);
  return /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name) ? `_${name}` : name || '未命名视频';
}
export function httpUrl(input) {
  if (typeof input !== 'string' || input.length > 16000) throw new Error('链接无效或过长');
  let u; try { u = new URL(input.trim()); } catch { throw new Error('请输入完整的 http:// 或 https:// 链接'); }
  if (!['http:','https:'].includes(u.protocol) || u.username || u.password) throw new Error('仅支持不含账号密码的 HTTP/HTTPS 资源链接');
  return u.href;
}
export function redact(text) {
  return String(text).replace(/https?:\/\/[^\s"<>]+/gi, value => { try { const u=new URL(value); return `${u.origin}${u.pathname}${u.search ? '?[已隐藏参数]' : ''}`; } catch { return '[链接]'; } }).replace(/(?:Cookie|Authorization):[^\r\n]+/gi,'[已隐藏凭据]').slice(-6000);
}
export function ownedWorkDir(cacheDir, id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('任务标识无效');
  return migrateTaskCache(cacheDir,id);
}
export async function cleanTaskCache(task) {
  const dir = ownedWorkDir(task.cacheRoot, task.id);
  const marker=path.join(dir,'.nuvylen-owner');
  let stat;try{stat=await fs.promises.lstat(dir);}catch(error){if(error.code==='ENOENT')return;throw error;}
  if (stat.isSymbolicLink()) throw new Error('缓存归属检查失败，未执行删除');
  let owner;try{owner=await fs.promises.readFile(marker,'utf8');}catch{throw new Error('缓存归属检查失败，未执行删除');}
  if(owner!==task.id)throw new Error('缓存归属检查失败，未执行删除');
  // Only delete the UUID-owned directory, never the configured parent or output directory.
  await fs.promises.rm(dir,{recursive:true,force:true});
}
export async function cleanupCompletedTaskCaches(store,onError=()=>{}){
  if(!store.settings.cleanup)return;
  for(const task of store.tasks){
    if(task.status!=='completed'||task.cacheCleaned||!store.tasks.includes(task))continue;
    try{await cleanTaskCache(task);if(!store.tasks.includes(task))continue;task.cacheCleaned=true;store.saveTask(task);}
    catch(error){onError(task,error);store.saveTask(task);}
  }
}
export class Store {
  constructor(dir, defaultSettings) {
    this.dir=dir;
    fs.mkdirSync(dir,{recursive:true});
    this.db=new DatabaseSync(migrateDatabaseName(dir,DatabaseSync));
    this.db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS source_pages (origin TEXT NOT NULL, directory TEXT NOT NULL, referer TEXT NOT NULL, PRIMARY KEY(origin,directory)); CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, data TEXT NOT NULL);');
    const previous=JSON.parse(this.db.prepare('SELECT data FROM settings WHERE id=1').get()?.data || '{}');
    this.settings={...defaultSettings,...previous,networkMode:previous.networkMode||(previous.proxy?'custom':defaultSettings.networkMode)};
    // Replace the paired legacy defaults once; retain custom concurrency settings.
    if(previous.concurrencyVersion !== 2 && previous.threads===6 && (previous.globalConnections??12)===12){
      this.settings.threads=0;
      this.settings.globalConnections=0;
    }
    this.settings.concurrencyVersion=2;
    this.sourcePages=this.db.prepare('SELECT origin,directory,referer FROM source_pages').all();
    this.tasks=this.db.prepare('SELECT data FROM tasks').all().map(row=>JSON.parse(row.data)).sort((a,b)=>b.createdAt-a.createdAt);
    for(const task of this.tasks) if(ACTIVE.includes(task.status) || task.status==='queued') { task.status='paused'; task.speed=0; this.saveTask(task); }
  }
  saveTask(task) { this.db.prepare('INSERT OR REPLACE INTO tasks (id,data) VALUES (?,?)').run(task.id,JSON.stringify(task)); }
  getState(key){return JSON.parse(this.db.prepare('SELECT data FROM app_state WHERE key=?').get(key)?.data||'null');}
  setState(key,value){this.db.prepare('INSERT OR REPLACE INTO app_state (key,data) VALUES (?,?)').run(key,JSON.stringify(value));}
  saveSourceRule(input,previous){
    const rule=normalizeSourceRule(input),old=previous?normalizeSourceRule(previous):null;
    if(old&&!this.sourcePages.some(item=>sourceRuleKey(item)===sourceRuleKey(old)))throw new Error('原规则已删除，请重新添加');
    if((!old||sourceRuleKey(old)!==sourceRuleKey(rule))&&this.sourcePages.some(item=>sourceRuleKey(item)===sourceRuleKey(rule)))throw new Error('该匹配范围已存在，请编辑现有规则');
    if(!old&&this.sourcePages.length>=5000)throw new Error('来源页规则已达 5000 条，请先清理');
    this.db.exec('BEGIN');
    try{
      if(old)this.db.prepare('DELETE FROM source_pages WHERE origin=? AND directory=?').run(old.origin,old.directory);
      this.db.prepare('INSERT OR REPLACE INTO source_pages (origin,directory,referer) VALUES (?,?,?)').run(rule.origin,rule.directory,rule.referer);
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
    this.sourcePages=this.db.prepare('SELECT origin,directory,referer FROM source_pages').all();return rule;
  }
  deleteSourceRules(items){
    if(!Array.isArray(items)||items.length>5000)throw new Error('来源页选择无效');
    const rules=items.map(normalizeSourceRule);this.db.exec('BEGIN');
    try{for(const rule of rules)this.db.prepare('DELETE FROM source_pages WHERE origin=? AND directory=?').run(rule.origin,rule.directory);this.db.exec('COMMIT');}
    catch(error){this.db.exec('ROLLBACK');throw error;}
    this.sourcePages=this.db.prepare('SELECT origin,directory,referer FROM source_pages').all();
  }
  clearSourceRules(){this.db.exec('DELETE FROM source_pages');this.sourcePages=[];}
  rememberSourcePage(scope,referer) {
    const rule=normalizeSourceRule({...scope,referer});
    // A task may finish after the user edits this range, or after another task
    // from a shared CDN succeeds. Automatic memory must not replace that rule.
    if(sourceRuleConflict(this.sourcePages,rule))return false;
    if(!this.sourcePages.some(item=>sourceRuleKey(item)===sourceRuleKey(rule))&&this.sourcePages.length>=5000)return false;
    this.db.prepare('INSERT OR IGNORE INTO source_pages (origin,directory,referer) VALUES (?,?,?)').run(rule.origin,rule.directory,rule.referer);
    this.sourcePages=this.db.prepare('SELECT origin,directory,referer FROM source_pages').all();
    return true;
  }
  forgetSourcePage({origin,directory}) {
    this.db.prepare('DELETE FROM source_pages WHERE origin=? AND directory=?').run(origin,directory);
    this.sourcePages=this.db.prepare('SELECT origin,directory,referer FROM source_pages').all();
  }
  saveSettings(settings) { this.settings=validateSettings(settings); this.db.prepare('INSERT OR REPLACE INTO settings (id,data) VALUES (1,?)').run(JSON.stringify(settings)); }
  remove(id) { this.tasks=this.tasks.filter(t=>t.id!==id); this.db.prepare('DELETE FROM tasks WHERE id=?').run(id); }
  add(input) {
    const now=Date.now(); const task={ id:randomUUID(), url:httpUrl(input.url), title:safeName(input.title), status:'queued', kind:input.kind || 'auto', createdAt:now, updatedAt:now, progress:0, downloaded:0, total:0, speed:0, duration:0, outputPath:'', error:'', logs:[], saveDir:input.saveDir || this.settings.saveDir, cacheRoot:this.settings.cacheDir, quality:input.quality || this.settings.quality, output:this.settings.output, transcode:this.settings.transcode, secret:input.secret || '', sourceHost:new URL(input.url).hostname };
    if(input.rememberSourcePage)task.rememberSourcePage=input.rememberSourcePage;
    task.userNamed=Boolean(input.userNamed);
    this.tasks.unshift(task);this.saveTask(task);return task;
  }
  close(){this.db.close();}
}
