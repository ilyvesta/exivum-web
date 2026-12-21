"""Optional local Chromium check; run browser_fixture.mjs in another terminal first."""
from playwright.sync_api import sync_playwright, expect
import os
URL='http://127.0.0.1:8789'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox'])
    for width in (390,1280):
        page=browser.new_page(viewport={'width':width,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(URL);expect(page.get_by_role('heading',name='New to Exivum Catalogue')).to_be_visible();expect(page.get_by_role('heading',name='Latest episodes')).to_be_visible()
        headings=page.locator('#app section > .section-head h2').all_text_contents()
        assert headings[:4]==['Latest episodes','New film releases','Popular movies','Popular series'],headings
        assert 'New to Exivum Catalogue' in headings[4:]
        recent=page.locator('[aria-label="New to Exivum Catalogue"]')
        expect(recent.locator('.card')).to_have_count(2)
        expect(recent.get_by_text('Synthetic Title Only')).to_have_count(0)
        hero=page.locator('.feature-frame');first=hero.locator('h1').inner_text()
        hero.dispatch_event('pointerdown',{'pointerType':'touch','pointerId':1,'clientX':300,'clientY':150})
        hero.dispatch_event('pointerup',{'pointerType':'touch','pointerId':1,'clientX':90,'clientY':155})
        assert hero.locator('h1').inner_text()!=first,'swipe must advance feature'
        page.wait_for_timeout(470)
        page.get_by_role('button',name='Previous featured title').click();expect(hero.locator('h1')).to_have_text(first)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'home horizontal overflow'
        page.get_by_role('link',name='Synthetic Cinema').first.click();expect(page.get_by_role('heading',name='Available downloads')).to_be_visible();expect(page.locator('.release')).to_have_count(3)
        page.get_by_role('button',name='720p (2)',exact=True).click();expect(page.locator('.release')).to_have_count(2)
        page.get_by_role('button',name='x265 (1)',exact=True).click();expect(page.locator('.release')).to_have_count(1);expect(page.locator('.release a')).to_have_attribute('href','https://t.me/EricRohmerBot?start=f_uid_1')
        page.get_by_role('searchbox',name='Search files').fill('not a match');expect(page.locator('.release')).to_have_count(0)
        page.get_by_role('searchbox',name='Search files').fill('');expect(page.locator('.release')).to_have_count(1)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'movie horizontal overflow'
        page.get_by_role('button',name='+ My List',exact=True).click();expect(page.get_by_role('button',name='✓ Saved to My List')).to_be_visible();page.get_by_role('link',name='My List',exact=True).click();expect(page.locator('.card')).to_have_count(1)
        page.goto(URL+'/title/movie%3Aabcdef1235');expect(page.get_by_role('heading',name='Synthetic Title Only')).to_be_visible();expect(page.get_by_role('link',name='Download',exact=True).first).to_have_attribute('href','https://t.me/EricRohmerBot?start=film_abcdef1235');expect(page.locator('.release')).to_have_count(0);expect(page.get_by_text('Individual release lists have not yet been imported',exact=False)).to_be_visible()
        page.goto(URL+'/title/series%3Aabcdef123456');expect(page.get_by_role('heading',name='Available seasons')).to_be_visible();expect(page.get_by_text('3 of 3 indexed episodes')).to_be_visible();expect(page.locator('.latest-panel').get_by_role('link',name='Download',exact=True)).to_have_attribute('href','https://t.me/Exivum_Series_Bot?start=ws_abcdef123456_2_e2');expect(page.locator('.quality-row a').first).to_have_attribute('href','https://t.me/Exivum_Series_Bot?start=ws_abcdef123456_1_720p')
        page.locator('summary').nth(1).click();expect(page.get_by_text('Unknown quality',exact=True).last).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'series horizontal overflow'
        page.goto(URL+'/browse/all?genre=Drama');expect(page.locator('.card')).to_have_count(2)
        page.get_by_role('searchbox',name='Search catalogue').fill('Synthetic Cinema');page.locator('#search button').click();expect(page.locator('.card')).to_have_count(1)
        assert not errors,errors;page.close();print(f'{width}px: homepage, movie filters, exact link, season coverage, latest link, genre, search, no horizontal overflow PASS')
    browser.close()

