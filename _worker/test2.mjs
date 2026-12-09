// Local Node mock only. No real network calls or production data.
import worker from './worker.mjs';
import {crc32} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const O='https://750-jahre-melkendorf.de', REF='MEL-20261209-ABCDEF0123', TOK='x'.repeat(20), SECRET='synthetic-secret', DAV='https://dav.mock.invalid/upload/', MAX=40*1024*1024;
const env={TURNSTILE_SECRET:SECRET,DAV_DIR:DAV};
function zip(name='test.txt', content=Buffer.from('synthetisch')) {
  const nm=Buffer.from(name),crc=crc32(content),lh=Buffer.alloc(30),ch=Buffer.alloc(46),eo=Buffer.alloc(22);
  lh.writeUInt32LE(0x04034b50,0);lh.writeUInt16LE(20,4);lh.writeUInt32LE(crc,14);lh.writeUInt32LE(content.length,18);lh.writeUInt32LE(content.length,22);lh.writeUInt16LE(nm.length,26);
  const local=Buffer.concat([lh,nm,content]);ch.writeUInt32LE(0x02014b50,0);ch.writeUInt16LE(20,4);ch.writeUInt16LE(20,6);ch.writeUInt32LE(crc,16);ch.writeUInt32LE(content.length,20);ch.writeUInt32LE(content.length,24);ch.writeUInt16LE(nm.length,28);
  const central=Buffer.concat([ch,nm]);eo.writeUInt32LE(0x06054b50,0);eo.writeUInt16LE(1,8);eo.writeUInt16LE(1,10);eo.writeUInt32LE(central.length,12);eo.writeUInt32LE(local.length,16);return Buffer.concat([local,central,eo]);
}
const valid=zip(),big=zip('big.bin',Buffer.alloc(3*1024*1024,65));
const sha=b=>createHash('sha256').update(b).digest('hex');
let st;function reset(){st={site:[],dav:[],verified:{success:true,action:'dorfarchiv_upload',hostname:'750-jahre-melkendorf.de'},siteStatus:200,davStatus:201,used:new Set(),replay:false,throwDav:false,early:false};}
globalThis.fetch=async (url,init)=>{
  if(String(url)==='https://challenges.cloudflare.com/turnstile/v0/siteverify'){
    const token=init.body.get('response');st.site.push({secret:init.body.get('secret'),token});
    if(st.siteStatus!==200)return new Response('',{status:st.siteStatus});
    if(st.replay && st.used.has(token))return Response.json({success:false});st.used.add(token);return Response.json(st.verified);
  }
  assert.ok(String(url).startsWith(DAV),'Unexpected mock destination');
  const call={url:String(url),init,bytes:0,body:null,complete:false};st.dav.push(call);
  if(st.throwDav)throw new Error('mock DAV down');if(st.early)return new Response('',{status:st.davStatus});
  const chunks=[],reader=init.body.getReader();try{for(;;){const {done,value}=await reader.read();if(done)break;call.bytes+=value.byteLength;chunks.push(Buffer.from(value));}call.complete=true;call.body=Buffer.concat(chunks);return new Response('',{status:st.davStatus});}finally{reader.releaseLock();}
};
const stream=parts=>new ReadableStream({start(c){for(const p of parts)c.enqueue(new Uint8Array(p));c.close();}});
function split(buf,sizes){let n=0;const out=sizes.map(s=>{const b=buf.subarray(n,n+s);n+=s;return b;});if(n<buf.length)out.push(buf.subarray(n));return out;}
function req(o={}){const method=o.method||'POST';return new Request('https://worker.mock.invalid'+(o.path||'/api/upload'),{method,headers:{Origin:o.origin??O,'X-Archive-ID':o.ref??REF,'X-Turnstile-Token':o.tok??TOK,'Content-Type':o.ct??'application/zip',...o.h},body:method==='GET'||method==='OPTIONS'?null:o.parts?stream(o.parts):o.body??valid,duplex:'half'});}
const rows=[];async function t(id,name,expected,o={},setup=()=>{},extra=()=>{}){reset();try{setup();const r=await worker.fetch(req(o),o.env??env);assert.equal(r.status,expected);await extra(r);rows.push({id,name,expected,actual:r.status,result:'OK'});}catch(e){rows.push({id,name,expected,result:'FAIL',error:e.message});}}
const put=()=>st.dav.at(-1), noDav=()=>assert.equal(st.dav.length,0), noSite=()=>assert.equal(st.site.length,0), notStored=()=>assert.ok(!st.dav.some(d=>d.complete)), withinLimit=()=>assert.ok(st.dav.every(d=>d.bytes<=MAX));
await t('A01','valid ZIP and side effects',201,{},undefined,async r=>{assert.equal(st.dav.length,1);assert.equal(sha(put().body),sha(valid));assert.equal(put().init.method,'PUT');assert.equal(put().init.headers['If-None-Match'],'*');assert.equal(put().init.redirect,'manual');assert.ok(put().url.endsWith('Dorfarchiv_Melkendorf_'+REF+'.zip'));assert.ok(!JSON.stringify(put().init.headers).includes(SECRET)&&!JSON.stringify(put().init.headers).includes(TOK));assert.deepEqual(st.site,[{secret:SECRET,token:TOK}]);assert.deepEqual(await r.json(),{ok:true,reference:REF,message:'Beitrag sicher an HiDrive übermittelt.'});});
await t('A02','3 MiB ZIP',201,{parts:split(big,Array(40).fill(65536))},undefined,()=>assert.equal(sha(put().body),sha(big)));
await t('A03','response headers',201,{},undefined,r=>{assert.equal(r.headers.get('access-control-allow-origin'),O);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');});
for(const [id,sizes] of [['B01',[1,3]],['B02',[2,2]],['B03',[1,1,1,1]],['B04',[3,1]]])await t(id,'signature chunks '+sizes.join('+'),201,{parts:split(valid,sizes)},undefined,()=>assert.equal(sha(put().body),sha(valid)));
await t('B05','invalid signature across chunks',415,{parts:split(Buffer.from('PK\x03\x05AAAA'),[2,2])},undefined,()=>{notStored();assert.equal(put()?.bytes,0);});
const garbage=Buffer.alloc(1000,7);garbage.set([80,75,3,4]);
for(const [id,name,body] of [['C01','non ZIP',Buffer.alloc(100,65)],['C02','1 byte',Buffer.from([65])],['C03','3 bytes',Buffer.from([1,2,3])],['C04','signature only',Buffer.from([80,75,3,4])],['C05','signature plus garbage',garbage],['C06','truncated ZIP',valid.subarray(0,valid.length-30)],['C07','empty',Buffer.alloc(0)]])await t(id,name,415,{body},undefined,notStored);
await t('D01','declared length exceeds max',413,{h:{'Content-Length':String(MAX+1)}},undefined,()=>{noSite();noDav();});
const block=Buffer.alloc(1024*1024);block.set([80,75,3,4]);const large=Array(42).fill(block);
await t('D02','stream exceeds max',413,{parts:large},undefined,()=>{withinLimit();notStored();assert.equal(put().bytes,MAX);});
await t('D03','lying content length',413,{parts:large,h:{'Content-Length':'1000'}},undefined,()=>{withinLimit();notStored();});
await t('E01','wrong origin',403,{origin:'https://evil.example'},undefined,r=>{noSite();noDav();assert.equal(r.headers.get('access-control-allow-origin'),null);});
await t('E02','missing origin',403,{origin:''},undefined,noDav);
await t('E03','missing Turnstile secret',503,{env:{DAV_DIR:DAV}},undefined,()=>{noDav();noSite();});
await t('E04','short token',403,{tok:'abc'},undefined,noSite);
await t('E05','failed verification',403,{},()=>{st.verified={success:false};},noDav);
await t('E06','wrong action',403,{},()=>{st.verified.action='x';},noDav);
await t('E07','wrong hostname',403,{},()=>{st.verified.hostname='evil.example';},noDav);
await t('E08','Siteverify 500',502,{},()=>{st.siteStatus=500;},noDav);
await t('E09','replay mock',201,{},()=>{st.replay=true;},async()=>{const r=await worker.fetch(req(),env);assert.equal(r.status,403);assert.equal(st.dav.length,1);});
await t('F01','wrong method',405,{method:'GET'});
await t('F02','wrong content type',415,{ct:'text/plain'},undefined,noSite);
await t('F03','invalid reference',400,{ref:'../x'});
await t('F04','lowercase reference',400,{ref:'MEL-20261209-abcdef0123'});
await t('F05','preflight',204,{method:'OPTIONS'},undefined,r=>assert.equal(r.headers.get('access-control-allow-methods'),'POST, OPTIONS'));
await t('G01','DAV 412',409,{},()=>{st.davStatus=412;});
await t('G02','DAV 409',409,{},()=>{st.davStatus=409;});
await t('G03','DAV 403',502,{},()=>{st.davStatus=403;});
await t('G04','DAV unavailable',502,{},()=>{st.throwDav=true;});
await t('E10','missing DAV_DIR',503,{env:{TURNSTILE_SECRET:SECRET}},undefined,()=>{noSite();noDav();});
// Extra regression tests beyond the 37 requested cases.
await t('X01','invalid DAV_DIR',503,{env:{...env,DAV_DIR:'http://dav.mock.invalid/upload/'}},undefined,()=>{noSite();noDav();});
await t('X02','early provider 201 before complete stream',502,{},()=>{st.early=true;},()=>assert.equal(put().complete,false));
const commented=Buffer.concat([valid,Buffer.from('comment')]);commented.writeUInt16LE(7,valid.length-2);await t('X03','valid EOCD comment',201,{body:commented},undefined,()=>assert.equal(sha(put().body),sha(commented)));
const badEnd=Buffer.from(valid);badEnd.writeUInt32LE(0,badEnd.length-6);await t('X04','inconsistent central directory offset',415,{body:badEnd},undefined,notStored);
await t('X05','zero Content-Length',415,{h:{'Content-Length':'0'}},undefined,()=>{noSite();noDav();});
await t('X06','Siteverify null response',403,{},()=>{st.verified=null;},noDav);
console.table(rows);const bad=rows.filter(r=>r.result!=='OK');console.log(`${rows.length-bad.length}/${rows.length} passed (mock only)`);if(bad.length)process.exitCode=1;
