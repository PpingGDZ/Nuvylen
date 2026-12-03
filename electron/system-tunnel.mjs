import {execFile} from 'node:child_process';
import net from 'node:net';
import os from 'node:os';

export const fakeIpAddress=value=>net.isIP(value)===4&&/^198\.(?:18|19)\./.test(value);
const tunnelDescription=/^(?:Meta Tunnel|Mihomo|Clash|sing[- ]?box|sing[- ]?tun|Wintun)(?:$|[\s(])/i;
const number=value=>Number.isSafeInteger(value)&&value>=0;
function ipv4(value){
  if(net.isIP(value)!==4)return null;
  return value.split('.').reduce((result,part)=>(result*256+Number(part))>>>0,0);
}
function prefixLength(prefix,address){
  const parts=String(prefix).split('/');
  if(parts.length!==2||!/^\d+$/.test(parts[1]))return -1;
  const bits=Number(parts[1]),base=ipv4(parts[0]),ip=ipv4(address);
  if(bits<0||bits>32||base===null||ip===null)return -1;
  const mask=bits===0?0:(0xffffffff<<(32-bits))>>>0;
  return (base&mask)===(ip&mask)?bits:-1;
}

// Trust the OS-selected route, not a website's DNS answer or an interface name.
// A more specific LAN route, an ambiguous route or a missing adapter fails closed.
export function verifiedTunnelAddress(snapshot,address){
  if(!fakeIpAddress(address)||!Array.isArray(snapshot?.adapters)||!Array.isArray(snapshot?.routes))return false;
  const routes=snapshot.routes.flatMap(route=>{
    const bits=prefixLength(route.prefix,address);
    if(bits<0||!number(route.index)||!number(route.metric)||!number(route.interfaceMetric))return [];
    return [{...route,bits,cost:route.metric+route.interfaceMetric}];
  }).sort((a,b)=>b.bits-a.bits||a.cost-b.cost);
  if(!routes.length)return false;
  const best=routes.filter(route=>route.bits===routes[0].bits&&route.cost===routes[0].cost);
  return best.every(route=>snapshot.adapters.some(adapter=>
    adapter.index===route.index&&adapter.up===true&&tunnelDescription.test(adapter.description)&&
    Array.isArray(adapter.addresses)&&adapter.addresses.some(fakeIpAddress)&&
    !adapter.addresses.includes(address)&&
    !(adapter.localPrefixes||[]).some(prefix=>prefixLength(prefix,address)>=0)));
}

// Read-only and static: no shell, URLs, credentials or hostnames. These small
// native utilities avoid launching PowerShell/WMI in the download hot path.
function run(executable,args,timeout=5000){
  return new Promise(resolve=>execFile(executable,args,
    {windowsHide:true,timeout,maxBuffer:1024*1024,encoding:'buffer'},(error,stdout)=>resolve(error?null:stdout)));
}
let cached,pending,checkedAt=0;
export function parseTunnelAdapters(routeText,interfaceText,interfaces){
  const descriptions=new Map();
  for(const line of String(routeText).split(/\r?\n/)){
    const match=line.match(/^\s*(\d+)\.{2,}(.*)$/);
    if(!match)continue;
    const description=match[2].split(/\.{2,}\s*/).at(-1).trim();
    if(tunnelDescription.test(description))descriptions.set(Number(match[1]),description);
  }
  const adapters=[];
  for(const line of String(interfaceText).split(/\r?\n/)){
    const match=line.match(/^\s*(\d+)\s+\d+\s+\d+\s+\S+\s+(.+?)\s*$/);
    if(!match||!descriptions.has(Number(match[1])))continue;
    const local=(interfaces[match[2]]||[]).filter(item=>item.family==='IPv4'&&!item.internal);
    if(!local.some(item=>fakeIpAddress(item.address))||local.some(item=>!item.cidr))continue;
    adapters.push({index:Number(match[1]),description:descriptions.get(Number(match[1])),up:true,
      addresses:local.map(item=>item.address),localPrefixes:local.map(item=>item.cidr)});
  }
  return adapters;
}
export function parseTunnelRoutes(text,adapters){
  const routes=[];
  for(const line of String(text||'').split(/\r?\n/)){
    const match=line.match(/^\s*(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+\S+\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/);
    if(!match)continue;
    const mask=ipv4(match[2]);
    if(mask===null)continue;
    const bits=mask.toString(2).replace(/0+$/,'').length;
    if((bits===0?0:(0xffffffff<<(32-bits))>>>0)!==mask)continue;
    const adapter=adapters.find(entry=>entry.addresses.includes(match[3]));
    routes.push({index:adapter?.index||0,prefix:`${match[1]}/${bits}`,metric:Number(match[4]),interfaceMetric:0});
  }
  return routes;
}
export async function systemTunnelSnapshot(){
  const liveAddresses=Object.values(os.networkInterfaces()).flat().filter(Boolean).map(item=>item.address);
  if(process.platform!=='win32'||!liveAddresses.some(fakeIpAddress)){cached=null;return null;}
  if(cached&&Date.now()-checkedAt<1000)return cached;
  if(pending)return pending;
  const system32=`${process.env.SystemRoot||'C:\\Windows'}\\System32`;
  pending=(async()=>{
    const [routeBuffer,interfaceBuffer]=await Promise.all([
      run(`${system32}\\route.exe`,['print','-4']),run(`${system32}\\netsh.exe`,['interface','ipv4','show','interfaces']),
    ]);
    if(!routeBuffer||!interfaceBuffer)return null;
    const text=routeBuffer.toString('utf8'),interfaces=os.networkInterfaces();
    let adapters=[];
    // Match decoded names to real OS interface names, never to untrusted DNS.
    // The ASCII-only numeric route columns are independent of UI language.
    for(const encoding of ['utf-8','gb18030','windows-1252']){
      const parsed=parseTunnelAdapters(text,new TextDecoder(encoding).decode(interfaceBuffer),interfaces);
      if(parsed.length>adapters.length)adapters=parsed;
    }
    return {adapters,routes:parseTunnelRoutes(text,adapters)};
  })().then(value=>{cached=value;checkedAt=Date.now();return value;}).finally(()=>{pending=null;});
  return pending;
}
export async function verifiedSystemTunnel(records){
  const aliases=records.filter(record=>fakeIpAddress(record.address));
  if(!aliases.length)return false;
  const snapshot=await systemTunnelSnapshot();
  return aliases.every(record=>verifiedTunnelAddress(snapshot,record.address));
}
