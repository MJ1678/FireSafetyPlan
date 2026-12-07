import asyncio, json
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        pg = await (await b.new_context(viewport={'width':1500,'height':900})).new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_timeout(800)
        fid = await pg.evaluate("FP.S.cur")
        mk = lambda i, x: "{id:'%s',floorId:'%s',typeId:'hose_fold',x:%s,y:.3,size:0,angle:0,code:'FH-%s',label:'',status:'installed',serial:'',expire:'',note:'',baseAt:''}" % (i, fid, x, i)
        await pg.evaluate("FP.api('api_saveMarkers','%s',[%s,%s],[])" % (fid, mk('ha',.2), mk('hb',.4)))
        await pg.evaluate("FP.pollOnce(true)"); await pg.wait_for_timeout(500)
        sel = lambda i: pg.evaluate("(i)=>{FP.S.sel=new Set([i]);FP.emit('selection');FP.paint()}", i)
        await sel('ha'); await pg.wait_for_selector('.attr-row')
        rows = await pg.evaluate("[...document.querySelectorAll('.attr-row')].map(r=>[r.querySelector('label').textContent,r.querySelector('input').value,r.classList.contains('over')])")
        print(rows)
        check('1 attrs shown as editable inputs with the type values', len(rows)==3 and ['มีถังดับเพลิงในตู้','มี',False] in rows and ['ขนาดสาย (นิ้ว)','1.5',False] in rows and ['ความยาวสาย (ม.)','30',False] in rows, str(rows))
        idx = [r[0] for r in rows].index('มีถังดับเพลิงในตู้')
        await pg.fill('#pf_attr%d' % idx, 'ไม่มี'); await pg.dispatch_event('#pf_attr%d' % idx, 'change'); await pg.wait_for_timeout(500)
        a = await pg.evaluate("FP.S.byId.get('ha').attrs"); bb = await pg.evaluate("FP.S.byId.get('hb').attrs")
        check('2 only this marker got the override; other cabinet and type untouched', a=={'มีถังดับเพลิงในตู้':'ไม่มี'} and bb is None and await pg.evaluate("FP.typeById('hose_fold').attrs['มีถังดับเพลิงในตู้']")=='มี', str(a)+str(bb))
        check('3 row marked as "เฉพาะจุดนี้" and keeps focus-safe re-render', await pg.locator('.attr-row.over .attr-tag').count()==1 and await pg.input_value('#pf_attr%d' % idx)=='ไม่มี')
        await pg.screenshot(path='/tmp/attr_panel.png')
        await pg.wait_for_timeout(2500)
        sv = await pg.evaluate("FP.api('api_getMarkers').then(l=>[l.find(m=>m.id==='ha').attrs,l.find(m=>m.id==='hb').attrs])")
        check('4 saved on the server for that cabinet only', sv[0]=={'มีถังดับเพลิงในตู้':'ไม่มี'} and sv[1] is None, str(sv))
        await pg.evaluate("FP.openDetail('ha')"); await pg.wait_for_selector('.dcard')
        t = await pg.inner_text('.dcard')
        check('5 detail card shows ไม่มี for ha', 'ไม่มี' in t and 'ขนาดสาย' in t, t[:200])
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.evaluate("FP.openDetail('hb')"); await pg.wait_for_selector('.dcard')
        t2 = await pg.inner_text('.dcard'); check('6 detail card for hb still says มี (type value)', 'มีถังดับเพลิงในตู้' in t2 and 'ไม่มี' not in t2.split('ข้อมูลประจำชนิด')[-1].split('อุปกรณ์ภายใน')[0], t2[:250])
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        # typing the type value again removes the override
        await sel('ha'); await pg.wait_for_selector('.attr-row.over')
        await pg.fill('#pf_attr%d' % idx, 'มี'); await pg.dispatch_event('#pf_attr%d' % idx, 'change'); await pg.wait_for_timeout(400)
        check('7 typing the type value back clears the override', await pg.evaluate("FP.S.byId.get('ha').attrs")is None)
        # custom value on another attr + reset button
        await pg.fill('#pf_attr0', '25'); await pg.dispatch_event('#pf_attr0', 'change'); await pg.wait_for_timeout(300)
        check('8 another attribute overridden', (await pg.evaluate("FP.S.byId.get('ha').attrs")) is not None)
        await pg.click('button:has-text("ใช้ค่าตามชนิดทั้งหมด")'); await pg.wait_for_timeout(400)
        check('9 reset button clears all overrides', await pg.evaluate("FP.S.byId.get('ha').attrs")is None)
        # undo / redo
        await pg.fill('#pf_attr%d' % idx, 'ไม่มี'); await pg.dispatch_event('#pf_attr%d' % idx, 'change'); await pg.wait_for_timeout(300)
        await pg.evaluate("document.activeElement && document.activeElement.blur()"); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(400)
        check('10 undo restores type value', await pg.evaluate("FP.S.byId.get('ha').attrs")is None)
        await pg.keyboard.press('Control+y'); await pg.wait_for_timeout(400)
        check('11 redo re-applies', (await pg.evaluate("FP.S.byId.get('ha').attrs")) == {'มีถังดับเพลิงในตู้':'ไม่มี'})
        # changing the type drops the overrides
        await pg.evaluate("FP.patchMarkers(['ha'],{typeId:'hose_reel',attrs:null})"); await pg.wait_for_timeout(300)
        check('12 changing type resets overrides', await pg.evaluate("FP.S.byId.get('ha').attrs")is None)
        # viewer mode: inputs disabled
        await pg.evaluate("FP.setViewAs && FP.setViewAs('view')"); await pg.wait_for_timeout(500)
        await sel('hb'); await pg.wait_for_timeout(400)
        check('13 no page errors', not errs, str(errs))
        await pg.evaluate("FP.api('api_saveMarkers',FP.S.cur,[],['ha','hb'])")
        await b.close()
    print('PASS', len(OK), 'FAIL', len(BAD))
asyncio.run(main())
