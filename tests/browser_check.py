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
        page.goto(URL)
        expect(page.get_by_role('heading',name='Latest episodes')).to_be_visible()
        expect(page.get_by_role('heading',name='Popular movies')).to_be_visible()
        expect(page.get_by_role('heading',name='Popular series')).to_be_visible()
        headings=page.locator('#app section > .section-head h2').all_text_contents()
        assert headings[:4]==['Latest episodes','New film releases','Popular movies','Popular series'],headings
        ids=page.locator('.rail .card').evaluate_all('(els)=>els.map(e=>e.getAttribute("href"))')
        assert len(ids)==len(set(ids)), 'duplicate homepage title cards'
        expect(page.get_by_text('Synthetic Title Only',exact=True)).to_have_count(0)
        hero=page.locator('.feature-frame')
        first=hero.locator('h1').inner_text()
        hero.dispatch_event('pointerdown',{'pointerType':'touch','pointerId':1,'clientX':300,'clientY':150})
        hero.dispatch_event('pointerup',{'pointerType':'touch','pointerId':1,'clientX':90,'clientY':155})
        assert hero.locator('h1').inner_text()!=first,'swipe must advance feature'
        page.wait_for_timeout(470)
        page.get_by_role('button',name='Previous featured title').click()
        expect(hero.locator('h1')).to_have_text(first)
        expect(page.get_by_role('button',name='Previous featured title')).to_be_focused()
        no_overflow(page,'home')

        page.goto(URL+'/title/movie%3Aabcdef1234')
        expect(page.get_by_role('heading',name='Downloads',exact=True)).to_be_visible()
        assert page.locator('.detail-actions').evaluate('(a)=>!!(a.compareDocumentPosition(document.querySelector(".details-text")) & Node.DOCUMENT_POSITION_FOLLOWING)'), 'primary actions must precede synopsis'
        expect(page.locator('.release')).to_have_count(3)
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
        page.get_by_role('link',name='My List',exact=True).click()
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
        page.get_by_role('link',name='Movies',exact=True).click()
        expect(page.get_by_label('Sort by')).to_have_value('popular')

        page.get_by_role('link',name='Awards',exact=True).click()
        expect(page.locator('.award-card')).to_have_count(18)
        expect(page.get_by_role('link',name='Oppenheimer, 2024',exact=True)).to_have_attribute('href','/title/movie%3Aabcdef1236')
        expect(page.get_by_role('link',name='Anora, 2025, search titles')).to_have_attribute('href','/browse/movie?q=Anora&year=2024')
        no_overflow(page,'awards')
        page.get_by_role('link',name='Cannes',exact=True).click()
        expect(page.get_by_role('heading',name='Cannes top prize winners')).to_be_visible()
        expect(page.get_by_role('link',name='Cannes',exact=True)).to_have_attribute('aria-current','page')
        page.get_by_role('link',name='Next →').click()
        expect(page.get_by_text('Page 2',exact=True)).to_be_visible()
        no_overflow(page,'Cannes second page')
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
