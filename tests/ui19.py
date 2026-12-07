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
        await pg.goto('http://localhost:8765/'); await pg.wait_for_selector('#lgUser'); await pg.wait_for_timeout(500)
        t = await pg.locator('.auth').inner_text()
        check('login: security text removed', 'เข้ารหัส' not in t and 'ล็อกชั่วคราว' not in t and 'ผิด 5 ครั้ง' not in t, t[-200:])
        check('login: HSE footer shown', HSE.lower() in t.lower())
        await pg.screenshot(path='h_login.png')
        await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(600)
        g = await pg.evaluate("""()=>{const f=document.querySelector('#appFooter');const r=f.getBoundingClientRect();const st=document.querySelector('#stage').getBoundingClientRect();const L=document.querySelector('#left').getBoundingClientRect();return {h:r.height,y:r.y,w:r.width,vis:getComputedStyle(f).display!=='none',txt:f.textContent,stageBottom:st.bottom,leftBottom:L.bottom,vh:innerHeight, vw:innerWidth,overflow:document.documentElement.scrollHeight>innerHeight}}""")
        check('footer: thin (≤24px) and visible', g['vis'] and g['h']<=24, str(g))
        check('footer: text', g['txt']==HSE, g['txt'])
        check('footer: at very bottom, full width', abs(g['y']+g['h']-g['vh'])<1.5 and g['w']>=g['vw']-1, str(g))
        check('footer: panes end above footer (no overlap)', g['stageBottom']<=g['y']+0.5 and g['leftBottom']<=g['y']+0.5, str(g))
        check('footer: no page scrollbar', not g['overflow'])
        # canvas still fills stage
        cvh = await pg.evaluate("(()=>{const c=document.querySelector('#cv').getBoundingClientRect(),s=document.querySelector('#stage').getBoundingClientRect();return Math.abs(c.height-s.height)<1})()")
        check('canvas fills stage', cvh)
        await pg.evaluate("FP.openSettings()"); await pg.wait_for_selector('.md'); await pg.wait_for_timeout(300)
        tabs = await pg.locator('.md .tabs button, .md [role=tab], .md .tabbar button').all_inner_texts()
        mt = await pg.locator('.md').inner_text()
        check('settings: no security tab', 'ความปลอดภัย' not in mt and 'ความปลอดภัย' not in ' '.join(tabs), str(tabs))
        check('settings: other tabs remain', all(x in mt for x in ['ทั่วไป','ผู้ใช้และสิทธิ์','ลิงก์ผู้ชม']))
        await pg.click('.md :text("ผู้ใช้และสิทธิ์")'); await pg.wait_for_timeout(800)
        mt2 = await pg.locator('.md').inner_text()
        check('users tab: hash/salt explanation removed', 'แฮช' not in mt2 and 'salt' not in mt2)
        await pg.screenshot(path='h_main.png')
        await pg.keyboard.press('Escape')
        # light theme
        await pg.evaluate("FP.setTheme('light')"); await pg.wait_for_timeout(300)
        await pg.screenshot(path='h_main_light.png', clip={'x':0,'y':820,'width':1500,'height':80})
        # narrow (<980) non-phone mode still ok
        await pg.evaluate("FP.setPhoneMode('off')"); await pg.set_viewport_size({'width':900,'height':800}); await pg.wait_for_timeout(500)
        check('narrow desktop: footer visible', await pg.locator('#appFooter').is_visible())
        # phone
        pm = await (await b.new_context(viewport={'width':390,'height':780}, has_touch=True, is_mobile=True, device_scale_factor=2)).new_page()
        await pm.goto('http://localhost:8765/'); await _login(pm); await pm.wait_for_timeout(700)
        check('phone: main footer hidden (screen space)', not await pm.locator('#appFooter').is_visible())
        await pm.click('#phoneNav .nv[data-k=more]'); await pm.wait_for_timeout(500)
        check('phone: HSE line inside More sheet', HSE.lower() in (await pm.locator('#moreSheet').inner_text()).lower())
        check('errors: none', not errs, str(errs))
        await b.close()
    print(f'\nPASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
