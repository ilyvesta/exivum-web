import {moviePanel, seriesPanel} from './downloads.js';
import {installSuggestions} from './suggestions.js';
import {readList, toggleList} from './watchlist.js';

const root = document.querySelector('#app');
let generation = 0;
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c != null) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
};
const pic = (path, size) => typeof path === 'string' && /^\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(path) ? 'https://image.tmdb.org/t/p/' + size + path : null;
const link = (href, label, cls, attrs = {}) => el('a', {href, class: cls, ...attrs}, label);
const safeId = id => encodeURIComponent(id);
const pageFor = r => '/title/' + safeId(r.id);
const tg = r => 'https://t.me/' + (r.kind === 'movie' ? 'EricRohmerBot?start=film_' : 'Exivum_Series_Bot?start=show_') + r.id.split(':')[1];
const kindLabel = r => r.anime ? 'Anime' : r.kind === 'movie' ? 'Movie' : 'Series';
const telegram = (href, label = 'Download', cls = 'button') => link(href, label, cls, {target: '_blank', rel: 'noopener noreferrer', 'aria-label': label === 'Download' ? 'Download via Telegram' : null});
const dateText = date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
  const d = new Date(date + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', year:'numeric', timeZone:'UTC'}).format(d);
};
let fieldCounter = 0;
const field = (label, node) => {
  node.id = 'field-' + (++fieldCounter);
  return el('div', {class:'field'}, el('label', {for:node.id}, label), node);
};
const empty = (message, action) => el('div', {class:'empty'}, el('p', {}, message), action);
const pageTitle = (title, action) => el('div', {class:'page-title'}, el('h1', {}, title), action);
const moreLink = (href, title) => href ? link(href, 'View all', 'text-link', {'aria-label':'View all ' + title.toLowerCase()}) : null;
const rating = r => typeof r.meta?.rating === 'number' && r.meta.rating > 0 ? '★ ' + r.meta.rating.toFixed(1) : null;
async function api(path, options = {}) {
  const r = await fetch('/api/' + path, options);
  if (!r.ok) throw Error(r.status === 401 ? 'Invalid administration token.' : r.status === 404 ? 'Title not found.' : 'Exivum is temporarily unavailable.');
  return r.json();
}

// Posters are decorative when a visible title or person's name is already present.
function poster(r, photo = null) {
  const src = pic(photo || r.meta?.poster, 'w342');
  const node = el('div', {class:'poster', 'aria-hidden':'true'});
  if (src) {
    const img = el('img', {src, alt:'', loading:'lazy', decoding:'async'});
    img.addEventListener('error', () => { img.remove(); node.classList.add('poster-empty'); });
    node.append(img);
  } else node.classList.add('poster-empty');
  return node;
}
function card(r, {kind = 'all', released = false} = {}) {
  const visual = poster(r);
  const score = rating(r);
  const meta = [
    r.latest ? `S${r.latest.season} E${r.latest.episode}` : released && r.releaseDate ? dateText(r.releaseDate) : r.year,
    kind === 'all' || (kind === 'series' && r.anime) ? kindLabel(r) : null,
    score ? score : null
  ].filter(Boolean);
  return el('a', {href:pageFor(r), class:'card'}, visual,
    el('div', {class:'card-caption'}, el('h3', {title:r.title}, r.title),
      meta.length ? el('p', {class:'card-meta'}, meta.join(' · ')) : null));
}
function cardGrid(rows, opts = {}) {
  // A mostly text-only result should not become a wall of empty poster rectangles.
  const compact = rows.filter(r => !r.meta?.poster).length > rows.length / 2;
  return el('div', {class:compact ? 'grid compact-grid' : 'grid'}, rows.map(r => card(r, opts)));
}
function section(title, rows, href, rail = false, opts = {}) {
  if (!rows.length && rail) return null;
  return el('section', {class:'section'}, el('div', {class:'section-head'}, el(rail?'h2':'h1', {},title), moreLink(href,title)),
    rows.length ? rail ? el('div', {class:'rail', tabindex:'0', 'aria-label':title}, rows.map(r=>card(r,opts))) : cardGrid(rows,opts) : empty('No new releases to show.',link('/browse/movie?sort=popular','Browse movies','button secondary')));
}
function shortSummary(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.length < 140 || (s.length <= 210 && /[.!?…]$/.test(s))) return s;
  if (s.length <= 210 && s.length !== 140) return s;
  return s.slice(0, 210).replace(/\s+\S*$/, '') + '…';
}
function hero(r) {
  const src = pic(r?.meta?.backdrop, 'w1280'), summary = shortSummary(r?.meta?.overview);
  return el('section', {class:'hero' + (src ? '' : ' hero-no-art')}, src ? el('img', {src, alt:'', fetchpriority:'high'}) : null,
    el('div', {class:'hero-content'},
      r ? el('span', {class:'featured-label'}, 'Featured') : null,
      el('h1', {}, r ? r.title : 'Explore movies and series'),
      r ? el('p', {class:'hero-meta'}, [r.year,kindLabel(r),rating(r)].filter(Boolean).join(' · ')) : null,
      summary ? el('p', {class:'hero-summary'}, summary) : null,
      link(r ? pageFor(r) : '/browse/movie?sort=popular', r ? (r.kind==='movie'?'View film':'View series') : 'Browse movies', 'button')));
}
let stopFeature = () => {};
function featureCarousel(items) {
  const unique = [...new Map(items.map(r => [r.id,r])).values()];
  const artwork = unique.filter(r => r.status==='matched' && pic(r.meta?.backdrop,'w1280')).slice(0,5);
  const pool = artwork.length ? artwork : unique.filter(r=>r.status==='matched').slice(0,3);
  let index=0, gesture=null, swipedAt=0, elapsed=0, last=0, frame=0, holding=false, focused=false, visible=true;
  const duration=8000, motion=matchMedia('(prefers-reduced-motion: reduce)');
  let paused=motion.matches;
  const holder=el('div',{class:'feature-frame',role:'region','aria-label':'Featured titles',tabindex:pool.length>1?'0':null});
  const slide=el('div',{class:'feature-slide'});
  const status=el('span',{class:'sr','aria-live':'off'});
  const progress=el('div',{class:'feature-progress','aria-label':'Featured slides'});
  const segments=pool.map((_,i)=>{
    const fill=el('span',{class:'feature-fill','aria-hidden':'true'});
    const button=el('button',{class:'feature-segment','aria-label':`Show featured title ${i+1}`,onclick:()=>select(i,true)},fill);
    progress.append(button);
    return {button,fill};
  });
  function paint(){
    for(let i=0;i<segments.length;i++){
      segments[i].fill.style.transform=`scaleX(${i<index?1:i===index?Math.min(1,elapsed/duration):0})`;
    }
  }
  function draw(manual=false){
    slide.replaceChildren(hero(pool[index]));
    for(let i=0;i<segments.length;i++){if(i===index)segments[i].button.setAttribute('aria-current','true');else segments[i].button.removeAttribute('aria-current')}
    status.setAttribute('aria-live',manual?'polite':'off');
    status.textContent=pool.length?`Featured title ${index+1} of ${pool.length}: ${pool[index].title}`:'';
    paint();
  }
  function select(i,manual=false){
    if(pool.length<2)return;
    index=(i+pool.length)%pool.length;elapsed=0;last=0;draw(manual);
  }
  const advance=(delta,manual=true)=>select(index+delta,manual);
  holder.append(slide);
  if(pool.length>1)holder.append(progress,status);
  function tick(now){
    if(!holder.isConnected)return;
    const active=!paused&&!holding&&!focused&&visible&&!document.hidden;
    if(active&&last)elapsed+=Math.min(100,now-last);
    last=active?now:0;
    if(elapsed>=duration)advance(1,false);
    else if(active)paint();
    frame=requestAnimationFrame(tick);
  }
  holder.addEventListener('pointerdown',e=>{
    if(pool.length<2||!e.isPrimary||e.button!==0)return;
    holding=true;last=0;
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,t:performance.now(),interactive:!!e.target.closest('a,button')};
  });
  function finish(e){
    if(!gesture||gesture.id!==e.pointerId)return;
    const g=gesture;gesture=null;holding=false;last=0;
    if(e.type==='pointercancel')return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(Math.abs(dx)>45&&Math.abs(dx)>1.5*Math.abs(dy)){swipedAt=performance.now();advance(dx<0?1:-1);return}
    if(performance.now()-g.t>=350){swipedAt=performance.now();return}
    if(!g.interactive&&Math.abs(dx)<12&&Math.abs(dy)<12){
      const rect=holder.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width;
      if(x>=0&&x<=.35){swipedAt=performance.now();advance(-1)}
      else if(x>=.65&&x<=1){swipedAt=performance.now();advance(1)}
    }
  }
  holder.addEventListener('click',e=>{if(swipedAt&&performance.now()-swipedAt<450){e.preventDefault();e.stopPropagation()}},true);
  holder.addEventListener('keydown',e=>{if(e.target===holder&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();advance(e.key==='ArrowLeft'?-1:1)}});
  holder.addEventListener('focusin',e=>{focused=e.target.matches(':focus-visible');last=0});
  holder.addEventListener('focusout',e=>{if(!holder.contains(e.relatedTarget)){focused=false;last=0}});
  const visibility=()=>{last=0;if(document.hidden){holding=false;gesture=null}};
  const preference=e=>{paused=e.matches;last=0};
  const blur=()=>{holding=false;gesture=null;last=0};
  holder.startFeature=()=>{
    if(pool.length<2)return;
    window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',finish);window.addEventListener('blur',blur);
    document.addEventListener('visibilitychange',visibility);motion.addEventListener('change',preference);
    const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;last=0},{threshold:.15}):null;
    observer?.observe(holder);
    frame=requestAnimationFrame(tick);
    stopFeature=()=>{cancelAnimationFrame(frame);observer?.disconnect();window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',finish);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',visibility);motion.removeEventListener('change',preference)};
  };
  draw();return holder;
}
const mergeRanked = (...lists) => [...new Map(lists.flat().map(r=>[r.id,r])).values()];
function episodeSection(rows, all=false) {
  if (!rows.length) return all ? el('section',{class:'section'},el('h1',{},'Latest episodes'),empty('No new episodes to show.',link('/browse/series?sort=popular','Browse series','button secondary'))) : null;
  return el('section',{class:'section episode-section'},
    el('div',{class:'section-head'},el(all?'h1':'h2',{},'Latest episodes'),all?null:moreLink('/latest','Latest episodes')),
    el('div',{class:all?'episode-list episode-full':'episode-list',tabindex:all?null:'0','aria-label':'Latest episodes'},rows.map(r=>
      el('a',{class:'episode-card',href:pageFor(r)},poster(r),
        el('div',{class:'episode-caption'},el('h3',{},r.title),
          el('p',{},`S${String(r.latest.season).padStart(2,'0')} · E${String(r.latest.episode).padStart(2,'0')}`,
            r.releaseDate ? ' · '+dateText(r.releaseDate) : null)),
        el('span',{class:'episode-arrow','aria-hidden':'true'},'›')))));
}
const GENRES = ['Action','Adventure','Animation','Comedy','Crime','Documentary','Drama','Family','Fantasy','History','Horror','Mystery','Romance','Science Fiction','Thriller','War','Western','Action & Adventure','Sci-Fi & Fantasy'];
async function home() {
  const [recent,anime,popMovies,popSeries,feed] = await Promise.all([
    ...['verified=1','kind=anime&sort=popular&verified=1','kind=movie&sort=popular&verified=1','kind=series&sort=popular&verified=1'].map(q=>api('titles?'+q)),
    api('releases').catch(()=>({movies:[],episodes:[],popularMovies:[],popularSeries:[]}))
  ]);
  const weeklyMovies=feed.weeklyMovies||[],weeklySeries=(feed.weeklySeries||[]).filter(r=>!r.anime),weeklyAnime=feed.weeklyAnime|| (feed.weeklySeries||[]).filter(r=>r.anime);
  const popularMovies=mergeRanked(weeklyMovies,popMovies.items), popularSeries=mergeRanked(feed.weeklySeries||[],popSeries.items);
  const pool=mergeRanked(popularMovies,popularSeries);
  const withArt=rows=>rows.filter(r=>r.meta?.backdrop), recentFilms=withArt(feed.movies||[]), series=withArt(popularSeries.filter(r=>!r.anime)), ani=withArt(mergeRanked(popularSeries.filter(r=>r.anime),anime.items)), movies=withArt(popularMovies);
  const chosen=mergeRanked(recentFilms.slice(0,2),series.slice(0,1),ani.slice(0,1),movies.filter(r=>!recentFilms.slice(0,2).some(x=>x.id===r.id)).slice(0,1));
  const featured=mergeRanked(chosen,recentFilms,movies,series,ani,feed.movies||[],popularMovies,popularSeries);
  const episodes=(feed.episodes||[]).slice(0,12), releases=(feed.movies||[]).slice(0,18);
  // Avoid repeating recent entries again in the lower discovery collections.
  const displayKey=r=>r.status==='matched'&&r.tmdb_id?r.kind+':tmdb:'+r.tmdb_id:r.id;
  const seen=new Set([...episodes,...releases].map(displayKey));
  const distinct=rows=>rows.filter(r=>!seen.has(displayKey(r)));
  const movieRail=(weeklyMovies.length?weeklyMovies:distinct(popularMovies)).slice(0,18); movieRail.forEach(r=>seen.add(displayKey(r)));
  const seriesRail=(weeklySeries.length?weeklySeries:distinct(popularSeries.filter(r=>!r.anime))).slice(0,18); seriesRail.forEach(r=>seen.add(displayKey(r)));
  const animeRail=(weeklyAnime.length?weeklyAnime:distinct(mergeRanked(popularSeries.filter(r=>r.anime),anime.items))).slice(0,18); animeRail.forEach(r=>seen.add(displayKey(r)));
  const newItems=distinct(recent.items.filter(r=>r.status==='matched'&&r.meta?.poster)).slice(0,18);
  const awards = el('section',{class:'section'},el('div',{class:'section-head'},el('h2',{},'Explore cinema'),moreLink('/discover','collections')),el('div',{class:'award-links'},
    link('/awards/best-picture','Oscar Best Picture winners','award-link'),link('/awards/cannes','Cannes top prize winners','award-link'),link('/discover/french-new-wave','French New Wave','award-link'),link('/discover/sight-and-sound','Sight & Sound Top 100','award-link')));
  const surprise=el('button',{class:'button secondary',disabled:pool.length?null:'',onclick:()=>{if(pool.length)go(pageFor(pool[Math.floor(Math.random()*pool.length)]))}},'Surprise me');
  const discovery=el('section',{class:'section discovery'},el('div',{class:'section-head'},el('h2',{},'Explore by decade'),surprise),
    el('div',{class:'decade-grid'},[2020,2010,2000,1990,1980,1970,1960,1950].map(n=>link('/browse/all?decade='+n,n+'s','filter-chip'))),
    pool.some(r=>r.meta?.genres?.length)?el('div',{class:'genre-discovery'},el('h2',{},'Browse by genre'),el('div',{class:'chips'},GENRES.map(g=>link('/browse/all?'+new URLSearchParams({genre:g}),g,'filter-chip')))):null);
  return [featureCarousel(featured),episodeSection(episodes),
    section('New film releases',releases,'/new-releases',true,{kind:'movie',released:true}),
    section(weeklyMovies.length?'Trending movies this week':'Popular movies',movieRail,'/browse/movie?sort='+(weeklyMovies.length?'weekly':'popular'),true,{kind:'movie'}),
    section(weeklySeries.length?'Trending series this week':'Popular series',seriesRail,'/browse/series?sort='+(weeklySeries.length?'weekly':'popular'),true,{kind:'series'}),
    section(weeklyAnime.length?'Trending anime this week':'Anime',animeRail,'/browse/anime?sort='+(weeklyAnime.length?'weekly':'popular'),true,{kind:'anime'}),awards,
    newItems.length?section('New to Exivum Catalogue',newItems,'/browse/all?sort=recent&verified=1',true):link('/browse/all?sort=recent&verified=1','New to Exivum Catalogue','text-link'),discovery];
}

async function browse(url) {
  const kind=url.pathname.split('/')[2]||'all', q=url.searchParams.get('q')||'', sort=url.searchParams.get('sort')||'recent', year=url.searchParams.get('year')||'', genre=url.searchParams.get('genre')||'', decade=url.searchParams.get('decade')||'', verified=url.searchParams.get('verified')==='1'?'1':'', page=Math.min(100,Math.max(0,parseInt(url.searchParams.get('page')||'0')||0));
  const params=new URLSearchParams({kind,q,sort,year,genre,decade,verified,page}), data=await api('titles?'+params);
  const filter=el('form',{class:'filters'},
    field('Sort by',el('select',{name:'sort'},el('option',{value:'recent'},'Recently added'),el('option',{value:'popular'},'Most popular'),el('option',{value:'weekly'},'Trending this week'))),
    field('Genre',el('select',{name:'genre'},el('option',{value:''},'All genres'),GENRES.map(g=>el('option',{value:g},g)))),
    field('Decade',el('select',{name:'decade'},el('option',{value:''},'All decades'),[2020,2010,2000,1990,1980,1970,1960,1950,1940,1930,1920].map(n=>el('option',{value:n},n+'s')))),
    field('Release year',el('input',{name:'year',type:'number',min:1870,max:2200,value:year,placeholder:'Any year'})),
    el('button',{class:'button secondary',type:'submit'},'Apply'));
  filter.elements.sort.value=sort;filter.elements.genre.value=genre;filter.elements.decade.value=decade;
  filter.addEventListener('submit',e=>{e.preventDefault();const p=new URLSearchParams({q,sort:filter.elements.sort.value,year:filter.elements.year.value,genre:filter.elements.genre.value,decade:filter.elements.decade.value,verified});go(url.pathname+'?'+p)});
  // Year is more specific than decade; prevent conflicting filters.
  filter.elements.year.addEventListener('input',()=>{if(filter.elements.year.value)filter.elements.decade.value=''});
  filter.elements.decade.addEventListener('change',()=>{if(filter.elements.decade.value)filter.elements.year.value=''});
  const next=n=>url.pathname+'?'+new URLSearchParams({q,sort,year,genre,decade,verified,page:n});
  const title=q?'Search results for “'+q+'”':sort==='weekly'?'Trending this week':verified?'New to Exivum Catalogue':({movie:'Movies',series:'Series',anime:'Anime'}[kind]||'Explore');
  const reset=(q||year||genre||decade||verified)?link(url.pathname,'Clear filters','text-link'):null;
  return [pageTitle(title,reset),filter,data.items.length?cardGrid(data.items,{kind}):empty('No matching titles.',link('/browse/'+kind,'Browse all','button secondary')),
    pager(page,data.more&&page<100,next)];
}
function pager(page, more, target) {
  if (!page && !more) return null;
  return el('nav',{class:'pager','aria-label':'Pagination'},page>0?link(target(page-1),'← Previous','button secondary'):null,el('span',{},'Page '+(page+1)),more?link(target(page+1),'Next →','button secondary'):null);
}
function listButton(r) {
  const b=el('button',{class:'button secondary',type:'button'});
  const update=()=>{const saved=readList().some(x=>x.id===r.id);b.textContent=saved?'Saved to My List ✓':'Add to My List';b.setAttribute('aria-pressed',String(saved));b.setAttribute('aria-label',saved?'Saved to My List — remove':'Add to My List')};
  b.addEventListener('click',()=>{if(!toggleList(r)){b.textContent='Could not save';b.setAttribute('aria-label','Could not update My List');return}update()});update();return b;
}
function myList() {
  const rows=readList();
  return [pageTitle('My List',rows.length?el('span',{class:'muted'},'Saved on this device'):null),rows.length?cardGrid(rows):empty('Your list is empty.',link('/browse/all?sort=popular','Explore titles','button secondary'))];
}
async function detail(id) {
  const r=await api('title/'+safeId(id)),m=r.meta||{},d=r.details||{},src=pic(m.backdrop,'w1280');
  let movieData=null;
  if(r.kind==='movie'){try{movieData=await api('files/'+safeId(id))}catch{movieData={ready:false,files:[]}}}
  const hasChoices=r.kind==='movie'?movieData.ready&&movieData.files?.length:d.v===2&&d.seasons?.length;
  const download=hasChoices?el('button',{class:'button',onclick:()=>{const target=document.querySelector('#downloads');target?.focus({preventScroll:true});target?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}},'Download'):telegram(tg(r));
  const meta=[kindLabel(r),r.year,m.runtime?m.runtime+' min':null,rating(r)?rating(r)+' TMDB':null].filter(Boolean);
  const info=el('div',{class:'detail-info'},el('h1',{},r.title),el('p',{class:'meta-line'},meta.join(' · ')),
    m.genres?.length?el('p',{class:'genre-line'},m.genres.join(' · ')):null,
    el('div',{class:'detail-actions'},download,listButton(r),
      m.trailer?link('https://www.youtube.com/watch?v='+m.trailer,'Trailer ↗','button secondary',{target:'_blank',rel:'noopener noreferrer'}):null),
    !hasChoices?el('p',{class:'handoff-note'},'Opens in Telegram.'):null,
    m.overview?el('p',{class:'details-text'},m.overview):null,
    r.kind==='movie'&&Array.isArray(m.directors)?(m.directors.length?el('p',{class:'director'},el('strong',{},m.directors.length===1?'Director':'Directors'),' ',m.directors.flatMap((person,i)=>[i?', ':null,link('/director/'+person.id,person.name,'text-link')])):null):m.director?el('p',{class:'director'},el('strong',{},'Director'), ' '+m.director):null);
  const hero=el('section',{class:'detail-hero'},src?el('img',{src,class:'detail-backdrop',alt:''}):null,el('div',{class:'detail-inner'},poster(r),info));
  let panel = hasChoices ? r.kind==='movie'?moviePanel(el,movieData,tg(r)):seriesPanel(el,r) : null;
  // A latest episode remains accessible even if the season summary is incomplete.
  if(r.kind!=='movie'&&!hasChoices&&d.latest)panel=seriesPanel(el,r,{includeAll:false});
  let related=[];
  if(m.genres?.length){try{const data=await api('titles?'+new URLSearchParams({kind:r.kind,genre:m.genres[0],sort:'popular'}));related=data.items.filter(x=>x.id!==r.id).slice(0,12)}catch{}}
  const alternatePanel=r.alternates?.length?el('section',{class:'section'},el('h2',{},'More versions'),el('div',{class:'chips'},r.alternates.map(a=>telegram(tg(a),'More downloads','button secondary')))):null;
  return [hero,panel,alternatePanel,m.cast?.length?el('section',{class:'section'},el('h2',{},'Cast'),el('div',{class:'cast'},m.cast.map(c=>el('div',{class:'cast-person'},poster(c,c.photo),el('h3',{},c.name),c.character?el('p',{},c.character):null)))):null,
    section('More like this',related,null,true,{kind:r.kind}),
    r.tmdb_id?link('https://www.themoviedb.org/'+(r.kind==='movie'?'movie':'tv')+'/'+r.tmdb_id,'View on TMDB ↗','text-link attribution',{target:'_blank',rel:'noopener'}):null];
}
async function directorPage(url) {
 const id=url.pathname.split('/')[2],page=Math.min(100,Math.max(0,parseInt(url.searchParams.get('page')||'0')||0));
 const d=await api('director/'+encodeURIComponent(id)+'?page='+page);
 return [pageTitle(d.name),el('h2',{class:'section-head'},'Films on Exivum'),d.items.length?cardGrid(d.items,{kind:'movie'}):empty('No more films.',link('/director/'+id,'Back to filmography','button secondary')),pager(page,d.more,n=>'/director/'+id+'?page='+n)];
}
async function awardsPage(url) {
  const collection=url.pathname.split('/')[2],page=Math.min(20,Math.max(0,parseInt(url.searchParams.get('page')||'0')||0)),d=await api('awards?'+new URLSearchParams({collection,page}));
  const cards=d.items.map(x=>{
    const r=x.film||{title:x.title,year:x.year,meta:{}},href=x.film?pageFor(x.film):'/browse/movie?'+new URLSearchParams({q:x.title,year:x.year});
    return el('a',{class:'award-card',href,'aria-label':x.title+', '+x.awardYear+(collection==='cannes'?', '+x.award:'')+(x.film?'':', search titles')},
      el('span',{class:'award-year'},x.awardYear),poster(r),
      el('div',{class:'award-caption'},el('h3',{},x.title),el('p',{},[collection==='cannes'?x.award:null,x.year!==x.awardYear?String(x.year):null].filter(Boolean).join(' · '))),el('span',{class:'award-action'},x.film?'›':'Search'));
  });
  const target=p=>'/awards/'+collection+'?page='+p;
  const tab=(c,label)=>link('/awards/'+c,label,'filter-chip'+(collection===c?' active':''),{'aria-current':collection===c?'page':null});
  return [pageTitle(d.title,link(d.source,'Official award history ↗','text-link',{target:'_blank',rel:'noopener noreferrer'})),
    el('nav',{class:'award-tabs','aria-label':'Award collections'},tab('best-picture','Best Picture'),tab('cannes','Cannes'),tab('venice','Venice'),tab('berlin','Berlin')),
    d.catalogueAvailable===false?el('p',{class:'notice',role:'status'},'Film links are temporarily unavailable. Award history is still available.'):null,
    el('p',{class:'sr'},d.description),el('div',{class:'award-list'},cards),pager(page,d.more,target)];
}
async function discoverPage(url) {
  const collection=url.pathname.split('/')[2];
  if(!collection){
    const d=await api('collections');
    const cards=d.items.map(c=>el('a',{href:'/discover/'+c.id,class:'collection-tile'},
      c.covers.length?el('div',{class:'collection-art','aria-hidden':'true'},c.covers.map(r=>poster(r))):null,
      el('div',{class:'collection-copy'},el('h2',{},c.title),el('p',{class:'collection-period'},c.period+' · '+c.count+' films'),el('p',{},c.description))));
    return [pageTitle('Discover'),el('section',{class:'collection-grid','aria-label':'Cinema collections'},cards),
      el('section',{class:'section'},el('h2',{},'Awards'),el('div',{class:'award-links'},
        link('/awards/best-picture','Oscar Best Picture winners','award-link'),link('/awards/cannes','Cannes top prize winners','award-link'),link('/awards/venice','Venice Golden Lion winners','award-link'),link('/awards/berlin','Berlin Golden Bear winners','award-link')))];
  }
  const page=Math.min(20,Math.max(0,parseInt(url.searchParams.get('page')||'0')||0)),d=await api('collections?'+new URLSearchParams({collection,page}));
  const ranked=collection==='sight-and-sound';
  const cards=d.items.map(x=>{
    const r=x.film||{title:x.title,year:x.year,meta:{}};
    const href=x.film?pageFor(x.film):'/browse/movie?'+new URLSearchParams({q:x.title,year:x.year});
    return el('a',{class:'collection-film'+(ranked?' ranked':''),href,'aria-label':(ranked?'Rank '+x.rank+', ':'')+x.title+', '+x.year+(x.film?'':', search')},
      ranked?el('span',{class:'award-year'},x.rank):null,poster(r),
      el('div',{class:'award-caption'},el('h3',{},x.title),el('p',{},x.year)),el('span',{class:'award-action'},x.film?'›':'Search'));
  });
  return [link('/discover','‹ Discover','text-link collection-back'),
    pageTitle(d.title,d.source?link(d.source,'Official poll ↗','text-link',{target:'_blank',rel:'noopener noreferrer'}):null),
    el('p',{class:'collection-intro'},d.description),
    d.catalogueAvailable===false?el('p',{class:'notice',role:'status'},'Film links are temporarily unavailable.'):null,
    el('div',{class:'award-list'},cards),pager(page,d.more,p=>'/discover/'+collection+'?page='+p)];
}
function admin() {
  const token=el('input',{type:'password',autocomplete:'off',required:''}),results=el('div'),status=el('p',{role:'status',class:'muted'});
  const load=async()=>{try{status.textContent='Loading…';const d=await api('admin/review',{headers:{Authorization:'Bearer '+token.value}});
    results.replaceChildren(...d.items.map(r=>el('article',{class:'admin-row'},el('h3',{},r.title+' '+(r.year||'')),
      el('details',{class:'help'},el('summary',{},'Manual match'),el('p',{},r.id),el('code',{},'python sync/sync_v2.py --match '+r.id+' TMDB_ID')),
      el('button',{class:'button secondary',onclick:async e=>{const b=e.currentTarget;b.disabled=true;try{await api('admin/metadata',{method:'POST',headers:{Authorization:'Bearer '+token.value,'Content-Type':'application/json'},body:JSON.stringify({id:r.id,status:'pending'})});await load()}catch(err){status.textContent=err.message;b.disabled=false}}},'Retry match'))));
    status.textContent=d.items.length?d.items.length+' titles to review (up to 25).':'Nothing to review.'}catch(e){status.textContent=e.message}};
  return [pageTitle('Catalogue administration'),el('form',{class:'filters',onsubmit:e=>{e.preventDefault();load()}},field('Admin token',token),el('button',{class:'button'},'Load review queue')),status,results];
}

async function render({focus=false}={}) {
  stopFeature();stopFeature=()=>{};
  const current=++generation,url=new URL(location.href);
  document.title='Exivum — Discover cinema';document.querySelector('#search input').value=url.searchParams.get('q')||'';
  for(const a of document.querySelectorAll('.top nav a')){
    const path=new URL(a.href,location.href).pathname;
    if(path===url.pathname||path.startsWith('/awards/')&&url.pathname.startsWith('/awards/')||path==='/discover'&&url.pathname.startsWith('/discover/'))a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  root.setAttribute('aria-busy','true');root.replaceChildren(el('div',{class:'loading',role:'status'},'Loading…'));
  try {
    let content;
    if(url.pathname==='/')content=await home();
    else if(url.pathname.startsWith('/browse/'))content=await browse(url);
    else if(url.pathname.startsWith('/title/'))content=await detail(decodeURIComponent(url.pathname.slice(7)));
    else if(url.pathname==='/latest'){const d=await api('releases');content=[episodeSection(d.episodes,true)]}
    else if(url.pathname==='/new-releases'){const d=await api('releases');content=[section('New film releases',d.movies,null,false,{kind:'movie',released:true})]}
    else if(url.pathname.startsWith('/director/'))content=await directorPage(url);
    else if(url.pathname.startsWith('/awards/'))content=await awardsPage(url);
    else if(url.pathname==='/discover'||url.pathname.startsWith('/discover/'))content=await discoverPage(url);
    else if(url.pathname==='/admin')content=admin();
    else if(url.pathname==='/my-list')content=myList();
    else content=[pageTitle('Page not found'),empty('This page may have moved.',link('/','Return home','button secondary'))];
    if(current===generation){
      root.replaceChildren(...content.filter(Boolean));
      root.querySelector('.feature-frame')?.startFeature?.();
      const heading=root.querySelector('h1');
      if(heading&&url.pathname!=='/')document.title=heading.textContent+' — Exivum';
      if(focus&&document.activeElement!==document.querySelector('#site-search'))root.focus({preventScroll:true});
    }
  }catch(e){
    if(current===generation)root.replaceChildren(pageTitle(e.message),el('div',{class:'empty'},el('button',{class:'button secondary',onclick:()=>render({focus:true})},'Try again')));
  }finally{if(current===generation)root.setAttribute('aria-busy','false')}
}
function go(url){closeMenu();dismissSuggestions();history.pushState({},'',url);scrollTo(0,0);render({focus:true})}
const menuButton=document.querySelector('#menu-toggle'),menu=document.querySelector('#main-navigation');
function closeMenu(restoreFocus=false){
  menu.hidden=true;menuButton.setAttribute('aria-expanded','false');
  if(restoreFocus)menuButton.focus();
}
menuButton.addEventListener('click',()=>{
  if(!menu.hidden){closeMenu();return}
  dismissSuggestions();
  menu.hidden=false;menuButton.setAttribute('aria-expanded','true');
});
document.addEventListener('click',e=>{if(!e.target.closest('.nav-menu'))closeMenu()});
document.addEventListener('focusin',e=>{if(!e.target.closest('.nav-menu'))closeMenu()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){e.preventDefault();closeMenu(true)}});
const dismissSuggestions=installSuggestions(document.querySelector('#search'),el,api,pageFor,kindLabel,pic);
document.addEventListener('click',e=>{const a=e.target.closest('a');if(a&&a.origin===location.origin&&!a.target&&!a.hash&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();go(a.pathname+a.search)}});
window.addEventListener('popstate',()=>{closeMenu();render({focus:true})});
document.querySelector('#search').addEventListener('submit',e=>{e.preventDefault();const q=e.target.elements.q.value.trim();go('/browse/all?'+new URLSearchParams({q}));document.querySelector('#site-search').blur()});
render();
