import asyncio, base64
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width':1500,'height':950})).new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(700)
        setup = await pg.evaluate("""(()=>{const F=FP.curFloor(),ms=FP.markersOf(F.id);
          const ext=ms.filter(m=>{const t=FP.typeById(m.typeId);return t&&t.category==='ext'});
          const cab=ms.find(m=>FP.innerItems(m).some(c=>FP.typeById(c.typeId).category==='ext'));
          const door=ms.find(m=>FP.typeById(m.typeId).category==='door');
          ms.forEach(m=>m.label='');
          ext[0].label='หน้าลิฟต์โถง B'; ext[0].code='FE-001';
          cab.label='ข้างบันไดหนีไฟ 2'; cab.code='FH-007';
          if(door) door.label='ประตูทางออก ฝั่งตะวันออก';
          if(ext[1]) {ext[1].typeId=ext[0].typeId; ext[1].label='  หน้าลิฟต์โถง   B ';}
          window.__L={ext0:ext[0].code,cab:cab.code,hasDoor:!!door,nExt:ext.length};
          return window.__L})()""")
        print(setup)
        spy = """(args)=>{const F=FP.curFloor();const tx=[];const P=CanvasRenderingContext2D.prototype,ft=P.fillText;P.fillText=function(t,...a){tx.push(String(t));return ft.call(this,t,...a)};
          let c; try{ c = args.kind==='legend' ? FP.renderLegendCanvas(F,Object.assign({longSide:1800},args.o)) : FP.renderFloorCanvas(F,FP.S.img,Object.assign({longSide:1800,logo:false,title:true},args.o)); } finally { P.fillText=ft; }
          return {t:tx.join('|'),h:c.height,w:c.width}}"""
        await pg.evaluate("(()=>{window.__spy="+spy+"; return 1})()")
        R = lambda kind,o: pg.evaluate("(a)=>window.__spy(a)", {'kind':kind,'o':o})
        r = await R('legend',{})
        check('1a legend lists location text', 'หน้าลิฟต์โถง B' in r['t'], r['t'][:400])
        check('1b cabinet-contained extinguisher counted under cabinet location', 'ข้างบันไดหนีไฟ 2' in r['t'], r['t'][:400])
        check('1c non-extinguisher location (door) listed too, with unit รายการ', (not setup.get('hasDoor')) or ('ประตูทางออก ฝั่งตะวันออก' in r['t'] and '1 รายการ' in r['t']), r['t'][:600])
        check('1d no codes / (ในตู้) shown', 'FE-' not in r['t'] and 'FH-007' not in r['t'] and '(ในตู้)' not in r['t'], r['t'][:400])
        check('1e same location merged into one row with count', r['t'].count('หน้าลิฟต์โถง B')==1 and ('2 ถัง' in r['t'] or setup.get('nExt',0)<2), r['t'][:500])
        off = await R('legend',{'locs':False})
        check('2a locs:false hides rows', 'หน้าลิฟต์โถง B' not in off['t'] and 'ข้างบันไดหนีไฟ 2' not in off['t'])
        check('2b legend taller with locations', r['h']>off['h'], f"{r['h']} {off['h']}")
        fl = await R('floor',{'legend':True})
        check('3a plan page legend has locations', 'หน้าลิฟต์โถง B' in fl['t'] and 'ข้างบันไดหนีไฟ 2' in fl['t'])
        fl0 = await R('floor',{'legend':True,'locs':False})
        check('3b plan legend: locs:false hides them', 'หน้าลิฟต์โถง B' not in fl0['t'])
        # long text truncated
        await pg.evaluate("(()=>{FP.markersOf(FP.curFloor().id).find(m=>m.code==='FE-001').label='บริเวณทางเดินด้านหลังร้านค้าชั้นหนึ่งใกล้กับห้องเครื่องปรับอากาศและห้องควบคุมระบบไฟฟ้าส่วนกลางของอาคาร ติดผนังฝั่งทิศเหนือ'; return 1})()")
        rl = await R('legend',{})
        check('4 long location wraps to more lines (no ellipsis)', '…' not in rl['t'] and 'บริเวณทางเดิน' in rl['t'] and rl['h']>r['h'], str(rl['h'])+' vs '+str(r['h']))
        await pg.evaluate("(()=>{FP.markersOf(FP.curFloor().id).find(m=>m.code==='FE-001').label='หน้าลิฟต์โถง B'; return 1})()")
        # focus on door only -> no ext rows
        fo = await R('legend',{'focusType':'door_single'}) if await pg.evaluate("!!FP.typeById('door_single')") else None
        if fo: check('5 focus on a door type: no location rows', 'หน้าลิฟต์โถง B' not in fo['t'])
        # screenshot of legend
        png = await pg.evaluate("(()=>{const c=FP.renderLegendCanvas(FP.curFloor(),{longSide:1400});return c.toDataURL('image/png')})()")
        open('/tmp/legend_loc.png','wb').write(base64.b64decode(png.split(',')[1]))
        png = await pg.evaluate("(()=>{const c=FP.renderFloorCanvas(FP.curFloor(),FP.S.img,{longSide:1800,logo:false,title:true,legend:true});return c.toDataURL('image/png')})()")
        open('/tmp/plan_loc.png','wb').write(base64.b64decode(png.split(',')[1]))
        # dialog checkbox
        await pg.click('#btnExport'); await pg.wait_for_selector('#exLocs')
        check('6a export dialog has location checkbox, default on', await pg.evaluate("document.querySelector('#exLocs').checked")==True)
        await pg.click('#exLocs')
        check('6b untick persists', await pg.evaluate("localStorage.getItem('fp_legendloc')")=='0')
        check('7 no page errors', not errs, str(errs))
        await b.close()
    print(f'PASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
