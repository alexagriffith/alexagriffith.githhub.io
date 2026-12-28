"""Run from repo root. Every poll request is intercepted, no online votes."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os
import re
import uuid

base = 'http://127.0.0.1:8764/bot/'
sample = Path('bot/index.html').read_text()
assert 'Preview in this tab' not in sample
assert not re.search(r'analytics|<iframe|mailto:|tracking', sample)
js = Path('bot/poll.js').read_text()
assert not re.search(r'document.cookie|fingerprint|authorization|password|api_key|access_token', js, re.I)

def lum(color):
    rgb = [int(color[i:i+2], 16) / 255 for i in (0, 2, 4)]
    linear = [v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in rgb]
    return sum(x*y for x,y in zip(linear,[.2126,.7152,.0722]))

for fg,bg in [('192e91','e5ebff'), ('a41557','ffe2f1'), ('555475','faf8ff'), ('293fa4','ffffff'),
              ('192e91','ffffff'), ('a41557','ffffff')]:
    assert (lum(bg)+.05)/(lum(fg)+.05) > 4.5
print('PASS contrast')

with sync_playwright() as pw:
    opts = {}
    if os.getenv('CHROMIUM_BIN'):
        opts['executable_path'] = os.environ['CHROMIUM_BIN']
    browser = pw.chromium.launch(headless=True, **opts)
    for mode in ['zero','rounding','offline','server','dropped','timeout','busy','expired','stale','missing','old','blocked']:
        page = browser.new_page(viewport={'width':390,'height':844}, reduced_motion='reduce')
        page.set_default_timeout(4000)
        posts,errors = [],[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        if mode=='blocked':
            page.add_init_script("for (const k of ['localStorage','sessionStorage']) Object.defineProperty(window,k,{get(){throw Error('blocked')}})")
        if mode=='timeout':
            page.add_init_script("const later=window.setTimeout; window.setTimeout=(fn,ms)=>later(fn,ms===10000?60:ms)")
        def serve(route):
            req = route.request
            if req.url.startswith('http://127.0.0.1:8764/'):
                if req.url==base and mode in ['missing','old']:
                    return route.fulfill(content_type='text/html', body=sample.replace(re.search(r'<time datetime="([^"]+)"',sample)[1],'2001-01-01T00:00:00Z' if mode=='old' else ''))
                return route.continue_()
            assert req.url.startswith('https://script.google.com/macros/s/')
            assert not req.headers.get('cookie') and not req.headers.get('referer')
            if mode=='offline':return route.abort()
            if mode=='server':return route.fulfill(status=503)
            if req.method=='GET':
                n = 0 if mode=='zero' else 1
                return route.fulfill(json={'ticket':str(uuid.uuid4()),'human':n,'bot':2*n})
            posts.append(req.post_data)
            if mode=='dropped' and len(posts)==1:return route.abort()
            if mode=='timeout':
                import time
                time.sleep(.12)
                return route.abort()
            if mode in ['busy','expired']:return route.fulfill(json={'error':'limit' if mode=='busy' else mode})
            return route.fulfill(json={'vote':'human','human':1 if mode=='stale' else 2,'bot':0 if mode=='stale' else 2})
        page.route('**/*',serve)
        page.goto(base,wait_until='domcontentloaded')
        page.evaluate('document.fonts.ready')
        first = page.locator('[value=human]')
        if mode in ['server','offline']:
            expect(page.locator('#retry')).to_be_visible()
            assert first.is_disabled() and not posts
        else:
            expect(first).to_be_enabled()
            if mode=='zero':
                assert not page.locator('button span:visible').count()
                for w in [320,360,375,390,412,768,815,816,900,1280,1440]:
                    page.set_viewport_size(dict(width=w,height=800))
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
                    for elem in page.locator('a,.choices button').all():
                        assert elem.bounding_box()['height']>=44
            if mode=='rounding':
                assert page.locator('button span').all_text_contents()==['33.3%','66.7%']
            if mode=='old': assert 'Last X follower snapshot' in page.locator('.goal p').inner_text()
            if mode=='missing': assert page.locator('progress').is_hidden()
            first.focus()
            page.keyboard.press('Space')
            page.keyboard.press('Space')
            if mode in ['stale','timeout','busy','expired']:
                expect(page.locator('#retry')).to_be_visible()
                assert 'You voted' not in page.locator('#status').inner_text()
            else:
                expect(page.locator('#status')).to_have_text('You voted HUMAN')
                assert first.is_disabled() and page.locator('[value=bot]').is_disabled()
            assert len(posts)==(2 if mode in ['timeout','dropped'] else 1) and len(set(posts))==1
        assert not page.locator('#total').count()
        assert not re.search(r'\b[\d,]+\s+votes?\b', page.locator('body').inner_text(), re.I)
        assert not errors,errors
        print('PASS',mode,flush=True)
        page.close()
    browser.close()
