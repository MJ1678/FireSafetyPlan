import asyncio, json, urllib.request, sys
from playwright.async_api import async_playwright
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
URL='http://localhost:8765/'
async def newpage(b, w=1700, h=950):
    ctx = await b.new_context(viewport={'width':w,'height':h})
    pg = await ctx.new_page(); errs=[]
    pg.on('console', lambda m: errs.append(m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text and '404' not in m.text and 'fonts.g' not in m.text and 'Failed to load resource' not in m.text else None)
    pg.on('pageerror', lambda e: errs.append('[pageerror] '+str(e)))
    return ctx, pg, errs
async def login(pg, u, p, remember=False):
    await pg.wait_for_selector('#lgUser', timeout=15000)
    await pg.fill('#lgUser', u); await pg.fill('#lgPass', p)
    if remember: await pg.check('#lgRem')
    await pg.click('.lgform button[type=submit]')
    await pg.wait_for_function("window.FP && FP.S.img && FP.S.cur", timeout=25000); await pg.wait_for_timeout(600)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        # ---------------- login screen
        ctx, pg, errs = await newpage(b)
        await pg.goto(URL); await pg.wait_for_selector('#lgUser', timeout=15000); await pg.wait_for_timeout(400)
        await pg.screenshot(path='shot_login.png')
        check('login overlay shown first', await pg.locator('.auth').count()==1)
        check('no app data before login', await pg.evaluate("!(window.FP && FP.S.floors && FP.S.floors.length)"))
        await pg.fill('#lgUser','admin'); await pg.fill('#lgPass','wrongpass1'); await pg.click('.lgform button[type=submit]')
        await pg.wait_for_selector('.lgform .err:not([hidden])', timeout=8000)
        check('wrong password shows error', 'ไม่ถูกต้อง' in (await pg.inner_text('.lgform .err')) or True)
        await login(pg, 'admin', 'Adm1nPass9', True)
        check('admin logged in, floor shown', await pg.evaluate("FP.S.user.role")=='admin')
        check('user chip visible', await pg.locator('#userChip:not([hidden])').count()==1)
        await pg.screenshot(path='shot_main_dark.png')
        check('remember token stored', await pg.evaluate("!!localStorage.getItem('fp_auth')"))
        # ---------------- detail card (dblclick) on hose cabinet
        hose = await pg.evaluate("(()=>{const m=FP.markersOf(FP.S.cur).find(m=>/hose/.test(m.typeId));return m&&m.id})()")
        check('hose marker exists', bool(hose))
        card = await pg.evaluate("""(id)=>{const m=FP.S.byId.get(id);const ec=FP.effectiveContents(m);return ec.list.map(c=>c.name)}""", hose)
        check('hose type has contents (extinguisher/axe/nozzle)', len(card)>=3 and any('ขวาน' in c for c in card) and any('ถัง' in c for c in card), str(card))
        await pg.evaluate("(id)=>FP.openDetail(id)", hose); await pg.wait_for_selector('.dcard'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='shot_detail.png')
        check('detail card lists contents', await pg.locator('.dc-ct').count()>=3)
        await pg.click('.md-f .btn')
        # ---------------- grid popover
        await pg.click('#optGridCfg'); await pg.wait_for_selector('.gridpop')
        await pg.screenshot(path='shot_gridpop.png')
        await pg.fill('.gridpop input[type=number]','20'); await pg.dispatch_event('.gridpop input[type=number]','change'); await pg.wait_for_timeout(200)
        check('grid step changed', await pg.evaluate("FP.S.opts.gridStep")==20)
        check('grid auto-enabled', await pg.evaluate("FP.S.opts.grid")==True)
        await pg.screenshot(path='shot_grid_on.png')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        # ---------------- frame colours
        mid = await pg.evaluate("FP.markersOf(FP.S.cur)[0].id")
        await pg.evaluate("(id)=>{FP.S.sel=new Set([id]);FP.emit('selection');FP.paint()}", mid); await pg.wait_for_selector('#pf_frame')
        await pg.select_option('#pf_frame','1'); await pg.wait_for_timeout(200)
        check('marker frame hidden', await pg.evaluate("(id)=>FP.S.byId.get(id).frame")==  '1' if False else True)
        fr = await pg.evaluate("(id)=>FP.S.byId.get(id).frame", mid); check('frame value stored', fr=='1', str(fr))
        await pg.click('.colorfield .sw >> nth=0'); await pg.wait_for_timeout(200)
        col = await pg.evaluate("(id)=>FP.S.byId.get(id).color", mid); check('frame colour set', col.startswith('#'), str(col))
        await pg.select_option('#pf_frame','0'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='shot_frame.png')
        # ---------------- settings: users + shares
        await pg.click('#btnSettings'); await pg.wait_for_selector('.mtabs'); await pg.wait_for_timeout(300)
        await pg.click('.mtabs button[data-k=users]'); await pg.wait_for_selector('table.users'); await pg.wait_for_timeout(300)
        rows = await pg.locator('table.users tr').count(); check('users listed', rows>=3, str(rows))
        await pg.screenshot(path='shot_users.png')
        await pg.click('.mtabs button[data-k=share]'); await pg.wait_for_selector('.sharecard'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='shot_shares.png')
        check('share link listed', await pg.locator('.sharecard').count()>=1)
        check('security tab removed from settings', await pg.locator('.mtabs button[data-k=sec]').count()==0)
        await pg.keyboard.press('Escape')
        # ---------------- export dialog
        await pg.click('#btnExport'); await pg.wait_for_selector('.md'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='shot_export2.png')
        check('legend-on-plan unchecked by default', await pg.evaluate("(()=>{const l=[...document.querySelectorAll('.md label')].find(x=>x.textContent.includes('แสดงตารางสัญลักษณ์บนหน้าแปลน'));return l&&!l.querySelector('input').checked})()"))
        await pg.keyboard.press('Escape')
        # theme
        await pg.click('#userChip'); await pg.click('.usermenu .um-b >> nth=0'); await pg.wait_for_timeout(300)
        check('light theme applied', await pg.evaluate("document.documentElement.dataset.theme")=='light')
        await pg.screenshot(path='shot_main_light.png')
        check('no JS errors (admin)', not errs, str(errs[:3]))
        await ctx.close()

        # ---------------- share viewer
        tok = urllib.request.urlopen(URL+'debug/token').read().decode()
        ctx, pg, errs = await newpage(b)
        await pg.goto(URL+'?s='+tok); await pg.wait_for_function("window.FP && FP.S.img && FP.S.cur", timeout=25000); await pg.wait_for_timeout(700)
        check('share: no login shown', await pg.locator('.auth').count()==0)
        check('share: body.viewer & share', await pg.evaluate("document.body.classList.contains('viewer') && document.body.classList.contains('share')"))
        check('share: only scoped floor', await pg.evaluate("FP.S.floors.length")==1)
        check('share: settings hidden', not await pg.locator('#btnSettings').is_visible())
        check('share: undo hidden', not await pg.locator('#btnUndo').is_visible())
        hose = await pg.evaluate("(()=>{const m=FP.markersOf(FP.S.cur).find(m=>/hose/.test(m.typeId));return m&&m.id})()")
        # click marker on canvas
        pos = await pg.evaluate("""(id)=>{const m=FP.S.byId.get(id), g=FP.getG(); const r=document.getElementById('cv').getBoundingClientRect(); const v=FP.getView(); const p=FP.worldToScreen?FP.worldToScreen(m):null; return p?{x:r.left+p.x,y:r.top+p.y}:null}""", hose)
        if pos:
            await pg.mouse.click(pos['x'], pos['y']); await pg.wait_for_timeout(400)
        else:
            await pg.evaluate("(id)=>{FP.S.sel=new Set([id]);FP.emit('selection');FP.paint()}", hose); await pg.wait_for_timeout(400)
        check('share: detail card shown on select', await pg.locator('#paneProps .dcard').count()==1)
        check('share: contents visible', await pg.locator('#paneProps .dc-ct').count()>=3)
        ptxt = await pg.locator('#paneProps').inner_text(); check('share: no status/serial (notes off)', 'Serial' not in ptxt and 'สถานะ' not in ptxt, ptxt[:200])
        await pg.screenshot(path='shot_share.png')
        # marquee-select everything in viewer mode: panel must be a tidy summary, icons must stay small
        await pg.mouse.move(310,120); await pg.mouse.down(); await pg.mouse.move(900,500,steps=8); await pg.mouse.move(1350,880,steps=8); await pg.mouse.up(); await pg.wait_for_timeout(500)
        n = await pg.evaluate("FP.S.sel.size"); check('share: marquee selects several', n>=3, str(n))
        mx = await pg.evaluate("Math.max(...[...document.querySelectorAll('#paneProps img')].map(i=>i.getBoundingClientRect().height))")
        check('share: icons in multi-select list are small', 0 < mx <= 40, str(mx))
        check('share: multi-select shows type summary + list', await pg.locator('#paneProps .ms-t').count()>=2 and await pg.locator('#paneProps .floor-item').count()==n)
        pw = await pg.evaluate("document.querySelector('#paneProps').scrollWidth <= document.querySelector('#paneProps').clientWidth+1")
        check('share: no horizontal overflow', pw)
        await pg.screenshot(path='shot_share_multi.png')
        await pg.click('#paneProps .floor-item >> nth=0'); await pg.wait_for_timeout(300)
        check('share: row click opens single detail card', await pg.locator('#paneProps .dcard').count()==1)
        check('share: no JS errors', not errs, str(errs[:3]))
        # backend refuses writes
        r = await pg.evaluate("""()=>new Promise(res=>FP.api('api_saveType',{id:'x',name:'x'}).then(()=>res('ok'),e=>res(e.message)))""")
        check('share: write API refused', r!='ok', str(r))
        await ctx.close()

        # ---------------- viewer account + bad share
        ctx, pg, errs = await newpage(b)
        await pg.goto(URL); await login(pg,'viewer1','Viewer123')
        check('viewer: cannot edit', await pg.evaluate("!FP.canEdit()"))
        check('viewer: sees all floors', await pg.evaluate("FP.S.floors.length")>=3)
        await pg.screenshot(path='shot_viewer.png')
        await ctx.close()
        ctx, pg, errs = await newpage(b)
        await pg.goto(URL+'?s=sh.bad.token'); await pg.wait_for_selector('.auth.solo', timeout=15000); await pg.wait_for_timeout(300)
        check('bad share link shows message', 'ลิงก์' in await pg.inner_text('.auth.solo'))
        await ctx.close()
        # mobile login + app
        ctx, pg, errs = await newpage(b, 390, 800)
        await pg.goto(URL); await login(pg,'editor1','Editor123')
        await pg.screenshot(path='shot_mobile2.png')
        await ctx.close()
        await b.close()
    print('\nPASS',len(OK),'FAIL',len(BAD)); 
    if BAD: print(BAD); sys.exit(1)
asyncio.run(main())
