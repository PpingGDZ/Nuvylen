import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store,defaults} from '../electron/core.mjs';
import {normalizeSourceUrl,sourceRuleFromInput,matchSourcePage,sourceRuleConflict,normalizeSourceRule} from '../electron/source-pages.mjs';

test('source inputs accept bare domains and preserve explicit protocols, subdomains, ports and page queries',()=>{
 for(const [input,expected]of [
  ['example.com','https://example.com/'],[' www.example.com ','https://www.example.com/'],
  ['//cdn.example.com/a','https://cdn.example.com/a'],['http://play.example.com/a?id=1#video','http://play.example.com/a?id=1'],
  ['example.com:8443/play?id=a%2Bb','https://example.com:8443/play?id=a%2Bb'],
  ['例子.测试/播放','https://xn--fsqu00a.xn--0zwm56d/%E6%92%AD%E6%94%BE'],
 ])assert.equal(normalizeSourceUrl(input),expected);
 for(const invalid of ['',null,{},'javascript:alert(1)','file:///C:/secret','ftp://example.com/a','https://user:secret@example.com/','https://example.com/\r\nHeader: value','https://','x'.repeat(16001)]){
  assert.throws(()=>normalizeSourceUrl(invalid),/有效的网站/);
 }
});

test('full captured links create a clean matching rule without modifying the signed download URL',()=>{
 const downloadUrl='https://cdn.example.net:8443/videos/abc/index.m3u8?sign=a%2Fb%2Bc%3D&expires=123#x';
 assert.deepEqual(sourceRuleFromInput({downloadUrl,referer:'www.example.com'}),{
  origin:'https://cdn.example.net:8443',directory:'/',referer:'https://www.example.com/',
 });
 assert.ok(downloadUrl.endsWith('?sign=a%2Fb%2Bc%3D&expires=123#x'));
 const page='http://www.example.com/play/123.html?episode=1';
 const rule=sourceRuleFromInput({downloadUrl,referer:page});
 assert.deepEqual(rule,{origin:'https://cdn.example.net:8443',directory:'/videos/abc/',referer:page});
 assert.ok(!JSON.stringify(rule).includes('sign='));
 assert.equal(matchSourcePage([rule],'https://cdn.example.net:8443/videos/abc/next.m3u8?sign=new')?.referer,page);
 assert.equal(matchSourcePage([rule],'https://cdn.example.net:8443/videos/other/index.m3u8'),undefined);
 assert.equal(matchSourcePage([rule],'http://cdn.example.net:8443/videos/abc/index.m3u8'),undefined);
 assert.equal(matchSourcePage([rule],'https://other.cdn.example.net:8443/videos/abc/index.m3u8'),undefined);
});

test('advanced source scopes and existing rules retain their exact directory',()=>{
 const input={downloadUrl:'https://cdn.example.net/series/one/index.m3u8?token=secret',referer:'example.com'};
 assert.equal(sourceRuleFromInput({...input,mode:'directory'}).directory,'/series/one/');
 assert.equal(sourceRuleFromInput({...input,referer:'example.com/watch',mode:'host'}).directory,'/');
 assert.equal(sourceRuleFromInput({...input,mode:'custom',directory:'/series/'}).directory,'/series/');
 for(const directory of ['/../','//other.example/','/a/../','/a?x/','a/','/a'])assert.throws(()=>sourceRuleFromInput({...input,mode:'custom',directory}),/路径/);
 assert.throws(()=>sourceRuleFromInput({...input,mode:'invalid'}),/范围/);
 assert.throws(()=>sourceRuleFromInput({...input,downloadUrl:'file:///C:/secret'}),/完整下载链接/);
 assert.deepEqual(normalizeSourceRule({origin:'https://cdn.example.net',directory:'/old/',referer:'https://site.example/play?id=2#player'}),{
  origin:'https://cdn.example.net',directory:'/old/',referer:'https://site.example/play?id=2',
 });
});

test('remembered websites persist without overwriting another site or a rule edited while downloading',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nuvylen-source-memory-'));
 let store;
 try{
  store=new Store(root,defaults(root));
  const first=sourceRuleFromInput({downloadUrl:'https://cdn.example.net/a/index.m3u8?secret=x',referer:'site-a.example'});
  assert.equal(store.sourcePages.length,0);
  assert.equal(store.rememberSourcePage(first,first.referer),true);
  assert.equal(store.rememberSourcePage(first,first.referer),true);
  const other={...first,referer:'https://site-b.example/'};
  assert.equal(sourceRuleConflict(store.sourcePages,other)?.referer,first.referer);
  assert.equal(store.rememberSourcePage(other,other.referer),false);
  assert.equal(store.sourcePages[0].referer,first.referer);
  const specific={...other,directory:'/b/'};
  assert.equal(store.rememberSourcePage(specific,specific.referer),true);
  assert.equal(matchSourcePage(store.sourcePages,'https://cdn.example.net/b/next.m3u8')?.referer,other.referer);
  const edited={...first,referer:'https://site-a.example/play?id=42'};
  store.saveSourceRule(edited,first);
  assert.equal(store.rememberSourcePage(first,first.referer),false);
  store.close();store=new Store(root,defaults(root));
  assert.equal(matchSourcePage(store.sourcePages,'https://cdn.example.net/a/next.m3u8')?.referer,edited.referer);
  assert.equal(store.sourcePages.length,2);
  store.deleteSourceRules([specific]);store.clearSourceRules();
  assert.equal(store.sourcePages.length,0);
 }finally{store?.close();fs.rmSync(root,{recursive:true,force:true});}
});
