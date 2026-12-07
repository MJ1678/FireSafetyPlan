import asyncio
from lg import _login
from playwright.async_api import async_playwright
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
URL='http://localhost:8765/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pg = await ctx.new_page(); errs=[]
        pg.on('console', lambda m: errs.append(m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text and '404' not in m.text and 'fonts.g' not in m.text and 'Failed to load resource' not in m.text else None)
        pg.on('pageerror', lambda e: errs.append('[pageerror] '+str(e)))
        # slow RPC (except polling/saving) so we can observe busy states
        slowset=set()
        async def slowh(route):
            body = route.request.post_data or ''
            if any(n in body for n in slowset): await asyncio.sleep(1.4)
            await route.continue_()
        await pg.route('**/rpc/**', slowh)
        await pg.goto(URL); await _login(pg); await pg.wait_for_function("FP.S.img && FP.S.cur"); await pg.wait_for_timeout(700)
        check('phone mode', await pg.evaluate("document.body.classList.contains('phone')"))
        # --- switch to desktop, then get back
        await pg.click('#btnMoreTop'); await pg.wait_for_timeout(350)
        await pg.evaluate("[...document.querySelectorAll('#moreSheet .seg button')].find(b=>/เดสก์ท็อป/.test(b.textContent)).click()"); await pg.wait_for_timeout(400)
        check('desktop mode active', not await pg.evaluate("document.body.classList.contains('phone')"))
        await pg.screenshot(path='b_desktop_on_phone.png')
        check('back pill visible on narrow desktop mode', await pg.locator('#phoneBack').is_visible())
        await pg.tap('#phoneBack'); await pg.wait_for_timeout(400)
        check('pill returns to phone mode', await pg.evaluate("document.body.classList.contains('phone')") and await pg.locator('#phoneBack').count()==0)
        # chip menu route
        await pg.evaluate("FP.setPhoneMode('off')"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#userChip').scrollIntoView({inline:'end'})")
        await pg.evaluate("document.querySelector('#userChip').click()"); await pg.wait_for_timeout(300)
        check('chip menu has screen-mode switch', await pg.locator('.usermenu .um-seg [data-m]').count()==2 and await pg.locator('.usermenu .um-seg button').count()==5)
        await pg.screenshot(path='b_chipmenu.png')
        await pg.evaluate("[...document.querySelectorAll('.usermenu .um-seg button')].find(b=>/โทรศัพท์/.test(b.textContent)).click()"); await pg.wait_for_timeout(300)
        check('chip menu switch returns to phone', await pg.evaluate("document.body.classList.contains('phone') && FP.phoneMode()==='on'"))
        await pg.evaluate("FP.setPhoneMode('auto')")
        # wide desktop + mode off: no pill
        await pg.set_viewport_size({'width':1400,'height':900}); await pg.wait_for_timeout(300)
        await pg.evaluate("FP.setPhoneMode('off')"); await pg.wait_for_timeout(200)
        check('no pill on wide screen', await pg.locator('#phoneBack').count()==0)
        await pg.evaluate("FP.setPhoneMode('auto')"); await pg.set_viewport_size({'width':390,'height':844}); await pg.wait_for_timeout(300)

        # --- busy: slow the rpc, click refresh in more menu
        slowset.add('api_bootstrap')
        await pg.click('#btnMoreTop'); await pg.wait_for_timeout(350)
        await pg.click('#moreSheet #btnRefresh')
        await pg.wait_for_timeout(450)
        check('top progress bar shows while waiting', await pg.evaluate("document.body.classList.contains('net-busy') && getComputedStyle(document.querySelector('#topProg')).opacity>0.5"))
        await pg.screenshot(path='b_busy.png')
        await pg.wait_for_timeout(1500)
        check('progress bar hides after done', not await pg.evaluate("document.body.classList.contains('net-busy')"))
        check('no stuck busy buttons', await pg.evaluate("document.querySelectorAll('.is-busy').length")==0)
        slowset.discard('api_bootstrap')
        # explicit: button spinner via api triggered by click (settings → listUsers is slow)
        await pg.evaluate("FP.setPhoneMode('off')"); await pg.set_viewport_size({'width':1500,'height':900}); await pg.wait_for_timeout(400)
        slowset.add('api_listUsers')
        await pg.click('#btnSettings'); await pg.wait_for_selector('.mtabs'); await pg.click('.mtabs button[data-k=users]'); await pg.wait_for_timeout(400)
        check('skeleton shown while loading users', await pg.locator('.skelbox .skel').count()>=3)
        await pg.screenshot(path='b_skel.png')
        await pg.wait_for_selector('table.users', timeout=6000)
        check('skeleton replaced by table', await pg.locator('.skelbox').count()==0)
        slowset.discard('api_listUsers')
        await pg.keyboard.press('Escape')
        # button spinner: slow saveConfig via settings general save
        slowset.add('api_saveConfig')
        await pg.click('#btnSettings'); await pg.wait_for_selector('.mtabs'); await pg.wait_for_timeout(300)
        await pg.click('.md-f .btn.pri:has-text("บันทึกตั้งค่า")'); await pg.wait_for_timeout(400)
        check('clicked save button shows spinner', await pg.evaluate("!!document.querySelector('.md-f .btn.pri.is-busy')"))
        await pg.screenshot(path='b_btn.png')
        await pg.wait_for_timeout(1500)
        check('no stuck busy buttons (2)', await pg.evaluate("document.querySelectorAll('.is-busy').length")==0)
        check('no console errors', not errs, str(errs[:3]))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
