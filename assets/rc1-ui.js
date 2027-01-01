/* Shared navigation and FAQ bridge: only existing page dialogs are opened. */
(()=>{'use strict';
const root=document.documentElement,header=document.querySelector('.site-header');
if(header){const resize=()=>root.style.setProperty('--rc1-header',Math.ceil(header.getBoundingClientRect().height)+'px');resize();if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(header);else window.addEventListener('resize',resize);}
const oldButton=document.querySelector('.site-header .nav-toggle'),oldNav=document.querySelector('.site-header .main-nav');
if(oldButton&&oldNav){
 const b=oldButton.cloneNode(true),n=oldNav.cloneNode(true);n.classList.remove('open');b.setAttribute('aria-expanded','false');oldButton.replaceWith(b);oldNav.replaceWith(n);
 function closeGroups(except){n.querySelectorAll('details[open]').forEach(x=>{if(x!==except)x.open=false;});}
 function close(focus=false){n.scrollTop=0;n.classList.remove('open');b.setAttribute('aria-expanded','false');closeGroups();if(focus)b.focus();}
 b.addEventListener('click',e=>{e.stopPropagation();if(n.classList.contains('open'))close();else{n.scrollTop=0;n.classList.add('open');b.setAttribute('aria-expanded','true');}});
 n.querySelectorAll('details').forEach(g=>{const summary=g.querySelector('summary');summary.addEventListener('click',e=>{e.preventDefault();const open=!g.open;closeGroups(g);g.open=open;summary.setAttribute('aria-expanded',String(open));});g.addEventListener('toggle',()=>summary.setAttribute('aria-expanded',String(g.open)));});
 n.addEventListener('click',e=>{const link=e.target.closest('a[href]');if(link){close();/* Native link navigation only. */}});
 document.addEventListener('click',e=>{if(!header.contains(e.target))close();});
 document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(document.querySelector('dialog[open]'))return;const group=n.querySelector('details[open]');if(group){e.stopImmediatePropagation();group.open=false;group.querySelector('summary').focus();}else if(n.classList.contains('open')){e.stopImmediatePropagation();close(true);}},true);
 const mq=matchMedia('(max-width:1020px)');mq.addEventListener?.('change',()=>close());
}
function openFAQ(opener,query=''){
 // Page-specific inline button opens its existing dialog, otherwise open existing assistant launcher.
 const inline=document.querySelector('#market-faq-inline,#helper-faq-inline');
 const launcher=inline||document.querySelector('.mf-launcher');
 if(!launcher)return false;
 launcher.click();
 const d=document.querySelector('#market-faq-dialog[open],#helper-faq-dialog[open],#mf-panel[open]');
 if(!d)return false;
 if(opener){opener.setAttribute('aria-expanded','true');d.addEventListener('close',()=>{opener.setAttribute('aria-expanded','false');opener.focus({preventScroll:true});},{once:true});}
 if(query){const input=d.querySelector('input[type=search]');if(input){input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));}}
 return true;
}
window.rc2OpenFAQ=openFAQ;
const hero=document.querySelector('.rc3-hero-word');if(hero){requestAnimationFrame(()=>requestAnimationFrame(()=>hero.classList.add('rc3-fill')));window.addEventListener('pageshow',e=>{if(e.persisted){hero.classList.remove('rc3-fill');requestAnimationFrame(()=>requestAnimationFrame(()=>hero.classList.add('rc3-fill')));}});}
document.querySelectorAll('[data-rc2-faq],.rc2-footer-faq').forEach(b=>{b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-expanded','false');b.addEventListener('click',()=>openFAQ(b));});
// Existing footer FAQ link is also available on the static Connect preview.
})();
