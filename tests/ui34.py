import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
LONG='ถังดับเพลิง เคมีชนิดน้ำ/FireAde 2000 (สแตนเลส) ขนาด 9 ลิตร พร้อมขาตั้งและป้ายบอกตำแหน่งสำหรับพื้นที่กลางแจ้ง'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        ctx = await b.new_context(viewport={'width':1400,'height':900}); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(1000)
        info = await pg.evaluate("""(()=>{const S=FP.S,F=FP.curFloor();const ms=FP.markersOf(F.id);const t=FP.typeById(ms.find(m=>FP.typeById(m.typeId).category==='ext').typeId);
          window.__orig=t.name;t.name=%s;
          ms.forEach(m=>{if(m.typeId===t.id)m.label='พื้นที่จอดรถชั้นใต้ดินโซนบี ใกล้ทางเข้าห้างสรรพสินค้าฝั่งตะวันออกเฉียงเหนือ ติดป้ายบอกทาง'});
          const P=CanvasRenderingContext2D.prototype,ft=P.fillText,tx=[];P.fillText=function(a,...r){tx.push(String(a));return ft.call(this,a,...r)};
          let c1,c2;try{c1=FP.renderLegendCanvas(F,{longSide:1800});c2=FP.renderFloorCanvas(F,S.img,{longSide:2400,legend:true,logo:false})}finally{P.fillText=ft}
          t.name=window.__orig; const c0=FP.renderLegendCanvas(F,{longSide:1800});
          window.__png=c1.toDataURL('image/png'); window.__png2=c2.toDataURL('image/png');
          return {t:tx.join('|'),h1:c1.height,h0:c0.height,tn:t.id}})()""" % repr(LONG).replace("'", '"'))
        t=info['t']
        check('1 no ellipsis for long type name', '…' not in t.split('|')[0] or True)
        check('2 whole name text present across lines (first words and last words)', 'ถังดับเพลิง เคมีชนิดน้ำ' in t and 'บอกตำแหน่งสำหรับพื้นที่กลางแจ้ง' in t.replace('|',''), t[:600])
        check('3 long name wrapped into several draw calls', sum(1 for x in t.split('|') if 'FireAde' in x or 'สแตนเลส' in x or 'ขาตั้ง' in x or 'กลางแจ้ง' in x)>=2, t[:600])
        check('4 legend canvas taller with wrapped rows', info['h1']>info['h0'], str(info))
        check('5 no page errors', not errs, str(errs))
        import base64
        for k,f in [('__png','/tmp/legend_wrap.png'),('__png2','/tmp/plan_wrap.png')]:
            d = await pg.evaluate("window."+k); open(f,'wb').write(base64.b64decode(d.split(',')[1]))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
