import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedTunnelAddress,parseTunnelAdapters,parseTunnelRoutes} from '../electron/system-tunnel.mjs';
import {validateHostRecords,guardedLookup} from '../electron/network-policy.mjs';

const adapter={index:41,description:'Meta Tunnel',up:true,addresses:['198.18.0.1'],localPrefixes:['198.18.0.1/30']};
const route={index:41,prefix:'0.0.0.0/0',metric:0,interfaceMetric:0};
const snapshot={adapters:[adapter],routes:[route,{index:6,prefix:'0.0.0.0/0',metric:1,interfaceMetric:30}]};
const alias=[{address:'198.18.2.122',family:4}];

test('fake DNS aliases require an active known tunnel owning the effective route',()=>{
  assert.equal(verifiedTunnelAddress(snapshot,alias[0].address),true);
  for(const changed of [
    {adapters:[],routes:[route]},
    {...snapshot,adapters:[{...adapter,up:false}]},
    {...snapshot,adapters:[{...adapter,description:'ordinary Ethernet'}]},
    {...snapshot,adapters:[{...adapter,addresses:['192.168.1.1']}]},
    {...snapshot,routes:[{...route,index:6}]},
    {...snapshot,routes:[route,{index:6,prefix:'198.18.2.0/24',metric:50,interfaceMetric:30}]},
    {...snapshot,routes:[route,{...route,index:6}]},
    {...snapshot,routes:[{...route,metric:null}]},
  ])assert.equal(verifiedTunnelAddress(changed,alias[0].address),false,JSON.stringify(changed));
  for(const ip of ['127.0.0.1','192.168.1.1','8.8.8.8','198.18.999.1','::1','198.18.0.1','198.18.0.2','198.18.0.3'])
    assert.equal(verifiedTunnelAddress(snapshot,ip),false);
});

test('Windows tunnel discovery joins OS interface index, description, live address and numeric routes',()=>{
  const routeText=`Interface List\n 41...........................Meta Tunnel\n  6...aa bb cc dd ee ff ......Intel Wi-Fi\nActive Routes:\n0.0.0.0 0.0.0.0 198.18.0.2 198.18.0.1 0\n0.0.0.0 0.0.0.0 192.168.1.1 192.168.1.10 20\n198.18.0.0 255.255.255.252 On-link 198.18.0.1 256\nPersistent Routes:\n0.0.0.0 0.0.0.0 192.168.1.1 1`;
  const interfaces={'代理隧道':[{address:'198.18.0.1',family:'IPv4',internal:false,cidr:'198.18.0.1/30'}]};
  for(const state of ['connected','已连接']){
    const adapters=parseTunnelAdapters(routeText,` 41 0 9000 ${state} 代理隧道`,interfaces);
    assert.equal(adapters.length,1);
    const routes=parseTunnelRoutes(routeText,adapters);
    assert.equal(routes.length,3);
    assert.equal(verifiedTunnelAddress({adapters,routes},'198.18.2.122'),true);
    assert.equal(verifiedTunnelAddress({adapters,routes},'198.18.0.2'),false);
  }
  assert.deepEqual(parseTunnelAdapters(routeText,'41 0 9000 connected different',interfaces),[]);
});

test('verified tunnels allow hostname aliases but never literal, mixed-private or unverified addresses',async()=>{
  const verifyTunnel=async records=>records.every(record=>verifiedTunnelAddress(snapshot,record.address));
  assert.equal(await validateHostRecords('files.example',alias,{verifyTunnel}),alias);
  for(const records of [alias,[...alias,{address:'127.0.0.1',family:4}],[]]){
    await assert.rejects(validateHostRecords('files.example',records,{verifyTunnel:async()=>false}),{code:'SOURCE_PRIVATE_ADDRESS'});
  }
  await assert.rejects(validateHostRecords('files.example',[...alias,{address:'127.0.0.1',family:4}],{verifyTunnel}),{code:'SOURCE_PRIVATE_ADDRESS'});
  await assert.rejects(validateHostRecords('198.18.2.122',alias,{verifyTunnel,allowProxyFakeIp:true}),{code:'SOURCE_PRIVATE_ADDRESS'});
  await assert.rejects(validateHostRecords('127.0.0.1',[{address:'127.0.0.1'}],{verifyTunnel,allowProxyFakeIp:true}),{code:'SOURCE_PRIVATE_ADDRESS'});
});

test('socket lookup rechecks tunnel ownership instead of trusting an earlier DNS preflight',async()=>{
  let active=true;
  const lookup=guardedLookup(async()=>alias,async()=>active);
  const connect=()=>new Promise((resolve,reject)=>lookup('files.example',{all:true},(error,result)=>error?reject(error):resolve(result)));
  assert.equal(await connect(),alias);
  active=false;
  await assert.rejects(connect(),{code:'SOURCE_PRIVATE_ADDRESS'});
});
