import asyncio, urllib.request
from playwright.async_api import async_playwright
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
URL='http://localhost:8765/'
async def run(b, w, h, phone):
    tok = urllib.request.urlopen(URL+'debug/token').read().decode()
    ctx = await b.new_context(viewport={'width':w,'height':h}, has_touch=phone, is_mobile=phone, device_scale_factor=2 if phone else 1)
    pg = await ctx.new_page(); errs=[]
    pg.on('console', lambda m: errs.append(m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text and '404' not in m.text and 'fonts.g' not in m.text and 'Failed to load resource' not in m.text else None)
    pg.on('pageerror', lambda e: errs.append('[pageerror] '+str(e)))
    await pg.goto(URL+'?s='+tok); await pg.wait_for_function("window.FP && FP.S.img && FP.S.cur", timeout=25000); await pg.wait_for_timeout(900)
    tag = 'phone' if phone else 'desk'
    # find an inner type present inside cabinets
    info = await pg.evaluate("""()=>{const F=FP.curFloor();const all=FP.markersOf(F.id);
      const inner={};all.forEach(m=>FP.innerItems(m).forEach(c=>{inner[c.typeId]=(inner[c.typeId]||0)+c.qty}));
      const tid=Object.keys(inner)[0];
      return {tid, innerQty:inner[tid], total:all.length, direct:all.filter(m=>m.typeId===tid).length, cabs:all.filter(m=>m.typeId!==tid&&FP.innerItems(m).some(c=>c.typeId===tid)).length}}""")
    check(tag+': scenario has extinguisher inside cabinet', info['tid'] and info['cabs']>=1, str(info))
    tid = info['tid']
    # open tools and tap tile
    if phone: await pg.click('#phoneNav .nv[data-k=props]') if False else None
    if phone:
        # viewer phone nav has no tools tab → use API like the UI does
        pass
    if phone:
        await pg.click('#phoneNav .nv[data-k=tools]'); await pg.wait_for_timeout(400)
    await pg.locator('#paneTools .tile[data-type="'+tid+'"]').scroll_into_view_if_needed()
    await pg.locator('#paneTools .tile[data-type="'+tid+'"]').click()
    if phone:
        await pg.screenshot(path='f_phone_tiles.png')
        await pg.click('#left .sh-close'); await pg.wait_for_timeout(350)
    check(tag+': focus set via tile', await pg.evaluate("FP.S.focusType")==tid)
    await pg.wait_for_timeout(300)
    d = await pg.evaluate("""()=>{const F=FP.curFloor();const l=FP.displayMarkers(F.id);return {n:l.length, types:[...new Set(l.map(m=>m.typeId))], virt:l.filter(m=>m._virt).length}}""")
    check(tag+': other types hidden (only focused type drawn)', d['types']==[tid], str(d))
    check(tag+': cabinets shown as the extinguisher', d['virt']==info['cabs'], str(d))
    check(tag+': count = direct + cabinets', d['n']==info['direct']+info['cabs'], str(d))
    # alpha dimming gone: count of strokeText labels / draw via canvas pixel: ensure no marker drawn with globalAlpha .22
    await pg.screenshot(path=f'f_{tag}_focus.png')
    sz = await pg.evaluate("""()=>{const F=FP.curFloor(),g=FP.getG();const dm=FP.displayMarkers(F.id).filter(m=>m._virt);return dm.map(v=>{const real=FP.S.byId.get(v.id);return [FP.markerBox(v,g,FP.S.view,F).s, FP.markerBox(real,g,FP.S.view,F).s]})}""")
    check(tag+': extinguisher icon size equals the cabinet icon size', len(sz)>0 and all(abs(a-b)<1e-6 for a,b in sz), str(sz))
    # tap on a cabinet-as-extinguisher selects the real cabinet and shows its detail
    pos = await pg.evaluate("""()=>{const F=FP.curFloor(),g=FP.getG();const m=FP.displayMarkers(F.id).find(m=>m._virt);const b=FP.markerBox(m,g,FP.S.view,F);const r=document.querySelector('#cv').getBoundingClientRect();return {id:m.id,x:r.left+b.cx,y:r.top+b.cy,w:b.w}}""")
    if phone:
        await pg.touchscreen.tap(pos['x'], pos['y'])
    else:
        await pg.mouse.click(pos['x'], pos['y'])
    await pg.wait_for_timeout(500)
    check(tag+': tap selects the cabinet (real id)', await pg.evaluate("(id)=>FP.S.sel.has(id)", pos['id']))
    check(tag+': detail card shows cabinet contents', await pg.locator('#paneProps .dcard').count()==1)
    await pg.screenshot(path=f'f_{tag}_sel.png')
    # inner item details: set attrs/desc on the linked type, rerender card
    det = await pg.evaluate("""(t)=>{const T=FP.typeById(t);T.desc='ผงเคมีแห้ง ใช้ดับไฟประเภท A B C';T.attrs={'ขนาด':'10 ปอนด์','สารดับเพลิง':'ผงเคมีแห้ง'};
      const m=FP.S.byId.get([...FP.S.sel][0]);const c=FP.detailCard(m);const it=[...c.querySelectorAll('.dc-ct.linked')].find(x=>x.textContent.includes(T.name));
      return it?{t:it.textContent, attrs:it.querySelectorAll('.dc-attrs span').length, desc:!!it.querySelector('.dc-cdesc'), cat:!!it.querySelector('.dc-cat')}:null}""", tid)
    check(tag+': inner item shows type name, category, description, attributes', det and det['attrs']==2 and det['desc'] and det['cat'], str(det))
    # hidden types cannot be selected: click where a door was
    hid = await pg.evaluate("""(t)=>{const F=FP.curFloor(),g=FP.getG();FP.S.sel.clear();const m=FP.markersOf(F.id).find(m=>m.typeId!==t && !FP.innerItems(m).some(c=>c.typeId===t));if(!m)return null;const b=FP.markerBox(m,g,FP.S.view,F);const r=document.querySelector('#cv').getBoundingClientRect();return {id:m.id,x:r.left+b.cx,y:r.top+b.cy}}""", tid)
    if hid:
        await pg.evaluate("FP.emit('selection')")
        if phone: await pg.touchscreen.tap(hid['x'], hid['y'])
        else: await pg.mouse.click(hid['x'], hid['y'])
        await pg.wait_for_timeout(300)
        check(tag+': hidden icon cannot be selected', not await pg.evaluate("(id)=>FP.S.sel.has(id)", hid['id']))
    # clear focus
    await pg.evaluate("FP.clearFocus()"); await pg.wait_for_timeout(200)
    n = await pg.evaluate("FP.displayMarkers(FP.curFloor().id).length")
    check(tag+': clear shows all', n==info['total'], str(n))
    check(tag+': no console errors', not errs, str(errs[:3]))
    await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        await run(b, 1500, 900, False)
        await run(b, 390, 844, True)
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
