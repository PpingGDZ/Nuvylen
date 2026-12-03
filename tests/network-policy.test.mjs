import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicAddress,guardedLookup,assertPublicRecords} from '../electron/network-policy.mjs';

test('network policy rejects local, mapped, multicast, shared and reserved ranges',()=>{
  for(const ip of ['0.0.0.0','10.2.3.4','127.1.2.3','169.254.169.254','172.31.255.1','192.168.1.1',
    '100.64.0.1','198.18.0.1','192.0.2.1','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255',
    '::','::1','fe80::1','fc00::1','ff02::1','::ffff:127.0.0.1','::ffff:7f00:1','2001:db8::1','2001:0db8::1',
    '2001::1','2002:7f00:1::','3fff::1','2::1','invalid'])assert.equal(publicAddress(ip),false,ip);
  for(const ip of ['1.1.1.1','8.8.8.8','93.184.216.34','2606:4700:4700::1111','2001:4860:4860::8888','::ffff:8.8.8.8'])
    assert.equal(publicAddress(ip),true,ip);
});

test('benchmark fake-IP aliases require a configured proxy and never relax other private ranges',()=>{
  const alias=[{address:'198.18.1.2',family:4}];
  assert.throws(()=>assertPublicRecords(alias),/保留地址/);
  assert.equal(assertPublicRecords(alias,{allowProxyFakeIp:true}),alias);
  assert.throws(()=>assertPublicRecords([{address:'127.0.0.1',family:4}],{allowProxyFakeIp:true}),/保留地址/);
});

test('socket lookup checks fresh DNS answers, including a rebind after a successful lookup',async()=>{
  let calls=0;
  const lookup=guardedLookup(async()=>++calls===1?[{address:'93.184.216.34',family:4}]:[{address:'127.0.0.1',family:4}]);
  const run=()=>new Promise((resolve,reject)=>lookup('changing.example',{all:true},(error,result)=>error?reject(error):resolve(result)));
  assert.equal((await run())[0].address,'93.184.216.34');
  await assert.rejects(run(),error=>error.code==='SOURCE_PRIVATE_ADDRESS');
  const mixed=guardedLookup(async()=>[{address:'1.1.1.1',family:4},{address:'::1',family:6}]);
  await assert.rejects(new Promise((resolve,reject)=>mixed('mixed.example',{},(error,result)=>error?reject(error):resolve(result))),/保留地址/);
});
