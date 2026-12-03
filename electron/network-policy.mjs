import dns from 'node:dns/promises';
import net from 'node:net';
import {fakeIpAddress,verifiedSystemTunnel} from './system-tunnel.mjs';

export function publicAddress(value){
  const ip=String(value).toLowerCase();
  if(net.isIP(ip)===4){
    const [a,b,c]=ip.split('.').map(Number);
    return !(a===0||a===10||a===127||a===169&&b===254||a===172&&b>=16&&b<=31||
      a===192&&(b===168||b===0&&(c===0||c===2))||a===100&&b>=64&&b<=127||
      a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113||a>=224);
  }
  if(net.isIP(ip)!==6)return false;
  // Mapped addresses must be evaluated as IPv4, never treated as global IPv6.
  if(ip.startsWith('::ffff:')){
    const tail=ip.slice(7);
    if(net.isIP(tail)===4)return publicAddress(tail);
    const parts=tail.split(':');
    if(parts.length===2){const hi=parseInt(parts[0],16),lo=parseInt(parts[1],16);return publicAddress(`${hi>>8}.${hi&255}.${lo>>8}.${lo&255}`);}
    return false;
  }
  const halves=ip.split('::'),left=halves[0].split(':').filter(Boolean),right=(halves[1]||'').split(':').filter(Boolean);
  const words=[...left,...Array(8-left.length-right.length).fill('0'),...right].map(word=>parseInt(word,16));
  return (words[0]&0xe000)===0x2000&&
    !(words[0]===0x2001&&(words[1]<0x200||words[1]===0xdb8))&&
    words[0]!==0x2002&&(words[0]&0xfff0)!==0x3ff0;
}

export function assertPublicRecords(records,{allowProxyFakeIp=false}={}){
  // Clash-style DNS may return benchmark-range aliases. Only an explicitly
  // selected proxy may interpret those aliases; direct sockets never use them.
  if(!records.length||records.some(record=>!publicAddress(record.address)&&!(allowProxyFakeIp&&fakeIpAddress(record.address))))
    throw Object.assign(new Error('此链接指向本机、局域网或保留地址。如为你的自有资源，请在网络设置中允许局域网资源。'),{code:'SOURCE_PRIVATE_ADDRESS'});
  return records;
}

export async function validateHostRecords(hostname,records,{allowProxyFakeIp=false,verifyTunnel=verifiedSystemTunnel}={}){
  // Literal benchmark IPs never acquire proxy/tunnel privileges. Only a DNS
  // alias for a hostname can be interpreted by the trusted local transport.
  const hostnameAlias=!net.isIP(hostname.replace(/^\[|\]$/g,''));
  if(!hostnameAlias)return assertPublicRecords(records);
  const hasFake=records.some(record=>fakeIpAddress(record.address));
  const trustedAlias=hasFake&&(allowProxyFakeIp||await verifyTunnel(records));
  return assertPublicRecords(records,{allowProxyFakeIp:trustedAlias});
}

// Validate the addresses returned to the socket itself. A separate preflight
// lookup alone cannot prevent a hostname changing to loopback before connect.
export function guardedLookup(resolve=(host,options)=>dns.lookup(host,options),verifyTunnel=verifiedSystemTunnel){
  return (hostname,options,callback)=>{
    const opts=typeof options==='number'?{family:options}:options||{};
    Promise.resolve().then(()=>resolve(hostname,{...opts,all:true})).then(records=>validateHostRecords(hostname,records,{verifyTunnel}))
      .then(records=>opts.all?callback(null,records):callback(null,records[0].address,records[0].family),callback);
  };
}
