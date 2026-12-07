import asyncio, urllib.request
from playwright.async_api import async_playwright
OK=[];BAD=[]
def check(n,c,x=''):
    (OK if c else BAD).append(n); print(('  ✓ ' if c else '  ✗ ')+n, '' if c else x)
import os
WRAP=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','docs','index.html'),encoding='utf8').read()
def fwd(route, req):
    u=req.url.replace('https://script.google.com/macros/s/AKfycbxtuH9gSEF7oBqmh7SoOdsQ42dHD4XHzy1PbWKQM9LbLcUO_siYjxpcF4DXq2MmXpq2/exec','http://localhost:8765/')
    if '/rpc/' in u: u='http://localhost:8765/rpc/'+u.split('/rpc/')[1]
    r=urllib.request.Request(u, data=req.post_data_buffer, method=req.method)
    try: resp=urllib.request.urlopen(r); body=resp.read(); ct=resp.headers.get('content-type','text/html')
    except Exception as e: body=b'err'; ct='text/plain'
    asyncio.ensure_future(route.fulfill(status=200, body=body, headers={'content-type':ct}))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        c=await b.new_context(viewport={'width':1300,'height':800}); pg=await c.new_page()
        await c.route('https://script.google.com/**', lambda r,q: fwd(r,q))
        await c.route('https://mj1678.github.io/FireSafetyPlan/**', lambda r,q: asyncio.ensure_future(r.fulfill(status=200, body=WRAP, headers={'content-type':'text/html; charset=utf-8'})))
        # block the app's own storage inside the frame to simulate Safari-like blocking: wrapper must carry the theme
        await c.add_init_script("if(location.hostname==='script.google.com'){Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}});Object.defineProperty(document,'cookie',{get(){return ''},set(v){}});}")
        await pg.goto('https://mj1678.github.io/FireSafetyPlan/'); fr=pg.frame_locator('iframe')
        await fr.locator('#lgLight').wait_for(timeout=20000)
        th=lambda: pg.evaluate("document.querySelector('iframe').contentDocument ? 1 : 0")
        await fr.locator('#lgLight').click(); await pg.wait_for_timeout(400)
        check('wrapper stored theme from app message', await pg.evaluate("localStorage.getItem('fp_theme')")=='light')
        await pg.reload(); await fr.locator('#lgLight').wait_for(timeout=20000); await pg.wait_for_timeout(500)
        t=await fr.locator('html').get_attribute('data-theme')
        check('app (storage blocked) gets theme from wrapper after reload', t=='light', str(t))
        await fr.locator('#lgDark').click(); await pg.wait_for_timeout(300)
        await pg.reload(); await fr.locator('#lgLight').wait_for(timeout=20000); await pg.wait_for_timeout(500)
        check('switching back to dark is carried too', await fr.locator('html').get_attribute('data-theme')=='dark')
        # passes through ?s= and doesn't duplicate theme param
        await pg.goto('https://mj1678.github.io/FireSafetyPlan/?s=abc&theme=light'); await pg.wait_for_timeout(1500)
        src=await pg.evaluate("document.querySelector('iframe').src")
        check('?s= preserved, theme not duplicated, embed flag added', src.endswith('?s=abc&theme=light&embed=1') , src)
        # logout from inside the embed: the wrapper reloads the frame, login shown, wrapper stays
        await pg.goto('https://mj1678.github.io/FireSafetyPlan/'); await fr.locator('#lgUser').wait_for(timeout=20000)
        await fr.locator('#lgUser').fill('admin'); await fr.locator('#lgPass').fill('Adm1nPass9'); await fr.locator('.lgform button[type=submit]').click()
        await fr.locator('#userChip').wait_for(timeout=25000)
        await fr.locator('#userChip').click(); await fr.locator('.usermenu .um-b:has-text("ออกจากระบบ")').click()
        await fr.locator('#lgUser').wait_for(timeout=9000)
        check('logout inside GitHub Pages embed → login shown, wrapper page unchanged', pg.url.startswith('https://mj1678.github.io/FireSafetyPlan'), pg.url)
        # share link through the GitHub Pages wrapper opens the viewer directly (no login)
        tok = urllib.request.urlopen('http://localhost:8765/debug/token').read().decode()
        await pg.goto('https://mj1678.github.io/FireSafetyPlan/?s=' + tok)
        await fr.locator('#topbar').wait_for(timeout=25000); await pg.wait_for_timeout(800)
        check('share link via Pages: viewer opens without login', await fr.locator('#lgUser').count()==0 and await fr.locator('body.share').count()==1)
        await b.close()
    print(f"\nPASS {len(OK)} FAIL {len(BAD)}")
asyncio.run(main())
