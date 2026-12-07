import asyncio, base64
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        ctx = await b.new_context(viewport={'width':1400,'height':900}); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(1000)
        setup = await pg.evaluate("""(()=>{const S=FP.S,F=FP.curFloor();const ms=FP.markersOf(F.id);ms.forEach(m=>m.label='');
          const ext=ms.filter(m=>FP.typeById(m.typeId).category==='ext');const cab=ms.find(m=>FP.innerItems(m).length);
          ext[0].label='โถงลิฟต์ A'; if(ext[1]) ext[1].label='  โถงลิฟต์   A '; if(ext[2]) ext[2].label='ลานจอดรถ'; cab.label='โถงลิฟต์ A';
          localStorage.setItem('fp_sumarea','0');
          const ab=FP.areaBreakdown(F.id); const sm=FP.computeSummary([F.id]).rows[0];
          return {areas:ab.map(a=>[a.loc,a.total]), floorTotal:sm.total, sumAreas:ab.reduce((x,a)=>x+a.total,0)}})()""")
        print(setup)
        check('1 area totals add up to floor total (incl. inner items)', setup['floorTotal']==setup['sumAreas'], str(setup))
        check('2 same area with spaces merged; unlabeled last', [a[0] for a in setup['areas']][:2]==['ลานจอดรถ','โถงลิฟต์ A'] or [a[0] for a in setup['areas']][0] in ('โถงลิฟต์ A','ลานจอดรถ') and setup['areas'][-1][0]=='', str(setup['areas']))
        await pg.evaluate("FP.openSummaryModal()"); await pg.wait_for_selector('#sumArea', timeout=5000)
        n0 = await pg.evaluate("document.querySelectorAll('tr.sub-area').length")
        check('3 off by default → no area rows', n0==0, str(n0))
        await pg.click('#sumArea'); await pg.wait_for_timeout(300)
        n1 = await pg.evaluate("document.querySelectorAll('tr.sub-area').length")
        txt = await pg.evaluate("Array.from(document.querySelectorAll('tr.sub-area')).map(r=>r.innerText.replace(/\\s+/g,' ')).join(' | ')")
        check('4 checkbox adds area rows under floors', n1>=2 and 'โถงลิฟต์ A' in txt and 'ไม่ระบุพื้นที่' in txt, txt[:300])
        st = await pg.evaluate("localStorage.getItem('fp_sumarea')"); check('5 remembered', st=='1', st)
        csv = await pg.evaluate("(()=>{const sm=FP.computeSummary();return 1})()")
        # canvas
        r = await pg.evaluate("""(()=>{const ids=FP.S.floors.map(f=>f.id);const P=CanvasRenderingContext2D.prototype,ft=P.fillText,tx=[];P.fillText=function(a,...r){tx.push(String(a));return ft.call(this,a,...r)};
          let c0,c1;try{c0=FP.renderSummaryCanvas(ids,true,'',{areas:false});const n0=tx.length;c1=FP.renderSummaryCanvas(ids,true,'',{areas:true});window.__png=c1.toDataURL('image/png');return {h0:c0.height,h1:c1.height,w1:c1.width,more:tx.length-n0>n0,hasArea:tx.some(t=>t.indexOf('โถงลิฟต์ A')>=0),hasUn:tx.some(t=>t.indexOf('ไม่ระบุพื้นที่')>=0)}}finally{P.fillText=ft}})()""")
        print(r)
        check('6 PDF/PNG summary canvas draws area rows', r['hasArea'] and r['hasUn'] and r['more'], str(r))
        d = await pg.evaluate("window.__png"); open('/tmp/summary_area.png','wb').write(base64.b64decode(d.split(',')[1]))
        await pg.keyboard.press('Escape')
        await pg.evaluate("FP.openExport()"); await pg.wait_for_timeout(400)
        ex = await pg.evaluate("document.querySelector('#exSumArea') && document.querySelector('#exSumArea').checked")
        check('7 export dialog has checkbox, initial = remembered', ex==True, str(ex))
        check('8 no page errors', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
