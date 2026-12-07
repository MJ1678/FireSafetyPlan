import asyncio
from playwright.async_api import async_playwright
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        ctx = await b.new_context(viewport={'width':390,'height':780}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await pg.wait_for_selector('.fld input', timeout=20000); await pg.wait_for_timeout(500)
        coarse = await pg.evaluate("matchMedia('(pointer:coarse)').matches")
        check('0 emulation is coarse pointer', coarse)
        fs = await pg.evaluate("Array.from(document.querySelectorAll('.fld input')).map(i=>parseFloat(getComputedStyle(i).fontSize))")
        check('1 login inputs >=16px on touch (no iOS focus zoom)', fs and min(fs)>=16, str(fs))
        hook = await pg.evaluate("typeof window.FP_resetScroll")
        check('2 scroll reset hook installed', hook=='function', hook)
        # prevented gesture events
        pv = await pg.evaluate("(()=>{const e=new Event('gesturestart',{cancelable:true,bubbles:true});document.dispatchEvent(e);return e.defaultPrevented})()")
        check('3 page pinch gesture prevented', pv==True)
        # scroll reset after blur
        await pg.evaluate("(()=>{document.body.scrollTop=60;document.documentElement.scrollTop=60;window.scrollTo(0,60);return 1})()")
        await pg.focus('.fld input'); await pg.evaluate("document.activeElement.blur()"); await pg.wait_for_timeout(700)
        st = await pg.evaluate("[window.scrollY, document.body.scrollTop, document.documentElement.scrollTop]")
        check('4 scroll back to top after leaving a field', all(v==0 for v in st), str(st))
        # desktop: no hooks, inputs keep size
        d = await b.new_context(viewport={'width':1400,'height':900}); dp = await d.new_page()
        await dp.goto('http://localhost:8765/'); await dp.wait_for_selector('.fld input', timeout=20000)
        fsd = await dp.evaluate("Array.from(document.querySelectorAll('.fld input')).map(i=>parseFloat(getComputedStyle(i).fontSize))")
        check('5 desktop unchanged (15px)', fsd and max(fsd)==15, str(fsd))
        check('6 no page errors', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
