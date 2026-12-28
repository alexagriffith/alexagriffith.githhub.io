# This test never sends a vote to the public tally. It adds only the trial query.
import sys, os, re
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
url=sys.argv[1]
assert url.endswith('/bot/')
assert urlsplit(url).hostname in ('127.0.0.1','alexagriffith.com')
assert int(__import__('time').time())<1798588800, 'The temporary trial endpoint has expired'
api=re.search(r"const endpoint = '([^']+)'",Path('bot/poll.js').read_text())[1]

def trial(r):
 req=r.request
 if req.url.split('?')[0]!=api or parse_qs(urlsplit(req.url).query).get('trial')!=['1']:
  return r.abort()
 assert not req.headers.get('cookie') and not req.headers.get('referer')
 if req.method=='POST': posts.append(req.post_data.split(':')[0])
 r.continue_()
posts=[]
def state(p):
 p.wait_for_function("document.querySelector('#status').textContent!=='Loading votes…' || !document.querySelector('#retry').hidden",timeout=33000)
 assert p.locator('#retry').is_hidden(),p.locator('#status').inner_text()
 expect(p.locator('#total')).to_be_hidden()
 assert not re.search(r'\b[\d,]+\s+votes?\b',p.locator('body').inner_text(),re.I)
 return p.locator('.choices button span').all_text_contents()
with sync_playwright() as pw:
 pages=[]
 for kind,w,h in [('chromium',1280,800),('webkit',390,844)]:
  b=getattr(pw,kind).launch(headless=True,executable_path=os.getenv(kind.upper()+'_BIN'))
  p=b.new_page(viewport=dict(width=w,height=h),has_touch=w<600)
  p.set_default_timeout(34000)
  p.on('console',lambda m:print('console',m.type,m.text[:115]) if m.type=='error' else None)
  p.on('pageerror',lambda e:print('client error',str(e)[:115]))
  # Set the query before dispatch. Rewriting a POST in route.continue_ can
  # alter the response after the Apps Script redirect in Chromium.
  p.add_init_script("""{
    const original = window.fetch.bind(window);
    window.fetch = (input, options) => {
      const url = new URL(input);
      if (url.hostname === 'script.google.com') url.searchParams.set('trial','1');
      return original(url, options);
    };
  }""")
  p.route('https://script.google.com/**',trial)
  p.goto(url,wait_until='domcontentloaded')
  print(kind,url,'before',state(p),flush=True)
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  pages.append(p)
 a,b=pages
 n=state(a)
 assert n==state(b)
 for p,vote in [(a,'human'),(b,'bot')]:
  button=p.locator('button[value='+vote+']')
  if p==a: button.focus();p.keyboard.press('Enter');p.keyboard.press('Enter')
  else:button.tap()
  p.wait_for_function("document.querySelector('#status').textContent.startsWith('You voted') || !document.querySelector('#retry').hidden")
  print(p.locator('#status').inner_text(),p.locator('.choices button span').all_text_contents(),flush=True)
  latest=state(p)
  assert button.get_attribute('aria-pressed')=='true'
  assert p.locator('.choices button:disabled').count()==2
 for p in pages:
  p.reload(wait_until='domcontentloaded')
  assert state(p)==latest
  assert p.locator('.choices button[aria-pressed=true]').count()==1
  print('after reload',p.locator('#status').inner_text(),p.locator('.choices button span').all_text_contents(),flush=True)
  assert abs(sum(float(x.strip('%')) for x in p.locator('.choices button span').all_text_contents())-100)<.001
 assert posts==['human','bot'],posts
 print('PASS: only two isolated trial votes')
 for p in pages:p.context.browser.close()
