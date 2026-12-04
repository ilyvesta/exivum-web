"""Reproducible synthetic capacity benchmark, not a measurement of production data.
Creates temporary SQLite databases using the actual migrations, then measures VACUUMed size.
No real file records or media are used. Run --scale 1 for reported catalogue counts.
"""
import argparse,json,pathlib,sqlite3,tempfile,hashlib,random,time,gzip
ROOT=pathlib.Path(__file__).resolve().parents[1]
def j(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False)
def h(x):return hashlib.sha256(x.encode()).hexdigest()
def run(scale=0.1):
    rng=random.Random(2026);nm=int(173114*scale);ns=int(29645*scale);nf=int(526584*scale)
    genres=['Action','Drama','Comedy','Thriller','Adventure','Fantasy','Horror','Romance','Science Fiction','Animation','Crime','Mystery']
    with tempfile.TemporaryDirectory() as tmp:
        cat=pathlib.Path(tmp)/'cat.sqlite';movie=pathlib.Path(tmp)/'movies.sqlite';a=sqlite3.connect(cat);b=sqlite3.connect(movie)
        for p in sorted((ROOT/'migrations').glob('*.sql')):a.executescript(p.read_text())
        b.executescript((ROOT/'movie-migrations'/'0001_movie_files.sql').read_text())
        a.execute('PRAGMA journal_mode=OFF');b.execute('PRAGMA journal_mode=OFF')
        def measure():
            a.commit();b.commit();a.execute('VACUUM');b.execute('VACUUM');return {'catalogue_MB':round(cat.stat().st_size/1e6,3),'movie_files_MB':round(movie.stat().st_size/1e6,3)}
        for i in range(nm+ns):
            ismovie=i<nm;k='movie' if ismovie else 'series';ident=k+':'+(f'{i:010x}' if ismovie else f'{i-nm:012x}');year=1980+i%46;title=f'Synthetic title {i} '+rng.choice(['Journey Through the Valley','The Last Night','The River and the Mountains','Across the Sea']);added=1700000000+i;hits=i%120
            if ismovie:
                count=nf//max(1,nm)+(i<nf%max(1,nm));files=[]
                for v in range(count):
                    q=rng.choice(['480p','720p','1080p','2160p']);codec=rng.choice(['x264','x265']);uid='AgAD'+h(f'{i}-{v}')[:24];name=f'{title.replace(" ",".")}.{year}.{q}.WEB-DL.{codec}.AAC-ExampleGroup.mkv';files.append([uid,name,735000000+v*123456789,q,codec,'WEB-DL','ExampleGroup','mkv',['EN'],['ESub']]);
                f=j(files);b.execute('INSERT INTO movie_files VALUES(?,?,?,0)',(ident,h(f),f));d={'qualities':sorted({x[3] for x in files}),'truncated':False}
            else:
                seasons=[{'season':s,'total':10,'qualities':[{'q':'480p','count':7},{'q':'720p','count':10},{'q':'1080p','count':9}], 'pack':0,'special':0} for s in range(1,1+rng.randint(1,5))];count=round(844332/29645);l={'season':seasons[-1]['season'],'episode':10,'stamp':added,'qualities':['480p','720p','1080p'],'date':''};d={'v':2,'seasons':seasons,'latest':l,'truncated':False};a.execute('INSERT INTO series_latest VALUES(?,?,?,?)',(ident,added,l['season'],10))
            ds=j(d);a.execute('INSERT INTO titles(id,kind,title,year,count,hits,added,details,digest,updated) VALUES(?,?,?,?,?,?,?,?,?,?)',(ident,k,title,year,count,hits,added,ds,h(ds+ident),added))
        initial=measure()
        # Simulate 100% metadata matches, with realistic-shaped references and cast, no real TMDB content.
        for i in range(nm+ns):
            ismovie=i<nm;ident=('movie:'+f'{i:010x}') if ismovie else ('series:'+f'{i-nm:012x}');gs=rng.sample(genres,3);meta={'poster':'/'+h(f'p{i}')[:28]+'.jpg','backdrop':'/'+h(f'b{i}')[:28]+'.jpg','overview':('A fictional story of discovery, difficult choices, friendship and adventure across an unfamiliar world. '*5)[:470],'genres':gs,'runtime':105,'rating':7.2,'cast':[{'name':f'Synthetic Performer {v} {i%997}','character':f'Character {v}','photo':'/'+h(f'{i}actor{v}')[:28]+'.jpg'} for v in range(8)],'director':'Synthetic director','trailer':'abcde123456','status':'Released' if ismovie else 'Ended'};extra=j({k:meta[k] for k in ('overview','cast','director')});version=h(extra)[:32];b.execute('INSERT INTO title_extra VALUES(?,?,?)',(ident,version,gzip.compress(extra.encode(),mtime=0)));card={k:v for k,v in meta.items() if k not in ('cast','director')};card['overview']=card['overview'][:140];card['extra']=version;a.execute('UPDATE titles SET meta=?,tmdb_id=?,status=?,checked=? WHERE id=?',(j(card),i+1,'matched',1700000000,ident));a.executemany('INSERT INTO title_genres(genre,id,added,hits) VALUES(?,?,?,?)',[(g,ident,1700000000+i,i%120) for g in gs])
        enriched=measure();a.close();b.close()
    return {'scale':scale,'movie_titles':nm,'series_titles':ns,'movie_files':nf,'without_tmdb':initial,'all_titles_enriched':enriched,'notes':'Synthetic, compacted SQLite; live D1 overhead, real title/filename lengths, metadata coverage, deletion churn and data distribution may differ.'}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--scale',type=float,default=.1);a=p.parse_args();assert 0<a.scale<=1;print(json.dumps(run(a.scale),indent=2))
