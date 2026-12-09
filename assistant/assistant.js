/* Festassistent: ausschließlich lokale FAQ-Suche; öffentliche, nicht freigegebene Entwürfe. */
(() => {
  'use strict';
  const MAIL='info@melkendorf-feiert.de', URL='/assistant/faq.json';
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const button=(text,action,cls='mf-btn')=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',action);return b;};
  const norm=s=>String(s).toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
  const stop=new Set('der die das den dem des ein eine einen einem einer und oder ich wir sie es ist sind gibt zu im in am an auf bei mit von fuer wie wo wann was wer kein keine keinen nicht nie ohne kann darf muss soll mein meine noch auch nur mal bitte dann denn dass ob'.split(' '));
  const tokens=s=>norm(s).split(' ').filter(w=>w&&!stop.has(w));
  const generic=new Set(['fest','feste','melkendorf','jubilaeum']);
  const neg=/\b(kein|keine|keinen|nicht|nie|ohne|nirgends)\b/;
  const pii=s=>/[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?\d[\d\s/().-]{7,}\d)/.test(s.replace(/\b\d{1,2}\.\d{1,2}\.\d{4}\b/g,''));
  function similarity(a,b){
    if(a===b)return 1;const min=Math.min(a.length,b.length),max=Math.max(a.length,b.length);if(min>=5&&min/max>=.7&&(a.startsWith(b)||b.startsWith(a)))return .85;
    const limit=a.length>=8?2:a.length>=4?1:0;if(!limit||Math.abs(a.length-b.length)>limit)return 0;
    let p=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c;}return p[b.length]<=limit?.9-.1*p[b.length]:0;
  }
  function score(q,item){const words=[...new Set([item.question,...item.aliases].flatMap(tokens))];let weight=0,sum=0,hits=0;for(const t of q){const best=Math.max(0,...words.map(w=>similarity(t,w)));if(!best&&t.length<=3)continue;const w=generic.has(t)?.3:1;weight+=w;sum+=best*w;if(best)hits++;}return weight&&hits?sum/weight*.8+Math.min(1,hits/Math.max(1,Math.min(words.length,q.length+2)))*.2:0;}
  const linkSet=new Set(['/#programm','/#besucherinfos','/#downloads','/#kontakt','/dorfarchiv.html','/dorfarchiv.html#einreichen']);
  let data=null,loading=null;
  const launcher=button('Fragen? · Entwurf',open,'mf-launcher');launcher.setAttribute('aria-haspopup','dialog');launcher.setAttribute('aria-controls','mf-panel');launcher.setAttribute('aria-expanded','false');
  const panel=el('dialog','mf-panel');panel.id='mf-panel';panel.setAttribute('aria-labelledby','mf-title');
  const title=el('h2','mf-title','Fragen zum Fest');title.id='mf-title';title.tabIndex=-1;
  const head=el('div','mf-head');const close=button('✕',()=>panel.close(),'mf-close');close.setAttribute('aria-label','Schließen');head.append(title,close);
  const notice=el('p','mf-draft','ENTWURF · Diese Antworten sind vorläufig und werden noch vom Festausschuss geprüft. Bitte verlassen Sie sich bei Ihrer Planung nicht auf ungeprüfte Angaben.');
  const note=el('p','mf-note','Lokale FAQ-Suche, keine KI. Ihre Fragen werden nicht gespeichert oder versendet. Bitte keine persönlichen Daten eingeben.');
  const topics=el('div','mf-topics');const form=el('form','mf-form');form.setAttribute('role','search');
  const label=el('label','mf-sr','Ihre Frage');label.htmlFor='mf-query';const input=el('input');input.id='mf-query';input.type='search';input.maxLength=200;input.autocomplete='off';input.placeholder='Frage eingeben';const submit=el('button','mf-btn mf-primary','Suchen');submit.type='submit';form.append(label,input,submit);
  const output=el('div','mf-output');output.setAttribute('aria-live','polite');
  panel.append(head,notice,note,topics,form,output);
  function contact(){const p=el('p','mf-note','Weitere Fragen? ');const a=el('a',null,MAIL);a.href='mailto:'+MAIL;const b=el('a',null,'Kontaktformular');b.href='/#kontakt';p.append(a,document.createTextNode(' oder '),b);return p;}
  function none(message){output.replaceChildren(el('p',null,message),contact());}
  function show(item){const card=el('div','mf-answer');card.append(el('p','mf-tag',item.approvalStatus==='entwurf'?'ENTWURF · Noch nicht inhaltlich freigegeben':'Information'),el('h3',null,item.question),el('p',null,item.answer),el('p','mf-note','Stand: 09.12.2026'));if(linkSet.has(item.link)){const a=el('a',null,'Mehr dazu auf der Website');a.href=item.link;card.append(a);}output.replaceChildren(card,contact());}
  function choices(items,message){const list=el('div','mf-choices');for(const i of items)list.append(button(i.question+(i.approvalStatus==='entwurf'?' · Entwurf':''),()=>show(i)));output.replaceChildren(el('p',null,message),list,contact());}
  function ask(){const q=input.value.trim().slice(0,200);if(!q){none('Bitte geben Sie eine Frage ein oder wählen Sie ein Thema.');return;}if(pii(q)){input.value='';none('Bitte geben Sie keine persönlichen Daten ein. Ihre Eingabe wurde nicht gespeichert oder versendet.');return;}if(!data){none('Die Fragen konnten noch nicht geladen werden.');return;}
    const ranking=data.items.map(i=>({i,s:score(tokens(q),i)})).filter(x=>x.s>=.6).sort((a,b)=>b.s-a.s);if(!ranking.length){none('Dazu liegt hier keine passende Antwort vor.');return;}
    if(neg.test(norm(q))||ranking[1]&&ranking[0].s-ranking[1].s<.15){choices(ranking.slice(0,3).map(x=>x.i),'Meinen Sie eines dieser Themen?');}else show(ranking[0].i);
  }
  form.addEventListener('submit',e=>{e.preventDefault();ask();});
  async function load(){if(data)return;if(loading)return loading;loading=(async()=>{try{const r=await fetch(URL,{credentials:'omit',cache:'no-cache'});if(!r.ok)throw Error('FAQ unavailable');const j=await r.json();if(!Array.isArray(j.items)||!Array.isArray(j.topics))throw Error('FAQ format');j.items=j.items.filter(i=>i&&typeof i.question==='string'&&typeof i.answer==='string'&&Array.isArray(i.aliases)&&i.aliases.every(a=>typeof a==='string')&&['entwurf','freigegeben','offen-bekannt'].includes(i.approvalStatus));data=j;topics.replaceChildren();for(const [id,label] of j.topics)topics.append(button(label,()=>choices(data.items.filter(i=>i.topic===id),'Welche Frage interessiert Sie?')));none('Wählen Sie ein Thema oder stellen Sie eine Frage.');}catch{data=null;none('Die Fragen konnten gerade nicht geladen werden.');}finally{loading=null;}})();return loading;}
  function open(){if(panel.open)return;panel.showModal();launcher.setAttribute('aria-expanded','true');title.focus();if(!data)none('Fragen werden geladen …');load();}
  panel.addEventListener('close',()=>{launcher.setAttribute('aria-expanded','false');input.value='';if(data)none('Wählen Sie ein Thema oder stellen Sie eine Frage.');launcher.focus({preventScroll:true});});
  function avoid(){const r=launcher.getBoundingClientRect();const blocked=[...document.querySelectorAll('#createArchiveBundle,#manualArchive,#archiveTurnstile,#contactForm button[type="submit"],#travel-map-panel button,#travel-map-panel a')].some(n=>{if(!n.getClientRects().length)return false;const b=n.getBoundingClientRect();return b.width&&b.height&&b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top;});const a=document.activeElement,typing=window.innerWidth<=600&&a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&!panel.contains(a);launcher.classList.toggle('mf-away',!panel.open&&(blocked||typing));}
  function start(){if(typeof panel.showModal!=='function')return;document.body.append(launcher,panel);for(const evt of ['scroll','resize','focusin','focusout'])window.addEventListener(evt,avoid,{passive:true});avoid();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
