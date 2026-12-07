import asyncio, re
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
DATE_RE = re.compile(r'\d{8}-\d{4}')
SPY = """(()=>{ if(!window.__texts){ window.__texts=[]; const P=CanvasRenderingContext2D.prototype, ft=P.fillText; P.fillText=function(t,...a){window.__texts.push(String(t));return ft.call(this,t,...a)}; } window.__texts.length=0; return 1})()"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1500,'height':950}, accept_downloads=True)
        pg = await ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img && FP.LOGO_IMG", timeout=20000); await pg.wait_for_timeout(600)
        # config: site name so we can see separators
        await pg.evaluate("(()=>{FP.S.cfg.siteName='อาคาร A'; return 1})()")
        await pg.click('#btnExport'); await pg.wait_for_selector('#exDate')
        check('1 option present, ON by default (behaviour unchanged)', await pg.locator('#exDate').is_checked())
        # ---- ON: PNG filename has date + header has วันที่
        await pg.evaluate(SPY)
        async with pg.expect_download() as dl: await pg.click('button:has-text("PNG แปลน")')
        d = await dl.value; fn1 = d.suggested_filename
        txt = await pg.evaluate("window.__texts.join('|')")
        check('2a ON: png filename has date-time stamp', bool(DATE_RE.search(fn1)), fn1)
        check('2b ON: header shows วันที่ line with site name', 'อาคาร A  •  วันที่ ' in txt, txt[:200])
        await pg.wait_for_timeout(500)
        # ---- turn OFF
        await pg.uncheck('#exDate')
        check('3 remembered in localStorage', await pg.evaluate("localStorage.getItem('fp_exportdate')")=='0')
        await pg.evaluate(SPY)
        async with pg.expect_download() as dl: await pg.click('button:has-text("PNG แปลน")')
        d = await dl.value; fn2 = d.suggested_filename
        txt = await pg.evaluate("window.__texts.join('|')")
        check('4a OFF: png filename has no date', not DATE_RE.search(fn2) and fn2.endswith('.png') and not fn2.endswith('-.png'), fn2)
        check('4b OFF: header has no วันที่ but keeps site name', 'วันที่' not in txt and 'อาคาร A' in txt, txt[:200])
        check('4c OFF: header site line has no dangling separator', not re.search(r'อาคาร A\s+•\s*(\||$)', txt), txt[:200])
        # no site name + off → no sub line at all, no crash
        r = await pg.evaluate("""(()=>{FP.S.cfg.siteName=''; window.__texts.length=0; const F=FP.curFloor(); FP.renderFloorCanvas(F,FP.S.img,{longSide:1200,logo:true,title:true,legend:false}); const t=window.__texts.join('|'); return {hasDate:t.indexOf('วันที่')>=0, bullet:t.indexOf('•')>=0}})()""")
        check('5 OFF + no site name: nothing printed on that line, no stray bullet', not r['hasDate'] and not r['bullet'], str(r))
        # summary page
        r = await pg.evaluate("""(()=>{FP.S.cfg.siteName='อาคาร A'; FP.S.cfg.projectName='โครงการ X'; window.__texts.length=0; FP.renderSummaryCanvas(FP.S.floors.map(f=>f.id), true); return window.__texts.join('|')})()""")
        check('6a summary page OFF: no วันที่, subtitle clean', 'วันที่' not in r and 'สรุปจำนวนอุปกรณ์  •  อาคาร A' in r and not re.search(r'อาคาร A\s+•\s*(\||$)', r), r[:300])
        # CSV
        async with pg.expect_download() as dl: await pg.click('button:has-text("CSV")') if await pg.locator('button:has-text("CSV")').count() else None
        d = await dl.value
        check('7 OFF: csv filename has no date', not DATE_RE.search(d.suggested_filename) and d.suggested_filename.endswith('.csv'), d.suggested_filename)
        # ---- back ON
        await pg.check('#exDate')
        await pg.evaluate(SPY)
        r = await pg.evaluate("""(()=>{window.__texts.length=0; FP.renderSummaryCanvas(FP.S.floors.map(f=>f.id), true); return window.__texts.join('|')})()""")
        check('8a back ON: summary shows วันที่ again', 'อาคาร A  •  วันที่ ' in r, r[:300])
        async with pg.expect_download() as dl: await pg.click('button:has-text("PNG แปลน")')
        d = await dl.value; check('8b back ON: filename has date again', bool(DATE_RE.search(d.suggested_filename)), d.suggested_filename)
        # persists across reload
        await pg.uncheck('#exDate'); await pg.keyboard.press('Escape'); await pg.reload(); await pg.wait_for_function("FP.S.img && FP.LOGO_IMG", timeout=25000)
        await pg.click('#btnExport'); await pg.wait_for_selector('#exDate')
        check('9 choice remembered after reload', not await pg.locator('#exDate').is_checked())
        check('10 no page errors', not errs, str(errs))
        await b.close()
    print(f"\nPASS {len(OK)} FAIL {len(BAD)}")
asyncio.run(main())
