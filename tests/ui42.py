import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
URL='http://localhost:8765/'
async def login(pg, remember):
    await pg.wait_for_selector('#lgUser', timeout=15000)
    await pg.fill('#lgUser','admin'); await pg.fill('#lgPass','Adm1nPass9')
    if remember: await pg.check('#lgRem')
    await pg.click('.lgform button[type=submit]'); await pg.wait_for_function("window.FP && FP.S.img", timeout=25000)
async def state(pg):
    # 'app' = logged in straight away, 'login' = login form
    try:
        await pg.wait_for_function("(window.FP && FP.S && FP.S.img) || document.querySelector('#lgUser')", timeout=20000)
    except Exception: return 'timeout'
    return await pg.evaluate("(window.FP && FP.S && FP.S.img) ? 'app' : 'login'")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        # A) remember ticked
        c = await b.new_context(viewport={'width':1300,'height':800}); pg = await c.new_page(); await pg.goto(URL); await login(pg, True)
        check('A1 remember: token in localStorage, not sessionStorage', await pg.evaluate("!!localStorage.getItem('fp_auth') && !sessionStorage.getItem('fp_auth')"))
        pg2 = await c.new_page(); await pg2.goto(URL)
        check('A2 remember: a NEW tab/window is logged in without asking', await state(pg2)=='app')
        await pg.reload(); check('A3 remember: reload stays logged in', await state(pg)=='app')
        exp = await pg.evaluate("JSON.parse(localStorage.getItem('fp_auth')).exp - Date.now()/1000")
        check('A4 remember: expiry ~ rememberDays (30 d) not session hours', 25*86400 < exp < 31*86400, str(exp/86400))
        # browser restart = new context with the same storage state
        st = await c.storage_state()
        c2 = await b.new_context(storage_state=st, viewport={'width':1300,'height':800}); pg3 = await c2.new_page(); await pg3.goto(URL)
        check('A5 remember: after closing and reopening the browser still logged in', await state(pg3)=='app')
        await c2.close()
        # storage blocked in the frame (Safari/ITP style): sessionStorage/localStorage throw
        c3 = await b.new_context(viewport={'width':1300,'height':800})
        await c3.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}});Object.defineProperty(window,'sessionStorage',{get(){throw new Error('blocked')}});")
        pg4 = await c3.new_page(); await pg4.goto(URL); await login(pg4, True)
        await pg4.reload()
        check('A6 remember with localStorage blocked: still stays logged in after reload (cookie fallback)', await state(pg4)=='app')
        await c3.close()
        await c.close()
        # B) not ticked
        c = await b.new_context(viewport={'width':1300,'height':800}); pg = await c.new_page(); await pg.goto(URL); await login(pg, False)
        check('B1 no remember: token only in sessionStorage', await pg.evaluate("!localStorage.getItem('fp_auth') && !!sessionStorage.getItem('fp_auth')"))
        await pg.reload(); check('B2 no remember: reload of the same tab stays logged in', await state(pg)=='app')
        pg2 = await c.new_page(); await pg2.goto(URL)
        check('B3 no remember: a new tab asks for login', await state(pg2)=='login')
        st = await c.storage_state(); c2 = await b.new_context(storage_state=st); pg3 = await c2.new_page(); await pg3.goto(URL)
        check('B4 no remember: reopened browser asks for login', await state(pg3)=='login')
        await c2.close(); await c.close()
        # C) logout clears a remembered login
        c = await b.new_context(viewport={'width':1300,'height':800}); pg = await c.new_page(); await pg.goto(URL); await login(pg, True)
        await pg.click('#userChip'); await pg.wait_for_timeout(300)
        await pg.click('text=ออกจากระบบ'); await pg.wait_for_timeout(1500)
        pg2 = await c.new_page(); await pg2.goto(URL)
        check('C1 after logout a new tab asks for login (remember cleared)', await state(pg2)=='login')
        await c.close(); await b.close()
    print('PASS', len(OK), 'FAIL', len(BAD))
asyncio.run(main())
