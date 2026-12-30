"""Responsive UI smoke test using the in-memory fixture, never the production catalogue."""
import os, re
from playwright.sync_api import sync_playwright, expect
URL = 'http://127.0.0.1:8789'

def no_overflow(page, name):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), name+' horizontal overflow'

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=['--no-sandbox'])
    for width in (320,390,768,1280):
        page=browser.new_page(viewport={'width':width,'height':844})
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        # Test visual states deterministically, not dependent on external image services.
        page.route('https://image.tmdb.org/**',lambda route:route.abort())
        if width==390:page.clock.install()
        page.goto(URL)
        expect(page.get_by_role('heading',name='Latest episodes')).to_be_visible()
        expect(page.get_by_role('heading',name='Trending movies this week')).to_be_visible()
        expect(page.get_by_role('heading',name='Trending series this week')).to_be_visible()
        headings=page.locator('#app section > .section-head h2').all_text_contents()
        assert headings[:4]==['Latest episodes','New film releases','Trending series this week','Trending movies this week'],headings
        for section in page.locator('#app section').all():
            ids=section.locator('.rail .card').evaluate_all('(els)=>els.map(e=>e.getAttribute("href"))')
            assert len(ids)==len(set(ids)), 'duplicate titles in a single rail'
        for name in ('Trending movies this week','Trending series this week'):
            rail=page.locator('#app section').filter(has=page.get_by_role('heading',name=name,exact=True))
            expect(rail.locator('.rail .card')).to_have_count(2)
        expect(page.get_by_role('heading',name='Trending anime this week')).to_be_visible()
        assert len(headings)>=10,headings
        for name in headings[5:9]:
            expect(page.locator('#app section').filter(has=page.get_by_role('heading',name=name,exact=True)).get_by_role('link',name='View all')).to_be_visible()
        expect(page.get_by_text('Synthetic Title Only',exact=True)).to_have_count(0)
        hero=page.locator('.feature-frame')
        first=hero.locator('h1').inner_text()
        hero.dispatch_event('pointerdown',{'pointerType':'touch','pointerId':1,'isPrimary':True,'clientX':300,'clientY':150})
        hero.dispatch_event('pointerup',{'pointerType':'touch','pointerId':1,'isPrimary':True,'clientX':90,'clientY':155})
        assert hero.locator('h1').inner_text()!=first,'swipe must advance feature'
        page.wait_for_timeout(470)
        expect(hero.locator('.feature-controls')).to_have_count(0)
        page.get_by_role('button',name='Show featured title 1').click()
        expect(hero.locator('h1')).to_have_text(first)
        expect(page.get_by_role('button',name='Show featured title 1')).to_have_attribute('aria-current','true')
        # Tap side of the story, not a CTA, and verify navigation both ways.
        rect=hero.bounding_box()
        for fraction in (.9,.1):
            x=rect['x']+rect['width']*fraction
            y=rect['y']+60
            hero.dispatch_event('pointerdown',{'pointerType':'touch','pointerId':2,'isPrimary':True,'clientX':x,'clientY':y})
            hero.dispatch_event('pointerup',{'pointerType':'touch','pointerId':2,'isPrimary':True,'clientX':x,'clientY':y})
        expect(hero.locator('h1')).to_have_text(first)
        if width==390:
            # Use an actual virtual clock so CI needn't sleep for entire slides.
            page.locator('body').click(position={'x':5,'y':5})
            initial=hero.locator('h1').inner_text()
            page.clock.run_for(8100)
            assert hero.locator('h1').inner_text()!=initial, 'slideshow must auto-advance'
            held=hero.locator('h1').inner_text()
            hero.dispatch_event('pointerdown',{'pointerType':'touch','pointerId':7,'isPrimary':True,'clientX':200,'clientY':150})
            page.clock.run_for(9000)
            expect(hero.locator('h1')).to_have_text(held)
            hero.dispatch_event('pointerup',{'pointerType':'touch','pointerId':7,'isPrimary':True,'clientX':200,'clientY':150})
            page.clock.run_for(8100)
            assert hero.locator('h1').inner_text()!=held, 'hold release must resume slideshow'
            expect(hero.get_by_role('button',name='Pause slideshow')).to_have_count(0)
        frame=hero.bounding_box()
        content=hero.locator('.hero-content').bounding_box()
        assert content['y']+content['height']>=frame['y']+frame['height']-2
        assert hero.locator('.hero-content').evaluate("(e)=>parseFloat(getComputedStyle(e).paddingBottom)")<=24
        expect(hero.locator('.feature-progress')).to_be_visible()
        menu=page.get_by_role('button',name='Menu',exact=True)
        nav=page.locator('#main-navigation')
        expect(nav).to_be_hidden()
        menu.click()
        expect(nav).to_be_visible()
        expect(menu).to_have_attribute('aria-expanded','true')
        page.keyboard.press('Escape')
        expect(nav).to_be_hidden()
        expect(menu).to_be_focused()
        no_overflow(page,'home')

        page.goto(URL+'/title/movie%3Aabcdef1234')
        expect(page.get_by_role('heading',name='Downloads',exact=True)).to_be_visible()
        assert page.locator('.detail-actions').evaluate('(a)=>!!(a.compareDocumentPosition(document.querySelector(".details-text")) & Node.DOCUMENT_POSITION_FOLLOWING)'), 'primary actions must precede synopsis'
        expect(page.locator('.release')).to_have_count(3)
        expect(page.locator('.release-size').first).to_be_visible()
        expect(page.locator('.release-meta').get_by_text('Audio: English',exact=True)).to_have_count(3)
        expect(page.locator('.release-sub')).to_have_text('Subtitles indicated')
        assert not any('x265' in t or '720p' in t for t in page.locator('.release-meta').all_text_contents())
        page.get_by_label('Quality',exact=True).select_option('720p')
        expect(page.locator('.release')).to_have_count(2)
        page.get_by_text('More filters',exact=True).click()
        page.get_by_label('Codec',exact=True).select_option('x265')
        expect(page.locator('.release')).to_have_count(1)
        expect(page.locator('.release a')).to_have_attribute('href','https://t.me/EricRohmerBot?start=f_uid_1')
        page.get_by_label('Filename',exact=True).fill('not a match')
        expect(page.locator('.release')).to_have_count(0)
        page.get_by_role('button',name='Clear filters').click()
        expect(page.locator('.release')).to_have_count(3)
        no_overflow(page,'movie')
        page.get_by_role('button',name='Add to My List',exact=True).click()
        expect(page.get_by_role('button',name='Saved to My List — remove')).to_be_visible()
        page.get_by_role('button',name='Menu',exact=True).click()
        page.get_by_role('link',name='My List',exact=True).click()
        expect(page.locator('#main-navigation')).to_be_hidden()
        expect(page.locator('.card')).to_have_count(1)

        page.goto(URL+'/title/movie%3Aabcdef1235')
        expect(page.get_by_role('heading',name='Synthetic Title Only')).to_be_visible()
        expect(page.get_by_role('link',name='Download via Telegram')).to_have_count(1)
        expect(page.get_by_role('link',name='Download via Telegram')).to_have_attribute('href','https://t.me/EricRohmerBot?start=film_abcdef1235')
        expect(page.locator('.downloads')).to_have_count(0)
        no_overflow(page,'title only')

        page.goto(URL+'/title/series%3Aabcdef123456')
        expect(page.get_by_role('heading',name='Seasons',exact=True)).to_be_visible()
        expect(page.locator('.latest-panel h3')).to_have_text('Season 2 · Episode 2')
        expect(page.locator('.quality-row a').first).to_have_attribute('href','https://t.me/Exivum_Series_Bot?start=ws_abcdef123456_1_720p')
        expect(page.locator('.latest-panel a')).to_have_attribute('href','https://t.me/Exivum_Series_Bot?start=ws_abcdef123456_2_e2')
        page.locator('.season summary').nth(1).click()
        expect(page.locator('.season').nth(1).get_by_text('Unknown quality',exact=True)).to_be_visible()
        no_overflow(page,'series')

        page.goto(URL+'/browse/all?genre=Drama')
        expect(page.locator('.card')).to_have_count(2)
        page.get_by_label('Release year').fill('2026')
        page.get_by_label('Decade').select_option('2020')
        expect(page.get_by_label('Release year')).to_have_value('')
        no_overflow(page,'browse')

        search=page.get_by_role('combobox',name='Search films and series')
        search.fill('Synthetic Cinema')
        expect(page.get_by_role('option',name=re.compile("Synthetic Cinema"))).to_be_visible()
        search.press('ArrowDown')
        search.press('Enter')
        expect(page.get_by_role('heading',name='Synthetic Cinema',exact=True)).to_be_visible()
        page.get_by_role('link',name='Test Director',exact=True).click()
        expect(page.get_by_role('heading',name='Test Director',exact=True)).to_be_visible()
        expect(page.get_by_role('link',name=re.compile('Synthetic Cinema'))).to_be_visible()
        page.go_back()
        expect(page.get_by_role('heading',name='Synthetic Cinema',exact=True)).to_be_visible()

        page.get_by_role('button',name='Menu',exact=True).click()
        page.get_by_role('link',name='Movies',exact=True).click()
        expect(page.locator('#main-navigation')).to_be_hidden()
        expect(page.get_by_label('Sort by')).to_have_value('popular')

        page.get_by_role('button',name='Menu',exact=True).click()
        page.get_by_role('link',name='Awards',exact=True).click()
        expect(page.locator('#main-navigation')).to_be_hidden()
        expect(page.locator('.award-card')).to_have_count(18)
        expect(page.get_by_role('link',name='Oppenheimer, 2024',exact=True)).to_have_attribute('href','/title/movie%3Aabcdef1236')
        expect(page.get_by_role('link',name='Anora, 2025, search titles')).to_have_attribute('href','/browse/movie?q=Anora&year=2024')
        assert all('Film:' not in t for t in page.locator('.award-caption').all_text_contents())
        no_overflow(page,'awards')
        page.get_by_role('link',name='Cannes',exact=True).click()
        expect(page.get_by_role('heading',name='Cannes top prize winners')).to_be_visible()
        expect(page.get_by_role('link',name='Cannes',exact=True)).to_have_attribute('aria-current','page')
        page.get_by_role('link',name='Next →').click()
        expect(page.get_by_text('Page 2',exact=True)).to_be_visible()
        no_overflow(page,'Cannes second page')
        page.get_by_role('button',name='Menu',exact=True).click()
        page.get_by_role('link',name='Discover',exact=True).click()
        expect(page.get_by_role('heading',name='Discover',exact=True)).to_be_visible()
        expect(page.locator('.collection-tile')).to_have_count(18)
        no_overflow(page,'discover')
        page.get_by_role('link',name=re.compile('French New Wave')).click()
        expect(page.get_by_role('heading',name='French New Wave',exact=True)).to_be_visible()
        expect(page.locator('.collection-film')).to_have_count(18)
        expect(page.locator('.collection-film').filter(has_text='Breathless')).to_have_attribute('href','/browse/movie?q=Breathless&year=1960')
        no_overflow(page,'French New Wave')
        page.goto(URL+'/discover/sight-and-sound?page=1')
        expect(page.get_by_role('heading',name='Sight & Sound Top 100')).to_be_visible()
        expect(page.locator('.collection-film .award-year').nth(2)).to_have_text('21')
        expect(page.locator('.collection-film .award-year').nth(3)).to_have_text('21')
        no_overflow(page,'critics poll')
        page.goto(URL+'/latest')
        expect(page.get_by_role('heading',name='Latest episodes',exact=True)).to_be_visible()
        no_overflow(page,'latest episodes')
        page.goto(URL+'/new-releases')
        expect(page.get_by_role('heading',name='New film releases',exact=True)).to_be_visible()
        no_overflow(page,'new releases')
        page.goto(URL+'/admin')
        expect(page.get_by_label('Admin token',exact=True)).to_be_visible()
        assert not errors,errors
        page.close()
        print(f'{width}px: home, swipe, downloads, watchlist, season links, browse, suggestions, awards, latest, admin, and no overflow PASS')
    browser.close()
