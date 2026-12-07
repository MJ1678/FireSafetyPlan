import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
URL='http://localhost:8765/'
async def newpg(b, w=1400, h=860, init=None):
    c = await b.new_context(viewport={'width':w,'height':h}); pg = await c.new_page()
    if init: await pg.add_init_script(init)
    errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); return c, pg, errs
async def do_logout(pg):
    await pg.click('#userChip'); await pg.click('.usermenu .um-b:has-text("ออกจากระบบ")')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        # 1 normal
        c, pg, e = await newpg(b); await _login(pg)
        await do_logout(pg); await pg.wait_for_timeout(150)
        check('1a logout started (token cleared immediately)', await pg.evaluate("localStorage.getItem('fp_auth')===null && sessionStorage.getItem('fp_auth')===null"))
        await pg.wait_for_selector('#lgUser', timeout=5000)
        check('1b normal logout → login screen', True)
        check('1c token gone from storage', await pg.evaluate("localStorage.getItem('fp_auth')===null && sessionStorage.getItem('fp_auth')===null"))
        await c.close()
        # 2 IndexedDB clear hangs forever
        c, pg, e = await newpg(b); await _login(pg)
        await pg.evaluate("(()=>{FP.idb.clear = function(){ return new Promise(function(){}); }; return 1})()")
        await do_logout(pg); await pg.wait_for_selector('#lgUser', timeout=6000)
        check('2 idb hang does not block logout', True)
        await c.close()
        # 3 like Apps Script: sandboxed iframe inside a top page. 3a: top navigation by user activation is allowed → whole page goes to the app (login)
        SB = "allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"
        async def sandboxed(sb):
            c = await b.new_context(viewport={'width':1400,'height':860}); pp = await c.new_page()
            await pp.set_content('<iframe id=f sandbox="%s" src="%s" style="width:1380px;height:840px;border:0"></iframe>' % (sb, URL))
            fr = pp.frame_locator('#f'); await fr.locator('#lgUser').wait_for(); await fr.locator('#lgUser').fill('admin'); await fr.locator('#lgPass').fill('Adm1nPass9')
            await fr.locator('.lgform button[type=submit]').click(); await fr.locator('#userChip').wait_for(timeout=25000)
            return c, pp, fr
        c, pp, fr = await sandboxed(SB)
        await fr.locator('#userChip').click(); await fr.locator('.usermenu .um-b:has-text("ออกจากระบบ")').click()
        await pp.wait_for_selector('#lgUser', timeout=8000)
        check('3a sandboxed (top-nav by activation): top page navigated to the app login immediately', pp.url.startswith('http://localhost:8765') and await pp.locator('#lgUser').count()==1, pp.url)
        check('3a2 token gone', await pp.evaluate("localStorage.getItem('fp_auth')===null && sessionStorage.getItem('fp_auth')===null"))
        await c.close()
        # 3b top navigation blocked entirely → fallback loads the login inside the frame
        c, pp, fr = await sandboxed("allow-scripts allow-same-origin allow-forms")
        await fr.locator('#userChip').click(); await fr.locator('.usermenu .um-b:has-text("ออกจากระบบ")').click()
        await fr.locator('#lgUser').wait_for(timeout=9000)
        check('3b top navigation blocked: fallback shows login in the frame', pp.url=='about:blank')
        await c.close()
        # 3c cache clearing is deferred to next boot via flag, and honoured
        c, pg, e = await newpg(b); await _login(pg)
        await pg.evaluate("(()=>{localStorage.setItem('fp_clear_cache','1'); window.__cleared=0; return 1})()")
        await pg.reload(); await pg.wait_for_selector('#lgUser, #topbar', state='attached'); await pg.wait_for_timeout(800)
        check('3c next boot consumes fp_clear_cache flag', await pg.evaluate("localStorage.getItem('fp_clear_cache')===null"))
        await c.close()
        # 4 late token save (e.g. a ping answered after logout started) must not log the user back in
        c, pg, e = await newpg(b); await _login(pg)
        await pg.evaluate("FP.clearStoredToken(); FP.AUTH.loggingOut=true; FP.saveToken('zzz',0,true); FP.saveToken('yyy',0,false)")
        check('4 saveToken ignored while logging out', await pg.evaluate("localStorage.getItem('fp_auth')===null && sessionStorage.getItem('fp_auth')===null"))
        await c.close()
        # 5 sessionStorage blocked: remembered login in localStorage still cleared
        c, pg, e = await newpg(b, init="Object.defineProperty(window,'sessionStorage',{get(){throw new Error('blocked')}})")
        await pg.wait_for_selector('#lgUser'); await pg.fill('#lgUser','admin'); await pg.fill('#lgPass','Adm1nPass9')
        await pg.check('.remember input') if await pg.locator('.remember input').count() else None
        await pg.click('.lgform button[type=submit]'); await pg.wait_for_function("window.FP && FP.S.img", timeout=25000)
        had = await pg.evaluate("localStorage.getItem('fp_auth')!==null")
        await do_logout(pg); await pg.wait_for_selector('#lgUser', timeout=6000)
        check('5 blocked sessionStorage: remembered token still removed', await pg.evaluate("localStorage.getItem('fp_auth')===null"), 'had='+str(had))
        await pg.reload(); await pg.wait_for_selector('#lgUser', timeout=6000)
        check('5b still logged out after another reload', True)
        await c.close()
        # 6 double click on logout is harmless
        c, pg, e = await newpg(b); await _login(pg)
        await pg.evaluate("FP.logout(); FP.logout();"); await pg.wait_for_selector('#lgUser', timeout=6000)
        check('6 double logout ok', await pg.locator('.logout-busy').count()==0)
        await c.close()
        # 7 unsaved edits still ask first
        c, pg, e = await newpg(b); await _login(pg)
        await pg.evaluate("(()=>{FP.hasPending = function(){ return true; }; return 1})()")
        await do_logout(pg); await pg.wait_for_timeout(500)
        check('7 pending edits → confirm dialog (no logout yet)', await pg.locator('.md:has-text("ยังมีการแก้ไข")').count()>=1 and await pg.locator('.logout-busy').count()==0)
        await c.close()
        await b.close()
    print(f"\nPASS {len(OK)} FAIL {len(BAD)}")
asyncio.run(main())
