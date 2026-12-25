// Existing indexed title search, debounced to avoid a request for every keypress.
export function rankSuggestions(items,query){
 const norm=v=>String(v||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const q=norm(query);const rank=r=>{const t=norm(r.title);return t===q?0:t.startsWith(q)?1:2};
 return items.map((r,i)=>({r,i})).sort((a,b)=>rank(a.r)-rank(b.r)||a.i-b.i).slice(0,7).map(x=>x.r);
}
export function installSuggestions(form,el,api,pageFor,kindLabel,pic){
 const input=form.elements.q,box=el('div',{class:'suggestions',id:'search-suggestions',role:'listbox','aria-label':'Title suggestions',hidden:''});
 form.append(box);input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls',box.id);
 let timer=null,controller=null,version=0,active=-1,links=[],cached=new Map();
 function close(){clearTimeout(timer);controller?.abort();++version;active=-1;links=[];box.hidden=true;box.replaceChildren();input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant')}
 function select(i){active=i;links.forEach((a,j)=>a.setAttribute('aria-selected',String(i===j)));if(i>=0){input.setAttribute('aria-activedescendant',links[i].id);links[i].scrollIntoView({block:'nearest'})}else input.removeAttribute('aria-activedescendant')}
 function show(rows){links=rows.map((r,i)=>{const p=pic(r.meta?.poster,'w92');return el('a',{href:pageFor(r),id:'suggestion-'+i,role:'option','aria-selected':'false',tabindex:'-1'},p?el('img',{src:p,alt:'',loading:'lazy'}):el('span',{class:'suggestion-placeholder','aria-hidden':'true'}),el('span',{},el('strong',{},r.title),el('small',{},[r.year,kindLabel(r)].filter(Boolean).join(' · '))))});box.replaceChildren(...links);box.hidden=!links.length;input.setAttribute('aria-expanded',String(!!links.length))}
 function request(){close();let q=input.value.trim();if(q.length<3||!/[\p{L}\p{N}]/u.test(q))return;let v=version;
 timer=setTimeout(async()=>{if(v!==version)return;try{const key=q.toLowerCase();if(cached.has(key)){show(cached.get(key));return}controller=new AbortController();const d=await api('titles?'+new URLSearchParams({q,sort:'popular'}),{signal:controller.signal});if(v!==version||document.activeElement!==input)return;const rows=rankSuggestions(d.items||[],q);if(cached.size>=20)cached.delete(cached.keys().next().value);cached.set(key,rows);show(rows)}catch(e){if(v===version)close()}},300)}
 input.addEventListener('input',request);input.addEventListener('focus',request);input.addEventListener('keydown',e=>{if(e.key==='Escape'){close();return}if(box.hidden)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();select(active<0?e.key==='ArrowDown'?0:links.length-1:(active+(e.key==='ArrowDown'?1:-1)+links.length)%links.length)}else if(e.key==='Enter'&&active>=0){e.preventDefault();links[active].click();close()}});
 form.addEventListener('submit',close);document.addEventListener('pointerdown',e=>{if(!form.contains(e.target))close()});form.addEventListener('focusout',e=>{if(e.relatedTarget&&!form.contains(e.relatedTarget))close()});box.addEventListener('click',()=>queueMicrotask(close));window.addEventListener('popstate',close);return close;
}
