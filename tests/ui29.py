import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1500,'height':950}); await ctx.grant_permissions(['clipboard-read','clipboard-write'])
        pg = await ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(700)
        labels = lambda: pg.evaluate("Object.fromEntries(FP.markersOf(FP.curFloor().id).map(m=>[m.code,m.label||'']))")
        base = await labels(); codes = sorted(base.keys()); print(codes)
        n = len(codes)
        # entry point (nothing selected)
        await pg.evaluate("(()=>{FP.S.sel.clear(); FP.emit('selection'); return 1})()")
        await pg.wait_for_selector('#btnLabelEdit'); await pg.click('#btnLabelEdit'); await pg.wait_for_selector('#le_scope')
        check('1a opens with scope = floor, all rows listed', await pg.evaluate("document.querySelector('#le_scope').value")=='floor' and await pg.locator('.le-in').count()==n, str(await pg.locator('.le-in').count()))
        check('1b save disabled with no changes', await pg.evaluate("document.querySelector('#le_save').disabled")==True)
        # type individually in two rows
        inputs = pg.locator('.le-in')
        await inputs.nth(0).fill('หน้าลิฟต์ A'); await inputs.nth(1).fill('ข้างบันได 2')
        check('2a changed count shown, save enabled', await pg.evaluate("!document.querySelector('#le_save').disabled") and '2' in await pg.evaluate("document.querySelector('#le_save').textContent"))
        # fill-all on filtered type (extinguisher category)
        opts = await pg.evaluate("[...document.querySelectorAll('#le_type option')].map(o=>[o.value,o.textContent.trim()])"); print(opts)
        await pg.select_option('#le_type', 'c:ext')
        nExt = await pg.locator('.le-in').count()
        check('3a category filter limits rows', 0<nExt<n, f'{nExt}/{n}')
        await pg.fill('#le_fill','ชั้นลอย โซน C'); await pg.click('#le_fillbtn')
        vals = await pg.evaluate("[...document.querySelectorAll('.le-in')].map(i=>i.value)")
        check('3b fill-all sets only displayed rows', all(v=='ชั้นลอย โซน C' for v in vals) and len(vals)==nExt)
        # replace
        await pg.fill('#le_find','โซน C'); await pg.fill('#le_repl','โซน D'); await pg.click('#le_replbtn')
        vals = await pg.evaluate("[...document.querySelectorAll('.le-in')].map(i=>i.value)")
        check('3c find/replace works', all(v=='ชั้นลอย โซน D' for v in vals))
        # multi-line paste into a cell
        await pg.select_option('#le_type','')
        await pg.evaluate("""()=>{const i=document.querySelector('.le-in');i.focus();
          const dt=new DataTransfer();dt.setData('text','บรรทัด 1\\r\\nบรรทัด 2\\r\\nบรรทัด 3\\r\\n');
          i.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));}""")
        vals = await pg.evaluate("[...document.querySelectorAll('.le-in')].map(i=>i.value)")
        check('4 multi-line paste fills downward', vals[:3]==['บรรทัด 1','บรรทัด 2','บรรทัด 3'], str(vals[:4]))
        # search filter + empty-only
        await pg.fill('#le_search', 'บรรทัด 2'); check('5a search filters', await pg.locator('.le-in').count()==1)
        await pg.fill('#le_search',''); 
        # save
        await pg.click('#le_save'); await pg.wait_for_timeout(400)
        after = await labels()
        check('6a labels saved to markers (first three rows)', [after[c] for c in codes[:3]]==['บรรทัด 1','บรรทัด 2','บรรทัด 3'], str([after[c] for c in codes[:3]]))
        check('6b dialog closed', await pg.locator('#le_scope').count()==0)
        # undo in one step
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
        und = await labels()
        check('7 one Ctrl+Z reverts all rows', und==base, str(und))
        await pg.keyboard.press('Control+y'); await pg.wait_for_timeout(300)
        # selection scope + multi-select field
        await pg.evaluate("(()=>{const ms=FP.markersOf(FP.curFloor().id);FP.S.sel=new Set([ms[0].id,ms[1].id]);FP.emit('selection');return 1})()")
        await pg.wait_for_selector('#pf_labeledit'); await pg.wait_for_selector('#pf_label')
        check('8a multi-select shows common label field + table button', True)
        await pg.fill('#pf_label','ทางออกฉุกเฉิน'); await pg.locator('#pf_label').blur(); await pg.wait_for_timeout(300)
        sel2 = await pg.evaluate("[...FP.S.sel].map(id=>FP.S.byId.get(id).label)")
        check('8b common label applied to all selected', sel2==['ทางออกฉุกเฉิน','ทางออกฉุกเฉิน'], str(sel2))
        await pg.click('#pf_labeledit'); await pg.wait_for_selector('#le_scope')
        check('8c selection scope default with 2+ selected', await pg.evaluate("document.querySelector('#le_scope').value")=='sel' and await pg.locator('.le-in').count()==2)
        await pg.evaluate("document.querySelector('.md-f button').click()"); await pg.wait_for_timeout(200)
        # viewer cannot open
        await pg.evaluate("(()=>{FP.openLabelEditor && 1; return 1})()")
        check('9 no page errors', not errs, str(errs))
        await b.close()
    print(f'PASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
