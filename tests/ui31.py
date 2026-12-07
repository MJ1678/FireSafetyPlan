import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
INFO="""(()=>{const ov=document.querySelector('#modalRoot .ov'),md=document.querySelector('#modalRoot .md'),tb=document.querySelector('#topbar');
 if(!ov||!md) return null; const o=ov.getBoundingClientRect(),m=md.getBoundingClientRect(),t=tb.getBoundingClientRect(),cs=getComputedStyle(ov);
 const top=document.elementFromPoint(30,t.height/2);
 return {ovTop:Math.round(o.top),tbH:Math.round(t.height),mdTop:Math.round(m.top),blur:cs.backdropFilter||cs.webkitBackdropFilter||'none',pe:getComputedStyle(tb).pointerEvents,hit:top?top.closest('#topbar')?'topbar':top.tagName:''}})()"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        ctx = await b.new_context(viewport={'width':390,'height':780}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(900)
        check('0 phone mode', await pg.evaluate("document.body.classList.contains('phone')"))
        await pg.evaluate("FP.openLabelEditor('all')"); await pg.wait_for_timeout(500)
        r = await pg.evaluate(INFO)
        check('1a overlay starts below top bar', r and r['ovTop']==r['tbH'], str(r))
        check('1b dialog does not extend over top bar', r and r['mdTop']>=r['tbH'], str(r))
        check('1c no backdrop blur on phone', r and r['blur'] in ('none',''), str(r))
        check('1e top bar not clickable while dialog open', r and r['pe']=='none', str(r))
        await pg.click('#modalRoot .md-f .btn >> text=ยกเลิก'); await pg.wait_for_timeout(500)
        pe = await pg.evaluate("getComputedStyle(document.querySelector('#topbar')).pointerEvents")
        check('2 top bar clickable again after closing', pe!='none', pe)
        d = await b.new_context(viewport={'width':1400,'height':900}); dp = await d.new_page()
        await dp.goto('http://localhost:8765/'); await _login(dp); await dp.wait_for_function("FP.S.img", timeout=20000); await dp.wait_for_timeout(700)
        await dp.evaluate("FP.openLabelEditor('all')"); await dp.wait_for_timeout(400)
        rd = await dp.evaluate(INFO)
        check('3 desktop unchanged: overlay full-screen with blur', rd and rd['ovTop']==0 and 'blur' in rd['blur'], str(rd))
        check('4 no page errors', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
