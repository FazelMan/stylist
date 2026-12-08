import { fa } from '@stylist/i18n';

/**
 * Widget v2 (M2.7, ADR 0026) for any seller site. The seller pastes:
 *
 *   <script src="{API}/v1/public/widget/v2.js" async></script>
 *   <div data-stylist-product="{externalId|sku|productId}" data-stylist-key="pk_…"></div>
 *
 * (`data-stylist-widget` with `data-key` and `data-ref` is read too.)
 *
 * For each element the script asks the target endpoint (the browser adds Origin, which must be a
 * registered site) and shows «پرو مجازی» and «جدول سایز» only when available. Each opens our embed
 * page in an iframe overlay; no cookie or data of the host page is read.
 */
export function widgetV2Script(apiUrl: string, siteUrl: string): string {
  const api = JSON.stringify(new URL(apiUrl).origin);
  const site = JSON.stringify(new URL(siteUrl).origin);
  const labels = JSON.stringify({
    tryon: fa.integrations.widget.tryonButton,
    size: fa.integrations.widget.sizeButton,
    title: fa.tryon.title,
  });
  return `(function(){if(window.stylistWidget)return;var API=${api},SITE=${site},L=${labels};
// The API is where this script came from (the API itself, or the site's /v1 proxy).
try{var cs=document.currentScript;if(cs&&cs.src)API=new URL(cs.src).origin;}catch(e){}
function close(){var o=document.getElementById('stylist-w2');if(o&&o.parentNode)o.parentNode.removeChild(o);}
window.addEventListener('message',function(e){if(e.origin===SITE&&(e.data==='stylist-close'||e.data==='faic-tryon-close'))close();});
function open(kind,k,r){close();var o=document.createElement('div');o.id='stylist-w2';o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');
o.setAttribute('style','position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center');
var f=document.createElement('iframe');f.src=SITE+'/embed/'+kind+'/'+encodeURIComponent(k)+'/'+encodeURIComponent(r);f.title=L.title;
f.setAttribute('style','width:min(480px,100%);height:min(780px,100%);border:0;border-radius:12px;background:#fff');
o.appendChild(f);o.addEventListener('click',function(e){if(e.target===o)close();});
document.addEventListener('keydown',function q(e){if(e.key==='Escape'){close();document.removeEventListener('keydown',q);}});
document.body.appendChild(o);f.focus();}
function btn(text,fn){var b=document.createElement('button');b.type='button';b.textContent=text;
b.setAttribute('style','font:inherit;margin:4px;padding:8px 14px;border-radius:8px;border:1px solid #222;background:#fff;color:#222;cursor:pointer');
b.addEventListener('click',fn);return b;}
function mount(el){if(el.getAttribute('data-stylist-mounted'))return;el.setAttribute('data-stylist-mounted','1');
var k=el.getAttribute('data-stylist-key')||el.getAttribute('data-key')||'',r=el.getAttribute('data-stylist-product')||el.getAttribute('data-ref')||'';
if(!/^pk_[A-Za-z0-9_-]{10,60}$/.test(k)||!r||r.length>100)return;
fetch(API+'/v1/public/widget/v2/target?key='+encodeURIComponent(k)+'&ref='+encodeURIComponent(r),{credentials:'omit'})
.then(function(res){return res.ok?res.json():null;}).then(function(t){if(!t)return;el.setAttribute('dir','rtl');
if(t.tryOn)el.appendChild(btn(L.tryon,function(){open('tryon',k,r);}));
if(t.sizeChart)el.appendChild(btn(L.size,function(){open('size',k,r);}));}).catch(function(){});}
function scan(){var els=document.querySelectorAll('[data-stylist-product],[data-stylist-widget]');for(var i=0;i<els.length;i++)mount(els[i]);}
window.stylistWidget={scan:scan};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',scan);else scan();})();
`;
}
