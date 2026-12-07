import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
HSE='Health, Safety & Environmental'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1500,'height':900}); pg = await ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await pg.wait_for_selector('#lgUser'); await pg.wait_for_timeout(400)
        check('login: default footer text', HSE == (await pg.locator('.auth-card .foot.hse').text_content()))
        await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(500)
        check('app: default footer', (await pg.locator('#appFooter').text_content())==HSE)
        await pg.evaluate("FP.openSettings()"); await pg.wait_for_selector('.md'); await pg.wait_for_timeout(300)
        inp = pg.locator('.md input[placeholder*="ซ่อนฟุตเตอร์"]')
        check('settings: footer field present with current text', await inp.count()==1 and (await inp.input_value())==HSE)
        await inp.fill('Central Hatyai · HSE Dept.')
        await pg.click('.md-f .btn.pri:has-text("บันทึกตั้งค่า")'); await pg.wait_for_timeout(900)
        check('footer updates immediately after save', (await pg.locator('#appFooter').text_content())=='Central Hatyai · HSE Dept.')
        check('footer visible', await pg.locator('#appFooter').is_visible())
        # empty -> hidden, panes use the freed space
        await pg.evaluate("FP.openSettings()"); await pg.wait_for_selector('.md'); await pg.wait_for_timeout(300)
        inp = pg.locator('.md input[placeholder*="ซ่อนฟุตเตอร์"]'); check('settings: shows saved text', (await inp.input_value())=='Central Hatyai · HSE Dept.')
        await inp.fill('')
        await pg.click('.md-f .btn.pri:has-text("บันทึกตั้งค่า")'); await pg.wait_for_timeout(900)
        check('empty: footer hidden', not await pg.locator('#appFooter').is_visible())
        g = await pg.evaluate("(()=>{const s=document.querySelector('#stage').getBoundingClientRect();return {b:s.bottom,vh:innerHeight,cls:document.body.classList.contains('no-footer'),ov:document.documentElement.scrollHeight>innerHeight}})()")
        check('empty: stage extends to bottom, no scrollbar', abs(g['b']-g['vh'])<1.5 and g['cls'] and not g['ov'], str(g))
        # persists across reload (server-side) incl. login screen
        pg2 = await (await b.new_context(viewport={'width':1500,'height':900})).new_page()
        await pg2.goto('http://localhost:8765/'); await pg2.wait_for_selector('#lgUser'); await pg2.wait_for_timeout(400)
        check('fresh browser login screen: foot text empty/hidden (server setting)', not await pg2.locator('.auth-card .foot.hse').is_visible())
        await _login(pg2); await pg2.wait_for_function("FP.S.img", timeout=20000); await pg2.wait_for_timeout(500)
        check('fresh browser app: footer hidden', not await pg2.locator('#appFooter').is_visible())
        # set again and check phone More sheet
        await pg.evaluate("FP.openSettings()"); await pg.wait_for_selector('.md'); await pg.wait_for_timeout(300)
        await pg.locator('.md input[placeholder*="ซ่อนฟุตเตอร์"]').fill('HSE Phone Test')
        await pg.click('.md-f .btn.pri:has-text("บันทึกตั้งค่า")'); await pg.wait_for_timeout(900)
        pm = await (await b.new_context(viewport={'width':390,'height':780}, has_touch=True, is_mobile=True, device_scale_factor=2)).new_page()
        await pm.goto('http://localhost:8765/'); await _login(pm); await pm.wait_for_timeout(700)
        await pm.click('#phoneNav .nv[data-k=more]'); await pm.wait_for_timeout(500)
        check('phone: More sheet shows custom text', 'hse phone test' in (await pm.locator('#moreSheet').inner_text()).lower())
        check('errors: none', not errs, str(errs))
        await b.close()
    print(f'\nPASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
