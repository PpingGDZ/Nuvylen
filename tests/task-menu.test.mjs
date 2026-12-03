import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taskMenuEntries,popupTaskMenu} from '../electron/task-menu.mjs';

test('batch context actions keep every selected record, including missing files',()=>{
 const tasks=Array.from({length:36},(_,i)=>({id:String(i),status:'completed',outputPath:`missing-${i}`}));
 const entries=taskMenuEntries([...tasks,tasks[0]],()=>false);
 assert.deepEqual(entries.find(item=>item.action==='remove').ids,tasks.map(task=>task.id));
 assert.equal(entries.find(item=>item.action==='remove').label,'移除 36 项');
 assert.equal(entries.find(item=>item.action==='copyLinks').label,'复制 36 个链接');
 assert.ok(!entries.some(item=>['open','reveal','delete'].includes(item.action)));
});
test('mixed context actions target only applicable records',()=>{
 const entries=taskMenuEntries([
  {id:'running',status:'downloading'},
  {id:'waiting',status:'queued'},
  {id:'pausing',status:'pausing'},
  {id:'paused',status:'paused'},
  {id:'failed',status:'failed'},
  {id:'file',status:'completed',outputPath:'exists'},
  {id:'missing',status:'completed',outputPath:'missing'},
 ],path=>path==='exists');
 assert.deepEqual(entries.find(item=>item.action==='pause').ids,['running','waiting']);
 assert.deepEqual(entries.find(item=>item.action==='resume').ids,['paused','failed']);
 assert.deepEqual(entries.find(item=>item.action==='delete').ids,['file']);
 assert.equal(entries.find(item=>item.action==='delete').label,'彻底删除 1 个文件…');
 assert.ok(!entries.some(item=>['open','reveal'].includes(item.action)));
});
test('single missing file keeps remove available without exposing file deletion',()=>{
 const entries=taskMenuEntries([{id:'missing',status:'completed',outputPath:'missing'}],()=>false);
 assert.ok(entries.some(item=>item.action==='remove'));
 assert.ok(entries.some(item=>item.action==='copyLink'));
 assert.ok(entries.some(item=>item.action==='reveal'));
 assert.ok(!entries.some(item=>['open','delete'].includes(item.action)));
 assert.throws(()=>taskMenuEntries([],()=>false),/任务不存在/);
});
test('native menu returns click choice even when close callback arrives first',async()=>{
 const entries=[{label:'移除 2 项',action:'remove',ids:['a','b']}];
 const Menu={buildFromTemplate:template=>({popup:options=>{options.callback();template[0].click();}})};
 assert.deepEqual(await popupTaskMenu(Menu,{},entries),{action:'remove',ids:['a','b']});
});
test('native menu dismissal returns null without a task action',async()=>{
 const Menu={buildFromTemplate:()=>({popup:options=>options.callback()})};
 assert.equal(await popupTaskMenu(Menu,{},[{label:'移除任务',action:'remove',ids:['a']}]),null);
});
