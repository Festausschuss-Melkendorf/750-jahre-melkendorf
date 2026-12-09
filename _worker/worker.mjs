// Reviewed staging source. Never deploy without separate configuration and provider tests.
const ORIGINS = new Set(['https://750-jahre-melkendorf.de', 'https://www.750-jahre-melkendorf.de']);
const HOSTS = new Set(['750-jahre-melkendorf.de', 'www.750-jahre-melkendorf.de']);
const MAX = 40 * 1024 * 1024, TAIL = 22 + 65535;
const headers = origin => ({...(ORIGINS.has(origin) ? {'Access-Control-Allow-Origin': origin} : {}), 'Vary':'Origin', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Content-Type':'application/json; charset=utf-8'});
const reply = (origin,status,payload) => new Response(JSON.stringify(payload), {status,headers:headers(origin)});
function davDirectory(value) {
  if (typeof value !== 'string' || !value) return null;
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && u.pathname.endsWith('/') ? u.href : null; }
  catch { return null; }
}
// ZIP plausibility only: local-file signature and consistent single-disk EOCD.
// Does not decompress, check CRCs, inspect entries, or guarantee absence of malicious files.
function validEnd(tail, received) {
  const view = new DataView(tail.buffer,tail.byteOffset,tail.byteLength);
  for (let p = tail.length - 22; p >= 0; p--) {
    if (view.getUint32(p,true) !== 0x06054b50 || p+22+view.getUint16(p+20,true) !== tail.length) continue;
    const disk=view.getUint16(p+4,true), cdDisk=view.getUint16(p+6,true), onDisk=view.getUint16(p+8,true), entries=view.getUint16(p+10,true);
    const size=view.getUint32(p+12,true), offset=view.getUint32(p+16,true), end=received-tail.length+p;
    if (disk===0 && cdDisk===0 && entries>0 && entries!==65535 && onDisk===entries && offset>=30 && size>=46*entries && offset+size===end) return true;
  }
  return false;
}
export default {async fetch(request,env) {
  const url = new URL(request.url), origin = request.headers.get('Origin') || '';
  const dav = davDirectory(env.DAV_DIR);
  if (request.method==='GET' && url.pathname==='/') return reply('',200,{service:'750 Jahre Melkendorf – Dorfarchiv',uploadReady:Boolean(env.TURNSTILE_SECRET && dav),message:'Nur das Dorfarchiv-Formular darf nach erfolgreicher Sicherheitsprüfung Dateien einreichen.'});
  if (url.pathname!=='/api/upload') return reply('',404,{error:'Not found'});
  if (!ORIGINS.has(origin)) return reply('',403,{error:'Origin not allowed'});
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers(origin),'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Archive-ID, X-Turnstile-Token','Access-Control-Max-Age':'600'}});
  if (request.method!=='POST') return reply(origin,405,{error:'Method not allowed'});
  if (!env.TURNSTILE_SECRET || !dav) return reply(origin,503,{error:'Upload noch nicht freigeschaltet.'});
  const ref=request.headers.get('X-Archive-ID')||'', token=request.headers.get('X-Turnstile-Token')||'';
  const type=(request.headers.get('Content-Type')||'').split(';')[0].toLowerCase().trim(), len=request.headers.get('Content-Length');
  if (!/^MEL-\d{8}-[0-9A-F]{10}$/.test(ref)) return reply(origin,400,{error:'Ungültige Einreichungsnummer.'});
  if (type!=='application/zip' || !request.body || len==='0') return reply(origin,415,{error:'Bitte ein ZIP-Archiv übermitteln.'});
  if (len!==null && (!/^\d+$/.test(len) || Number(len)>MAX)) return reply(origin,413,{error:'Die Einreichung darf höchstens 40 MB groß sein. Bitte nutze den manuellen Upload.'});
  if (token.length<10 || token.length>2048) return reply(origin,403,{error:'Bitte die Sicherheitsprüfung abschließen.'});
  let verified;
  try {
    const challenge=new FormData(); challenge.append('secret',env.TURNSTILE_SECRET); challenge.append('response',token);
    const ip=request.headers.get('CF-Connecting-IP'); if(ip) challenge.append('remoteip',ip);
    const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:challenge});
    if(!r.ok) return reply(origin,502,{error:'Sicherheitsprüfung momentan nicht erreichbar.'});
    verified=await r.json();
  } catch { return reply(origin,502,{error:'Sicherheitsprüfung momentan nicht erreichbar.'}); }
  if (!verified || verified.success!==true || verified.action!=='dorfarchiv_upload' || !HOSTS.has(verified.hostname)) return reply(origin,403,{error:'Sicherheitsprüfung fehlgeschlagen oder abgelaufen. Bitte erneut bestätigen.'});
  let received=0, prefix=[], tail=new Uint8Array(0), checked=false, complete=false, fault=0;
  function fail(code){fault=code;throw new Error('Rejected upload stream');}
  const guarded=request.body.pipeThrough(new TransformStream({
    transform(chunk,controller){
      received+=chunk.byteLength; if(received>MAX) fail(413);
      // Hold at most four prefix bytes until the signature is known.
      if(!checked){
        let n=0; while(prefix.length<4 && n<chunk.byteLength) prefix.push(chunk[n++]);
        if(prefix.length<4) return;
        if(prefix[0]!==80 || prefix[1]!==75 || prefix[2]!==3 || prefix[3]!==4) fail(415);
        checked=true; chunk=chunk.subarray(n);
        const first=new Uint8Array(prefix); tail=first; controller.enqueue(first);
      }
      if(chunk.byteLength>=TAIL) tail=chunk.slice(-TAIL);
      else {const keep=Math.min(tail.length,TAIL-chunk.byteLength), next=new Uint8Array(keep+chunk.byteLength); next.set(tail.subarray(tail.length-keep)); next.set(chunk,keep); tail=next;}
      if(chunk.byteLength) controller.enqueue(chunk);
    },
    flush(){if(!checked || received<22 || !validEnd(tail,received)) fail(415); complete=true;}
  }));
  const abort=new AbortController();
  const rejected=()=>reply(origin,fault,{error:fault===413?'Die Einreichung darf höchstens 40 MB groß sein.':'Das ZIP-Archiv ist ungültig oder unvollständig.'});
  let uploaded;
  try {
    uploaded=await fetch(dav+encodeURIComponent(`Dorfarchiv_Melkendorf_${ref}.zip`),{method:'PUT',headers:{'Content-Type':'application/zip','X-Requested-With':'XMLHttpRequest','If-None-Match':'*'},body:guarded,redirect:'manual',signal:abort.signal});
  } catch { abort.abort(); return fault?rejected():reply(origin,502,{error:'Verbindung zu HiDrive fehlgeschlagen. Bitte manuellen Upload nutzen.'}); }
  if(fault){abort.abort();return rejected();}
  if(!complete) abort.abort();
  if(uploaded.status===201 && complete) return reply(origin,201,{ok:true,reference:ref,message:'Beitrag sicher an HiDrive übermittelt.'});
  if(uploaded.status===412 || uploaded.status===409) return reply(origin,409,{error:'Diese Einreichungsnummer ist bereits vergeben. Bitte den Beitrag neu vorbereiten.'});
  return reply(origin,502,{error:'HiDrive hat den Upload nicht bestätigt. Bitte den manuellen Upload nutzen.'});
}};
