import asyncio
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
        setup = await pg.evaluate("""(()=>{const S=FP.S,F=FP.curFloor();
          const extT=S.types.find(t=>t.category==='ext');const cabT=S.types.find(t=>t.category==='hose'||/hose/i.test(t.name))||S.types.find(t=>t.category!=='ext');
          const base={floorId:F.id,size:0,angle:0,label:'',status:'installed',hideLabel:'',frame:'',color:'',labelColor:'',serial:'',expire:'',note:''};
          S.markers=S.markers.filter(m=>m.floorId!==F.id);
          S.markers.push(Object.assign({},base,{id:'e0',typeId:extT.id,x:0.2,y:0.5,code:'E0',contents:null}));
          [0.3,0.4].forEach((x,i)=>S.markers.push(Object.assign({},base,{id:'cb'+i,typeId:cabT.id,x:x,y:0.5,code:'CB-'+i,contents:[{name:'ถังดับเพลิง',qty:2,typeId:extT.id,note:''}]})));
          S.byId=new Map(S.markers.map(m=>[m.id,m]));
          cabT.name='ตู้ดับเพลิงชนิดที่มีชื่อยาวมากมากมากมากมาก ทดสอบการขึ้นบรรทัดใหม่ในหน้าเครื่องมือ';
          window.__X=extT.id;window.__C=cabT.id;
          FP.emit('markers');FP.emit('floor');
          return {ext:extT.id,cab:cabT.id}})()""")
        print(setup)
        for mode in ('editor','viewer'):
            if mode=='viewer':
                await pg.evaluate("FP.S.user.role='viewer';FP.emit('floor')"); await pg.wait_for_timeout(300)
            n = await pg.evaluate("(()=>{const el=document.querySelector('[data-typecount=\"'+window.__X+'\"]');return el?el.textContent:null})()")
            check(mode+': ext tile counts 1 own + 2x2 in cabinets = 5', n=='5', str(n))
            cn = await pg.evaluate("(()=>{const el=document.querySelector('[data-typecount=\"'+window.__C+'\"]');return el?el.textContent:null})()")
            check(mode+': cabinet tile count = 2', cn=='2', str(cn))
        nm = await pg.evaluate("""(()=>{const el=document.querySelector('.tile[data-type="'+window.__C+'"] .nm');const r=el.getBoundingClientRect();const t=el.closest('.tile').getBoundingClientRect();
          return {sh:el.scrollHeight,ch:el.clientHeight,w:r.width,tw:t.width,lines:Math.round(r.height/(parseFloat(getComputedStyle(el).lineHeight)||14)),ov:getComputedStyle(el).overflow,clamp:getComputedStyle(el).webkitLineClamp}})()""")
        print(nm)
        check('long name not clipped (scrollHeight<=clientHeight)', nm['sh']<=nm['ch']+1, str(nm))
        check('long name wraps >2 lines (not clamped)', nm['lines']>=3 and nm['clamp']=='none', str(nm))
        check('name stays inside tile width', nm['w']<=nm['tw'], str(nm))
        check('no page errors', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
