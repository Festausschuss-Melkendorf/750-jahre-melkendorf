/* Dorfarchiv upload transport, adapted from the reviewed 002c-v2 prototype. */
(() => {
  'use strict';
  const STALL_MS = 45000, CONFIRM_MS = 60000;
  // Only explicit pre-storage rejections from the reviewed Worker are definitive.
  const rejected = new Map([
    [400, ['Ungültige Einreichungsnummer.']],
    [403, ['Origin not allowed', 'Bitte die Sicherheitsprüfung abschließen.', 'Sicherheitsprüfung fehlgeschlagen oder abgelaufen. Bitte erneut bestätigen.']],
    [503, ['Upload noch nicht freigeschaltet.']]
  ]);
  function send({endpoint,id,token,blob,onProgress,onPhase,signal}) {
    return new Promise(resolve => {
      let xhr, done=false, stall, confirmation, absolute, loaded=0;
      const finish = result => {
        if (done) return;
        done=true; clearTimeout(stall); clearTimeout(confirmation); clearTimeout(absolute);
        signal?.removeEventListener('abort',cancel); resolve(result);
      };
      const unclear = reason => {
        finish({kind:'unclear',reason});
        try { xhr?.abort(); } catch (_) {}
      };
      const cancel = () => unclear('aborted');
      const armStall = () => {clearTimeout(stall); stall=setTimeout(()=>unclear('stall'),STALL_MS);};
      if (signal?.aborted) {finish({kind:'local',reason:'aborted-before-send'});return;}
      try {
        xhr=new XMLHttpRequest(); xhr.open('POST',endpoint,true);
        xhr.setRequestHeader('Content-Type','application/zip');
        xhr.setRequestHeader('X-Archive-ID',id); xhr.setRequestHeader('X-Turnstile-Token',token);
      } catch (_) {finish({kind:'local',reason:'setup'});return;}
      xhr.upload.onprogress = e => {
        if (done) return;
        if (e.loaded>loaded) {loaded=e.loaded;armStall();}
        onProgress?.(e.lengthComputable && e.total>0 ? e.loaded/e.total : null);
      };
      xhr.upload.onload = () => {
        if (done) return;
        clearTimeout(stall); onPhase?.('confirming');
        confirmation=setTimeout(()=>unclear('confirmation-timeout'),CONFIRM_MS);
      };
      xhr.onerror=()=>finish({kind:'unclear',reason:'network'});
      xhr.onabort=()=>finish({kind:'unclear',reason:'aborted'});
      xhr.onload=()=>{
        let reply=null; try {reply=JSON.parse(xhr.responseText);} catch (_) {}
        const status=xhr.status;
        if (status===201 && reply?.ok===true && reply.reference===id) {finish({kind:'confirmed'});return;}
        if (rejected.get(status)?.includes(reply?.error)) {finish({kind:'rejected',status});return;}
        finish({kind:'unclear',reason:'http-'+status});
      };
      signal?.addEventListener('abort',cancel,{once:true});
      absolute=setTimeout(()=>unclear('absolute-timeout'),Math.min(1200000,Math.max(120000,60000+blob.size/(0.3e6/8)*1000)));
      armStall();
      try {xhr.send(blob);} catch (_) {unclear('send');}
    });
  }
  window.DATransport={send};
})();
