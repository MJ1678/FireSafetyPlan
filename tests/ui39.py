import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
CHANGE = "(()=>{const F=FP.curFloor();const id=FP.markersOf(F.id)[0].id;FP.patchMarkers([id],{label:'SV-%s'});window.__id=id;return id})()"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        ctx = await b.new_context(viewport={'width':1400,'height':900}); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("(()=>{const s=document.querySelector('#btnSave'),m=document.querySelector('#btnMode');const r=s.getBoundingClientRect();return {next:s.nextElementSibling&&s.nextElementSibling.id,vis:r.width>0&&r.height>0,txt:s.textContent.trim(),right:Math.round(r.right),mleft:Math.round(m.getBoundingClientRect().left)}})()")
        print(r)
        check('1 save button sits right before mode button and is visible', r['next']=='btnMode' and r['vis'] and r['txt']=='บันทึก', str(r))
        # clean state: click -> "no pending" toast
        await pg.click('#btnSave'); await pg.wait_for_timeout(400)
        t = await pg.evaluate("[...document.querySelectorAll('#toasts .toast')].map(e=>e.textContent).join('|')")
        check('2 click with nothing pending says nothing pending', 'ไม่มีรายการค้าง' in t, t)
        # make an edit and save before the 1.2s autosave fires
        await pg.evaluate(CHANGE % 'A'); await pg.wait_for_timeout(100)
        st = await pg.evaluate("({cls:document.querySelector('#btnSave').className,pend:FP.hasPending(),ss:FP.S.saveState})")
        check('3 button highlights when there is something unsaved', 'dirty' in st['cls'] and st['pend'], str(st))
        await pg.click('#btnSave'); await pg.wait_for_timeout(500)
        st = await pg.evaluate("({cls:document.querySelector('#btnSave').className,pend:FP.hasPending(),ss:FP.S.saveState,txt:document.querySelector('#saveState').textContent})")
        check('4 manual save flushes immediately, state ok', (not st['pend']) and st['ss']=='ok' and 'dirty' not in st['cls'], str(st))
        t = await pg.evaluate("[...document.querySelectorAll('#toasts .toast')].map(e=>e.textContent).join('|')")
        check('5 toast says saved', 'บันทึกแล้ว' in t, t)
        srv = await pg.evaluate("FP.api('api_getMarkers', FP.curFloor().id).then(ms=>(ms.find(m=>m.id===window.__id)||{}).label)")
        check('6 server really has the change', srv=='SV-A', str(srv))
        # Ctrl+S while typing in an input
        await pg.evaluate(CHANGE % 'B'); await pg.evaluate("(()=>{const i=document.createElement('input');i.id='tmpin';document.body.appendChild(i);i.focus()})()")
        await pg.keyboard.press('Control+s'); await pg.wait_for_timeout(500)
        srv = await pg.evaluate("FP.api('api_getMarkers', FP.curFloor().id).then(ms=>(ms.find(m=>m.id===window.__id)||{}).label)")
        check('7 Ctrl+S saves even from an input', srv=='SV-B' and not await pg.evaluate("FP.hasPending()"), str(srv))
        await pg.evaluate("document.querySelector('#tmpin').remove()")
        # viewing mode hides it
        await pg.evaluate("FP.setViewAs('view')"); await pg.wait_for_timeout(500)
        hid = await pg.evaluate("getComputedStyle(document.querySelector('#btnSave')).display")
        check('8 hidden in viewer mode', hid=='none', hid)
        await pg.evaluate("FP.setViewAs('edit')"); await pg.wait_for_timeout(500)
        check('9 visible again in edit mode', await pg.evaluate("getComputedStyle(document.querySelector('#btnSave')).display")!='none')
        check('10 no page errors (desktop)', not errs, str(errs))
        await b.close()
        # phone
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':780}, is_mobile=True, has_touch=True); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("(()=>{const s=document.querySelector('#btnSave');return {disp:getComputedStyle(s).display,sel:Math.round(document.querySelector('#floorSelect').getBoundingClientRect().width)}})()")
        print(r)
        check('11 phone: clean state hides top-bar button so the floor selector keeps its width', r['disp']=='none' and r['sel']>=120, str(r))
        await pg.evaluate(CHANGE % 'C'); await pg.wait_for_timeout(100)
        r = await pg.evaluate("(()=>{const s=document.querySelector('#btnSave');const r=s.getBoundingClientRect();return {disp:getComputedStyle(s).display,right:Math.round(r.right),vw:innerWidth,w:Math.round(r.width)}})()")
        check('11b phone: button appears inside screen when something is unsaved', r['disp']!='none' and r['w']>0 and r['right']<=r['vw'], str(r))
        await pg.tap('#btnSave'); await pg.wait_for_timeout(500)
        srv = await pg.evaluate("FP.api('api_getMarkers', FP.curFloor().id).then(ms=>(ms.find(m=>m.id===window.__id)||{}).label)")
        check('12 phone: tap saves', srv=='SV-C', str(srv))
        check('12b phone: hides again when saved', await pg.evaluate("getComputedStyle(document.querySelector('#btnSave')).display")=='none')
        # permanent button inside the More sheet
        await pg.evaluate("document.querySelector('#btnMoreTop').click()"); await pg.wait_for_timeout(700)
        r = await pg.evaluate("(()=>{const s=document.querySelector('#moreSheet #btnSave');if(!s)return null;const r=s.getBoundingClientRect();return {w:Math.round(r.width),txt:s.textContent.trim(),disp:getComputedStyle(s).display}})()")
        print(r)
        check('13a phone: More sheet has a permanent save button', r and r['disp']!='none' and r['w']>100 and 'บันทึก' in r['txt'], str(r))
        await pg.evaluate(CHANGE % 'D'); await pg.tap('#moreSheet #btnSave'); await pg.wait_for_timeout(500)
        srv = await pg.evaluate("FP.api('api_getMarkers', FP.curFloor().id).then(ms=>(ms.find(m=>m.id===window.__id)||{}).label)")
        check('13b phone: More-sheet button saves', srv=='SV-D', str(srv))
        await pg.evaluate("document.querySelector('.sheet-back').click()"); await pg.wait_for_timeout(500)
        back = await pg.evaluate("document.querySelector('#btnSave').parentElement.id")
        check('13c button returns to the top bar after closing the sheet', back=='topbar', back)
        check('14 no page errors (phone)', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
