import asyncio, json, urllib.request
from lg import _login
from playwright.async_api import async_playwright

def dbg(path):
    return json.loads(urllib.request.urlopen('http://localhost:8765'+path).read())

OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, extra if not cond else '')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1700,'height':950}, accept_downloads=True)
        pg = await ctx.new_page()
        errs=[]
        pg.on('console', lambda m: errs.append(f'[{m.type}] {m.text}') if m.type=='error' and 'ERR_TUNNEL' not in m.text and '404' not in m.text else None)
        pg.on('pageerror', lambda e: errs.append('[pageerror] '+str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg)
        await pg.wait_for_function("window.FP && FP.S.img && FP.S.cur", timeout=20000)
        await pg.wait_for_timeout(500)
        box = await pg.evaluate("(()=>{const r=document.querySelector('#cv').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
        L,T,Wd,Hd = box
        async def scr(img_x, img_y):   # image normalized -> page coords
            r = await pg.evaluate(f"(()=>{{const g=FP.getG(),v=FP.getView();const p=FP.toScreen(g,v,{img_x}*g.W,{img_y}*g.H);return [p.x,p.y]}})()")
            return L+r[0], T+r[1]
        n0 = await pg.evaluate("FP.S.markers.length")

        # --- place 3 extinguishers
        await pg.click('[data-type="ext_abc"]')
        check('tool=place', await pg.evaluate("FP.S.tool==='place' && FP.S.placeType==='ext_abc'"))
        for i,(x,y) in enumerate([(0.2,0.55),(0.3,0.58),(0.4,0.60)]):
            sx,sy = await scr(x,y); await pg.mouse.move(sx,sy); await pg.mouse.click(sx,sy)
        n1 = await pg.evaluate("FP.S.markers.length")
        check('3 markers placed', n1==n0+3, f'{n0}->{n1}')
        codes = await pg.evaluate("FP.S.markers.filter(m=>m.typeId==='ext_abc').map(m=>m.code)")
        print('   codes', codes)
        check('auto codes sequential FE-1-01..', 'FE-1-01' in codes and 'FE-1-03' in codes, str(codes))
        await pg.keyboard.press('Escape')
        check('Esc leaves place tool', await pg.evaluate("FP.S.tool==='select'"))

        # --- autosave reaches server
        await pg.wait_for_timeout(2500)
        sm = dbg('/debug/markers')
        check('autosave persisted to Sheet', len(sm)==n1, f'{len(sm)} vs {n1}')
        check('save state ok', (await pg.inner_text('#saveState')).strip()!='' and 'ไม่สำเร็จ' not in await pg.inner_text('#saveState'))

        # --- select + drag
        sx,sy = await scr(0.3,0.58)
        await pg.mouse.click(sx,sy)
        check('click selects marker', await pg.evaluate("FP.S.sel.size===1"))
        before = await pg.evaluate("(()=>{const m=FP.S.byId.get([...FP.S.sel][0]);return [m.x,m.y]})()")
        await pg.mouse.move(sx,sy); await pg.mouse.down(); await pg.mouse.move(sx+60,sy+40,steps=6); await pg.mouse.up()
        after = await pg.evaluate("(()=>{const m=FP.S.byId.get([...FP.S.sel][0]);return [m.x,m.y]})()")
        check('drag moves marker', abs(after[0]-before[0])>0.01 or abs(after[1]-before[1])>0.01, f'{before}->{after}')
        await pg.keyboard.press('Control+z')
        undone = await pg.evaluate("(()=>{const m=FP.S.byId.get([...FP.S.sel][0]);return [m.x,m.y]})()")
        check('undo restores position', abs(undone[0]-before[0])<1e-6 and abs(undone[1]-before[1])<1e-6)
        await pg.keyboard.press('Control+y')
        redone = await pg.evaluate("(()=>{const m=FP.S.byId.get([...FP.S.sel][0]);return [m.x,m.y]})()")
        check('redo reapplies', abs(redone[0]-after[0])<1e-6)

        # --- properties: size & label
        await pg.fill('#pf_label','ทดสอบหน้าลิฟต์')
        await pg.press('#pf_label','Tab')
        await pg.fill('#pf_sizen','70'); await pg.press('#pf_sizen','Tab')
        m = await pg.evaluate("(()=>{const m=FP.S.byId.get([...FP.S.sel][0]);return {size:m.size,label:m.label}})()")
        check('size + label edit applied', m['size']==70 and m['label']=='ทดสอบหน้าลิฟต์', str(m))
        await pg.select_option('#pf_status','broken')
        check('status edit', await pg.evaluate("FP.S.byId.get([...FP.S.sel][0]).status==='broken'"))

        # --- delete + duplicate
        await pg.keyboard.press('Control+d')
        n2 = await pg.evaluate("FP.S.markers.length"); check('duplicate adds 1', n2==n1+1, str(n2))
        await pg.keyboard.press('Delete')
        n3 = await pg.evaluate("FP.S.markers.length"); check('delete removes 1', n3==n1, str(n3))

        # --- rubber band multi-select
        a = await scr(0.05,0.2); c = await scr(0.95,0.95)
        await pg.mouse.move(a[0],a[1]); await pg.mouse.down(); await pg.mouse.move(c[0],c[1],steps=8); await pg.mouse.up()
        sel = await pg.evaluate("FP.S.sel.size")
        check('rubber band selects many', sel>=8, str(sel))
        await pg.screenshot(path='shot_multi.png')
        await pg.keyboard.press('Escape')

        # --- floor rotation via UI
        await pg.click('#right .tabs button[data-tab="plan"]')
        rot0 = await pg.evaluate("FP.curFloor().rot")
        pos0 = await scr(0.3,0.3)
        await pg.click('#panePlan button:has-text("90°") >> nth=1')   # clockwise
        await pg.wait_for_timeout(300)
        rot1 = await pg.evaluate("FP.curFloor().rot")
        check('rotate +90 changes rot', rot1==(rot0+90)%360, f'{rot0}->{rot1}')
        pos1 = await scr(0.3,0.3)
        check('marker position follows plan rotation', abs(pos0[0]-pos1[0])>20 or abs(pos0[1]-pos1[1])>20)
        # icon should stay upright: marker angle unchanged
        await pg.screenshot(path='shot_rot.png')
        await pg.wait_for_timeout(1200)
        check('rot persisted on server', dbg('/debug/state')['floors'][0]['rot']==rot1)
        # fine rotate by number
        await pg.fill('#panePlan input[type=number][step="0.1"]','7.5'); await pg.press('#panePlan input[type=number][step="0.1"]','Tab')
        await pg.wait_for_timeout(1200)
        check('fine rotation persisted', abs(dbg('/debug/state')['floors'][0]['fine']-7.5)<1e-6)
        await pg.screenshot(path='shot_fine.png')

        # --- rename floor
        nm = pg.locator('#panePlan input[type=text]').first
        await nm.fill('ชั้น 1 (ทดสอบเปลี่ยนชื่อ)'); await nm.press('Tab'); await pg.wait_for_timeout(1000)
        check('rename persisted', dbg('/debug/state')['floors'][0]['name']=='ชั้น 1 (ทดสอบเปลี่ยนชื่อ)')
        check('floor select updated', 'ทดสอบเปลี่ยนชื่อ' in await pg.inner_text('#floorSelect'))

        # --- reorder via buttons in floors tab
        await pg.click('#left .tabs button[data-tab="floors"]')
        first_before = await pg.evaluate("FP.S.floors.map(f=>f.name)")
        await pg.click('#paneFloors .floor-item >> nth=0 >> button[title="ลง"]')
        await pg.wait_for_timeout(900)
        first_after = await pg.evaluate("FP.S.floors.map(f=>f.name)")
        check('floor reorder (swap)', first_after[0]==first_before[1] and first_after[1]==first_before[0], str(first_after))
        check('reorder persisted', [f['name'] for f in dbg('/debug/state')['floors']]==first_after)
        await pg.screenshot(path='shot_floors.png')

        # --- switch floor
        await pg.select_option('#floorSelect', index=1)
        await pg.wait_for_function("FP.S.img && FP.S.cur===FP.S.floors[1].id")
        check('switch floor loads another plan', True)

        print('console errors:', errs[:8])
        print(f'\n{len(OK)} ok / {len(BAD)} failed', BAD)
        await b.close()
asyncio.run(main())
