import asyncio, urllib.request, json
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
URL='http://localhost:8765/'
THEME="document.documentElement.getAttribute('data-theme')"
async def lg_toggle(pg):
    cur = await pg.evaluate(THEME)
    await pg.click('#lgLight' if cur=='dark' else '#lgDark')
async def boot(b, **kw):
    ctx = await b.new_context(viewport={'width':1500,'height':900}, **kw)
    pg = await ctx.new_page(); errs=[]
    pg.on('pageerror', lambda e: errs.append('[pageerror] '+str(e)))
    await pg.goto(URL)
    return ctx, pg, errs
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        # ---------- THEME ----------
        ctx, pg, errs = await boot(b)
        await pg.wait_for_selector('#lgUser')
        check('login: theme switch present', await pg.locator('#lgThemeSeg button').count()==2)
        t0 = await pg.evaluate(THEME)
        await lg_toggle(pg); t1 = await pg.evaluate(THEME)
        check('login: toggle flips theme', t0!=t1, f'{t0}->{t1}')
        await _login(pg)
        check('theme kept after login', await pg.evaluate(THEME)==t1)
        await pg.click('#userChip'); await pg.click('.usermenu .um-b:has-text("ธีม")'); await pg.wait_for_timeout(300)
        t2 = await pg.evaluate(THEME); check('chip menu toggles theme', t2==t0)
        await pg.click('#userChip'); await pg.click('.usermenu .um-b:has-text("ธีม")'); await pg.wait_for_timeout(300)
        want = await pg.evaluate(THEME)   # == t1
        await pg.wait_for_timeout(600)
        meta = await pg.evaluate("document.querySelector('meta[name=theme-color]').content")
        check('meta theme-color follows theme', meta==('#f3f1ec' if want=='light' else '#0b0c10'), meta)
        await pg.reload(); await pg.wait_for_selector('#lgUser, #topbar', state='attached')
        await pg.wait_for_function("window.FP && FP.S.img", timeout=25000)
        check('theme remembered after reload (same device)', await pg.evaluate(THEME)==want)
        stored = await pg.evaluate("localStorage.getItem('fp_theme')"); check('stored in localStorage', stored==want, stored)
        # cookie-only fallback: storage blocked
        ctx2, pg2, e2 = await boot(b)
        await pg2.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}});")
        await pg2.goto(URL); await pg2.wait_for_selector('#lgUser')
        await lg_toggle(pg2); a = await pg2.evaluate(THEME)
        await pg2.reload(); await pg2.wait_for_selector('#lgUser')
        check('storage blocked → cookie fallback keeps theme', await pg2.evaluate(THEME)==a, a)
        await ctx2.close()
        # new device (fresh storage) → follows account preference saved on server
        ctx3, pg3, e3 = await boot(b)
        await pg3.wait_for_selector('#lgUser')
        await _login(pg3)
        check('new device inherits account theme from server', await pg3.evaluate(THEME)==want, await pg3.evaluate(THEME))
        await ctx3.close()
        ctx4 = await b.new_context(viewport={'width':1200,'height':800}, color_scheme='light')
        pg4 = await ctx4.new_page(); await pg4.goto(URL); await pg4.wait_for_selector('#lgUser')
        check('first visit with no saved choice stays dark (app default)', await pg4.evaluate(THEME)=='dark')
        await ctx4.close()
        # ---------- ADMIN MODE ----------
        check('admin: mode button visible', await pg.locator('#btnMode').is_visible())
        S = lambda e: pg.evaluate(e)
        check('admin starts in edit mode', await S("FP.canEdit()") and await S("document.body.classList.contains('admin')") and not await S("document.body.classList.contains('viewer')"))
        check('edit state: button not highlighted', not await S("document.querySelector('#btnMode').classList.contains('on')"))
        # select a marker, start a tool, then switch
        await S("(()=>{const F=FP.curFloor();const m=FP.markersOf(F.id)[0];FP.S.sel=new Set([m.id]);FP.emit('selection');})()")
        await pg.click('#btnMode'); await pg.wait_for_timeout(500)
        check('view mode: cannot edit', not await S("FP.canEdit()"))
        check('view mode: viewer class on, admin class off', await S("document.body.classList.contains('viewer') && !document.body.classList.contains('admin') && document.body.classList.contains('as-viewer')"))
        check('view mode: settings button hidden', not await pg.locator('#btnSettings').is_visible())
        check('view mode: undo group hidden', not await pg.locator('.grp-undo').is_visible())
        check('view mode: selection cleared', await S("FP.S.sel.size")==0)
        check('view mode: button still visible + highlighted', await pg.locator('#btnMode').is_visible() and await S("document.querySelector('#btnMode').classList.contains('on')"))
        check('view mode: props tab says รายละเอียด', 'รายละเอียด' in await pg.locator('#right .tabs button[data-tab=props]').inner_text())
        check('view mode: summary still available', await pg.locator('#btnSummary').is_visible())
        check('chip shows viewer mode label', 'ผู้เข้าชม' in await pg.evaluate("document.querySelector('#userChip').textContent"))
        # tile click → focus filter like viewer
        tid = await S("FP.S.types.find(t=>t.active && FP.markersOf(FP.S.cur).some(m=>m.typeId===t.id)).id")
        await pg.locator('#paneTools .tile[data-type="'+tid+'"]').click(); await pg.wait_for_timeout(250)
        check('view mode: tile click focuses type (no place tool)', await S("FP.S.focusType")==tid and await S("FP.S.tool")=='select')
        # clicking an icon opens detail card
        pos = await S("""(()=>{const F=FP.curFloor();const g=FP.getG();const m=FP.displayMarkers(F.id)[0];const b=FP.markerBox(m,g,FP.S.view,F);const r=document.querySelector('#stage').getBoundingClientRect();return {x:r.left+b.cx,y:r.top+b.cy}})()""")
        await pg.mouse.click(pos['x'], pos['y']); await pg.wait_for_timeout(300)
        check('view mode: click icon shows detail card', await pg.locator('#paneProps .dc, #paneProps .detail-card, #paneProps .dc-head').count()>0 or await S("FP.S.sel.size")==1)
        # drag must not move
        before = await S("JSON.stringify(FP.S.markers.map(m=>[m.id,m.x,m.y]))")
        await pg.mouse.move(pos['x'], pos['y']); await pg.mouse.down(); await pg.mouse.move(pos['x']+60, pos['y']+40, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(300)
        check('view mode: dragging does not move markers', await S("JSON.stringify(FP.S.markers.map(m=>[m.id,m.x,m.y]))")==before)
        check('view mode: nothing dirty', await S("!FP.hasPending()"))
        # persists across reload
        await pg.reload(); await pg.wait_for_function("window.FP && FP.S.img", timeout=25000); await pg.wait_for_timeout(500)
        check('view mode remembered on this device', not await S("FP.canEdit()") and await S("document.querySelector('#btnMode').classList.contains('on')"))
        # back to edit
        await pg.click('#btnMode'); await pg.wait_for_timeout(500)
        check('edit mode back: canEdit, admin class', await S("FP.canEdit()") and await S("document.body.classList.contains('admin') && !document.body.classList.contains('viewer')"))
        check('edit mode: focus cleared', await S("FP.S.focusType")=='')
        check('edit mode: settings button visible', await pg.locator('#btnSettings').is_visible())
        check('edit mode: props tab says คุณสมบัติ', 'คุณสมบัติ' in await pg.locator('#right .tabs button[data-tab=props]').inner_text())
        # chip menu switch
        await pg.click('#userChip'); check('chip menu has mode switch', await pg.locator('.usermenu .seg [data-m=view]').count()==1)
        await pg.click('.usermenu .seg [data-m=view]'); await pg.wait_for_timeout(400)
        check('chip menu switch → view', not await S("FP.canEdit()"))
        await pg.click('#btnMode'); await pg.wait_for_timeout(300)
        # pending edits get saved before switching
        await S("(()=>{const m=FP.S.markers[0];m.note='pend-'+Date.now();FP.S.dirty.ups.add(m.id);})()")
        await pg.click('#btnMode'); await pg.wait_for_timeout(1500)
        check('pending edits flushed before switching', await S("!FP.hasPending()") and not await S("FP.canEdit()"))
        await pg.click('#btnMode'); await pg.wait_for_timeout(300)
        # editor / share links do not get the switch
        check('errors: none', not errs, str(errs))
        await ctx.close()
        # non-admin: no switch
        ctx5 = await b.new_context(viewport={'width':1500,'height':900}); pg5 = await ctx5.new_page()
        tok = urllib.request.urlopen(URL+'debug/token').read().decode()
        await pg5.goto(URL+'?s='+tok); await pg5.wait_for_function("window.FP && FP.S.img", timeout=25000)
        check('share viewer: no mode button', not await pg5.locator('#btnMode').is_visible())
        check('share viewer: setViewAs ignored', await pg5.evaluate("FP.setViewAs('edit').then(()=>FP.canEdit())")==False)
        await ctx5.close()
        # ---------- PHONE ----------
        ctx6 = await b.new_context(viewport={'width':390,'height':780}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pg6 = await ctx6.new_page(); await pg6.goto(URL); await _login(pg6); await pg6.wait_for_timeout(700)
        check('phone: topbar button hidden', not await pg6.locator('#btnMode').is_visible())
        await pg6.click('#phoneNav .nv[data-k=more]'); await pg6.wait_for_timeout(500)
        check('phone: more sheet has mode switch', await pg6.locator('#moreSheet .seg [data-m=view]').count()==1)
        await pg6.click('#moreSheet .seg [data-m=view]'); await pg6.wait_for_timeout(700)
        check('phone: switched to viewer, nav shows ชนิด tab', await pg6.evaluate("!FP.canEdit()") and 'ชนิด' in await pg6.locator('#phoneNav').inner_text())
        await pg6.screenshot(path='n_phone_view.png')
        await pg6.click('#phoneNav .nv[data-k=more]'); await pg6.wait_for_timeout(500)
        await pg6.click('#moreSheet .seg [data-m=edit]'); await pg6.wait_for_timeout(700)
        check('phone: back to edit, nav shows อุปกรณ์ tab', await pg6.evaluate("FP.canEdit()") and 'อุปกรณ์' in await pg6.locator('#phoneNav').inner_text())
        await ctx6.close(); await b.close()
    print(f'\nPASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
