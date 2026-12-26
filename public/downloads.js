// This module handles presentation only. No source channel or Telegram message IDs.
const qualityLabel=q=>q==='unknown'?'Unknown quality':q;
const qualityNum=q=>q==='unknown'?0:/^4k$/i.test(q)?2160:parseInt(q,10)||0;
export const filmLink=uid=>/^[A-Za-z0-9_-]{1,62}$/.test(uid)?'https://t.me/EricRohmerBot?start=f_'+uid:null;
export const seriesLink=(r,s,choice)=>'https://t.me/Exivum_Series_Bot?start='+(r.seasonLinks?'ws_'+r.id.split(':')[1]+'_'+s+'_'+choice:'show_'+r.id.split(':')[1]);
export const formatSize=n=>!n?'Unknown size':n>=1e9?(n/1e9).toFixed(2)+' GB':(n/1e6).toFixed(2)+' MB';
const subtitleExt=new Set(['srt','ass','ssa','vtt','sub','idx']);
const isSub=f=>subtitleExt.has(String(f[7]).toLowerCase());
const subTagged=f=>isSub(f)||(f[9]||[]).some(t=>/^(esub|sub|subbed|subs)$/i.test(t));
const languageNames = {eng:'English',fra:'French',fre:'French',spa:'Spanish',deu:'German',ger:'German',ita:'Italian',por:'Portuguese',jpn:'Japanese',kor:'Korean',hin:'Hindi',tam:'Tamil',tel:'Telugu',mal:'Malayalam',ara:'Arabic',rus:'Russian',zho:'Chinese',chi:'Chinese',yue:'Cantonese',cmn:'Mandarin',urd:'Urdu',ben:'Bengali',tur:'Turkish',per:'Persian',fas:'Persian',multi:'Multiple languages',dual:'Dual audio','multi audio':'Multiple languages','dual audio':'Dual audio'};
const displayNames = new Intl.DisplayNames(['en'],{type:'language',fallback:'none'});
export function fileMetadata(f){
 const audio=[...new Set((f[8]||[]).map(value=>{
   const raw=String(value).trim(),key=raw.toLowerCase();
   if(languageNames[key])return languageNames[key];
   if(key.length===2){try{return displayNames.of(key)||raw}catch{}}
   return raw;
 }).filter(Boolean))];
 return {size:formatSize(f[2]),subtitle:isSub(f)?'Subtitle file':subTagged(f)?'Subtitles indicated':null,audio:audio.length&&!isSub(f)?audio.join(', '):null};
}
const tvHint=f=>/^x?264$|^h\.?264$|^avc$/i.test(f[4])&&!f[9]?.some(t=>/10.?bit|hdr|dolby/i.test(t));
export function filterFiles(files,state){
 let rows=files.filter(f=>(state.q==='all'||f[3]===state.q)&&(!state.codec||f[4].toLowerCase()===state.codec)&&(!state.sub||subTagged(f))&&(!state.tv||tvHint(f))&&(!state.search||f[1].toLowerCase().includes(state.search.toLowerCase())));
 rows=rows.slice().sort((a,b)=>state.sort==='small'?a[2]-b[2]:state.sort==='large'?b[2]-a[2]:state.sort==='name'?a[1].localeCompare(b[1]):qualityNum(b[3])-qualityNum(a[3])||a[2]-b[2]);return rows;
}
const external = (el, href, label, cls='button', name=null) => el('a',{class:cls,href,target:'_blank',rel:'noopener noreferrer','aria-label':name},label);
let fieldCounter=0;
const field = (el,label,input) => {
 input.id='download-field-'+(++fieldCounter);
 return el('div',{class:'field'},el('label',{for:input.id},label),input);
};
const displayDate=value=>{const d=new Date(value+'T00:00:00Z');return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(d)};
const plural = (n,word) => n+' '+word+(n===1?'':'s');
const choiceLabel = (s) => s===0?'Unnumbered episodes':s>=1900?String(s):'Season '+s;

export function moviePanel(el,data,bot){
 const files=data.files||[],state={q:'all',codec:'',sub:false,tv:false,search:'',sort:'quality'};
 const rows=el('div',{class:'release-list'}),count=el('p',{class:'result-count',role:'status'}),more=el('button',{class:'button secondary'},'Show more');
 let visible=30;
 const control=()=>{visible=30;draw()};
 const select=(options,value,change)=>el('select',{onchange:e=>{change(e.target.value);control()}},options.map(([v,label])=>el('option',{value:v,selected:v===value?'':null},label)));
 const quality=select([['all','All qualities'],...Array.from(new Set(files.map(f=>f[3]))).sort((a,b)=>qualityNum(b)-qualityNum(a)).map(q=>[q,qualityLabel(q)])],state.q,v=>state.q=v);
 const codec=select([['','All codecs'],...Array.from(new Set(files.map(f=>f[4].toLowerCase()).filter(Boolean))).sort().map(c=>[c,c])],state.codec,v=>state.codec=v);
 const sorting=select([['quality','Highest quality'],['small','Smallest size'],['large','Largest size'],['name','Filename']],state.sort,v=>state.sort=v);
 const search=el('input',{type:'search',oninput:e=>{state.search=e.target.value;control()}});
 const sub=el('input',{type:'checkbox',onchange:e=>{state.sub=e.target.checked;control()}});
 const tv=el('input',{type:'checkbox',onchange:e=>{state.tv=e.target.checked;control()}});
 const advanced=el('details',{class:'advanced-filters'},el('summary',{},'More filters'),
  el('div',{class:'file-tools'},field(el,'Codec',codec),field(el,'Filename',search)),
  el('div',{class:'check-row'},el('label',{},sub,'Subtitles or tagged'),el('label',{},tv,'H.264 / AVC')),
  el('p',{class:'help-text'},'Subtitle tags and TV compatibility are not verified.'));
 const clear=el('button',{type:'button',class:'text-link',onclick:()=>{Object.assign(state,{q:'all',codec:'',sub:false,tv:false,search:'',sort:'quality'});quality.value='all';codec.value='';sub.checked=false;tv.checked=false;search.value='';sorting.value='quality';control()}},'Clear filters');
 function draw(){
  const filtered=filterFiles(files,state);
  count.textContent=filtered.length===files.length?plural(files.length,'version'):`${filtered.length} of ${plural(files.length,'version')}`;
  rows.replaceChildren(...filtered.slice(0,visible).map(f=>{
   const meta=fileMetadata(f);
   return el('article',{class:'release'},el('div',{class:'release-info'},el('h3',{},f[1]||'Unnamed file'),
    el('p',{class:'release-meta'},el('strong',{class:'release-size'},meta.size),meta.subtitle?el('span',{class:'release-sub'},meta.subtitle):null,meta.audio?el('span',{},'Audio: '+meta.audio):null)),
    external(el,filmLink(f[0])||bot,'Download','button','Download '+(f[1]||'file')+' via Telegram'));
  }));
  if(!filtered.length)rows.append(el('div',{class:'empty'},el('p',{},'No matching versions.'),clear));
  more.hidden=filtered.length<=visible;
 }
 more.addEventListener('click',()=>{visible+=30;draw()});draw();
 return el('section',{class:'section downloads',id:'downloads',tabindex:'-1'},
   el('div',{class:'section-head'},el('h2',{},'Downloads'),external(el,bot,data.truncated?'More versions on Telegram ↗':'All versions on Telegram ↗','text-link')),
   el('div',{class:'file-tools'},field(el,'Quality',quality),field(el,'Sort by',sorting)),
   advanced,count,rows,more);
}
export function seriesPanel(el,r,{includeAll=true}={}){
 const d=r.details||{},seasons=d.v===2?d.seasons||[]:[],latest=d.latest,m=r.meta||{};
 const ongoing=!['Ended','Canceled'].includes(m.status)&&(!!m.status||latest?.stamp>=Date.now()/1000-30*86400);
 const tg=(s,c,label='Download',name=null)=>external(el,seriesLink(r,s,c),label,'button',name||label+' '+choiceLabel(s)+' via Telegram');
 const blocks=seasons.map((s,i)=>el('details',{class:'season',...(i===0?{open:''}:{})},
  el('summary',{},el('span',{},choiceLabel(s.season)),el('span',{class:'season-count'},plural(s.total,'episode'))),
  el('div',{class:'quality-list'},(s.qualities||[]).map(q=>el('div',{class:'quality-row'},el('div',{},el('strong',{},qualityLabel(q.q)),el('p',{},plural(q.count,'episode'))),tg(s.season,q.q,'Download','Download '+choiceLabel(s.season)+' in '+qualityLabel(q.q)+' via Telegram'))),
    s.pack||s.special?el('div',{class:'quality-row'},el('p',{},[s.pack?plural(s.pack,'pack'):null,s.special?plural(s.special,'special'):null].filter(Boolean).join(' · ')),tg(s.season,'all','Download season')):null,
    !s.qualities?.length&&!s.pack&&!s.special?tg(s.season,'all','Download season'):null)));
 const latestPanel=latest&&ongoing&&latest.stamp>0?el('div',{class:'latest-panel'},
  el('div',{},seasons.length?el('p',{class:'muted'},'Latest episode'):null,el('h3',{},choiceLabel(latest.season)+' · Episode '+latest.episode),
    (latest.qualities||[]).length||latest.date?el('p',{},[...(latest.qualities||[]).map(qualityLabel),latest.date?displayDate(latest.date):null].filter(Boolean).join(' · ')):null),
  tg(latest.season,'e'+latest.episode,'Download','Download episode '+latest.episode+' via Telegram')):null;
 if(!seasons.length&&!latestPanel)return null;
 return el('section',{class:'section downloads',id:'downloads',tabindex:'-1'},
   el('div',{class:'section-head'},el('h2',{},seasons.length?'Seasons':'Latest episode'),includeAll?external(el,'https://t.me/Exivum_Series_Bot?start=show_'+r.id.split(':')[1],'All seasons on Telegram ↗','text-link'):null),
   latestPanel,
   !r.seasonLinks?el('p',{class:'notice'},'Choose your season in Telegram.'):null,
   d.truncated?el('p',{class:'notice'},'More episodes may be available in Telegram.'):null,
   blocks,
   seasons.length?el('details',{class:'help'},el('summary',{},'About episode counts'),el('p',{},'Counts show available episodes, not the official season total. Telegram may offer other qualities.')):null);
}
