import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(n,c,x=''):
    (OK if c else BAD).append(n); print(('  ✓ ' if c else '  ✗ ')+n, '' if c else x)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        pg=await (await b.new_context(viewport={'width':1400,'height':900})).new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000)
        async def share_urls():
            await pg.evaluate("FP.openSettings()"); await pg.wait_for_selector('.md')
            await pg.click('.mtabs button:has-text("ลิงก์ผู้ชม")'); await pg.wait_for_timeout(900)
            u = await pg.evaluate("[...document.querySelectorAll('.md input[readonly]')].map(i=>i.value)")
            return u
        u = await share_urls()
        check('1 share tab shows GitHub Pages links (not script.google.com)', len(u)>=1 and all(x.startswith('https://mj1678.github.io/FireSafetyPlan/?s=sh.') for x in u), str(u))
        await pg.click('.mtabs button:has-text("ทั่วไป")'); await pg.wait_for_selector('#shareBase')
        check('2 settings field has the Pages base', (await pg.input_value('#shareBase'))=='https://mj1678.github.io/FireSafetyPlan/')
        await pg.fill('#shareBase','http://insecure.example/'); await pg.click('.md-f .btn.pri:has-text("บันทึกตั้งค่า")'); await pg.wait_for_timeout(700)
        check('3 invalid (http) rejected, dialog stays open', await pg.locator('.md').count()==1)
        await pg.fill('#shareBase',''); await pg.click('.md-f .btn.pri:has-text("บันทึกตั้งค่า")'); await pg.wait_for_timeout(900)
        u = await share_urls()
        check('4 empty base → falls back to Apps Script URL', all('?s=sh.' in x and 'github.io' not in x for x in u), str(u))
        await pg.click('.mtabs button:has-text("ทั่วไป")'); await pg.fill('#shareBase','https://mj1678.github.io/FireSafetyPlan/'); await pg.click('.md-f .btn.pri:has-text("บันทึกตั้งค่า")'); await pg.wait_for_timeout(900)
        u = await share_urls(); check('5 restored', all(x.startswith('https://mj1678.github.io/FireSafetyPlan/?s=') for x in u), str(u))
        check('6 no page errors', not errs, str(errs))
        await b.close()
    print(f"\nPASS {len(OK)} FAIL {len(BAD)}")
asyncio.run(main())
