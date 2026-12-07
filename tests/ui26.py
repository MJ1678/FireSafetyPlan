import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
KEY = """(o)=>{ (o.target?document.querySelector(o.target):document).dispatchEvent(new KeyboardEvent('keydown',{key:o.key,code:o.code,ctrlKey:!!o.ctrl,shiftKey:!!o.shift,bubbles:true,cancelable:true})); return 1 }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width':1500,'height':950})).new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(600)
        await pg.evaluate("(()=>{window.__k="+KEY+"; return 1})()")
        async def key(**o): await pg.evaluate("(o)=>window.__k(o)", o); await pg.wait_for_timeout(120)
        cnt = "FP.S.markers.filter(m=>m.floorId===FP.curFloor().id).length"
        n0 = await pg.evaluate(cnt); check('precondition: floor has markers', n0>0, str(n0))
        # Thai layout: Ctrl+ฟ (A) = select all
        await key(key='ฟ', code='KeyA', ctrl=True)
        check('1 Thai Ctrl+A selects all', await pg.evaluate("FP.S.sel.size")==n0)
        # Ctrl+ก (D) duplicate
        await pg.evaluate("(()=>{FP.S.sel=new Set([FP.S.markers.filter(m=>m.floorId===FP.curFloor().id)[0].id]); FP.emit('selection'); return 1})()")
        await key(key='ก', code='KeyD', ctrl=True)
        check('2 Thai Ctrl+D duplicates', await pg.evaluate(cnt)==n0+1)
        # Ctrl+ผ (Z) undo
        await key(key='ผ', code='KeyZ', ctrl=True)
        check('3 Thai Ctrl+Z undoes', await pg.evaluate(cnt)==n0)
        # Ctrl+Shift+Z redo
        await key(key='ผ', code='KeyZ', ctrl=True, shift=True)
        check('4 Thai Ctrl+Shift+Z redoes', await pg.evaluate(cnt)==n0+1)
        # copy + paste
        await pg.evaluate("(()=>{FP.S.sel=new Set([FP.S.markers.filter(m=>m.floorId===FP.curFloor().id)[0].id]); FP.emit('selection'); return 1})()")
        await key(key='แ', code='KeyC', ctrl=True)
        await key(key='อ', code='KeyV', ctrl=True)
        check('5 Thai Ctrl+C / Ctrl+V pastes', await pg.evaluate(cnt)==n0+2)
        # Delete
        await key(key='Delete', code='Delete')
        check('6 Delete removes selection', await pg.evaluate(cnt)==n0+1)
        # tools by Thai letters: H = pan (key ะ? Thai H is 'ี'), V = select ('อ'), M = measure ('ท')
        await key(key='ี', code='KeyH'); check('7a Thai H -> pan', await pg.evaluate("FP.S.tool")=='pan')
        await key(key='ท', code='KeyM'); check('7b Thai M -> measure', await pg.evaluate("FP.S.tool")=='measure')
        await key(key='อ', code='KeyV'); check('7c Thai V -> select', await pg.evaluate("FP.S.tool")=='select')
        # zoom keys
        k0 = await pg.evaluate("FP.S.view.k")
        await key(key='ช', code='Equal'); k1 = await pg.evaluate("FP.S.view.k")
        await key(key='ข', code='Minus'); k2 = await pg.evaluate("FP.S.view.k")
        check('8 Thai = / - zoom in / out', k1>k0 and k2<k1, f'{k0} {k1} {k2}')
        # Latin layout unchanged
        await pg.evaluate("(()=>{FP.S.sel.clear(); return 1})()")
        await key(key='a', code='KeyA', ctrl=True)
        check('9 Latin Ctrl+A still works', await pg.evaluate("FP.S.sel.size")>=1)
        # AZERTY-like: key 'q' on code KeyA must stay 'q' (no remap)
        check('10 normKey keeps ASCII key', await pg.evaluate("FP.normKey({key:'q',code:'KeyA'})")=='q')
        # focus stuck in select: after choosing a floor, shortcuts still work
        await pg.evaluate("(()=>{FP.S.sel.clear(); return 1})()")
        opts = await pg.evaluate("Array.from(document.querySelectorAll('#floorSelect option')).map(o=>o.value)")
        if len(opts)>1:
            await pg.select_option('#floorSelect', opts[1]); await pg.wait_for_timeout(600)
            foc = await pg.evaluate("document.activeElement && document.activeElement.tagName")
            check('11a select loses focus after choosing', foc!='SELECT', foc)
        await pg.select_option('#floorSelect', opts[0]); await pg.wait_for_timeout(600)
        await pg.focus('#floorSelect'); await pg.wait_for_timeout(100)
        await pg.evaluate("(()=>{FP.S.sel.clear(); return 1})()")
        await pg.evaluate("(o)=>window.__k(o)", dict(key='a', code='KeyA', ctrl=True, target='#floorSelect'))
        await pg.wait_for_timeout(150)
        check('11b Ctrl+A works even if select keeps focus', await pg.evaluate("FP.S.sel.size")>=1)
        # text input still protected
        await pg.evaluate("(()=>{FP.S.sel.clear(); var i=document.createElement('input'); i.id='tmpin'; document.body.appendChild(i); i.focus(); return 1})()")
        await pg.evaluate("(o)=>window.__k(o)", dict(key='a', code='KeyA', ctrl=True, target='#tmpin'))
        await pg.wait_for_timeout(100)
        check('12 Ctrl+A in a text field does not select markers', await pg.evaluate("FP.S.sel.size")==0)
        check('13 no page errors', not errs, str(errs))
        await b.close()
    print(f'PASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
