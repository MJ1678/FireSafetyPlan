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
        setup = await pg.evaluate("""(()=>{const S=FP.S,F=FP.curFloor();const g=FP.geom(F,S.img);
          const extT=S.types.filter(t=>t.category==='ext');const cabT=S.types.find(t=>t.category==='hose'||/hose/i.test(t.name))||S.types.find(t=>t.category!=='ext');
          const base={floorId:F.id,size:0,angle:0,label:'',status:'installed',hideLabel:'',contents:null,frame:'',color:'',labelColor:'',serial:'',expire:'',note:''};
          S.markers=S.markers.filter(m=>m.floorId!==F.id);
          [0.3,0.4,0.5].forEach((x,i)=>S.markers.push(Object.assign({},base,{id:'cb'+i,typeId:cabT.id,x:x,y:0.5,code:'CB-'+i})));
          S.byId=new Map(S.markers.map(m=>[m.id,m]));
          S.sel=new Set(['cb0','cb1','cb2']);FP.emit('selection');FP.paint();
          window.__X=extT[1]?extT[1].id:extT[0].id;
          return {cab:cabT.id,x:window.__X,def:(cabT.contents||[]).length}})()""")
        print(setup)
        await pg.wait_for_selector('#pf_inbtn', timeout=5000)
        check('1 multi-select shows add-inside controls', True)
        qtyOf = "(id)=>FP.innerItems(FP.S.byId.get(id)).filter(c=>c.typeId===window.__X).reduce((a,c)=>a+c.qty,0)"
        await pg.select_option('#pf_intype', await pg.evaluate("window.__X")); await pg.fill('#pf_inqty','2'); await pg.select_option('#pf_inact','add'); await pg.click('#pf_inbtn'); await pg.wait_for_timeout(300)
        q = [await pg.evaluate(f"({qtyOf})('cb{i}')") for i in range(3)]
        check('2 add 2 to every selected cabinet', all(v>=2 for v in q), str(q))
        base = q[0]
        print('ctrl after 1st:', await pg.evaluate("[document.querySelector('#pf_intype').value,document.querySelector('#pf_inqty').value,document.querySelector('#pf_inact').value,window.__X,localStorage.getItem('fp_innertype')]"), q)
        await pg.click('#pf_inbtn'); await pg.wait_for_timeout(300)
        q2 = [await pg.evaluate(f"({qtyOf})('cb{i}')") for i in range(3)]
        check('3 add again accumulates', all(q2[i]==q[i]+2 for i in range(3)), str(q2))
        await pg.select_option('#pf_inact','set'); await pg.fill('#pf_inqty','5'); await pg.click('#pf_inbtn'); await pg.wait_for_timeout(300)
        q3 = [await pg.evaluate(f"({qtyOf})('cb{i}')") for i in range(3)]
        check('4 set count to 5', q3==[5,5,5], str(q3))
        # keeps other contents of cabinet
        oth = await pg.evaluate("FP.S.byId.get('cb0').contents.length")
        await pg.evaluate("FP.undo()"); await pg.wait_for_timeout(200)
        q4 = [await pg.evaluate(f"({qtyOf})('cb{i}')") for i in range(3)]
        check('5 one undo reverts the last bulk action for all cabinets', q4==q2, str(q4))
        await pg.select_option('#pf_inact','del'); await pg.click('#pf_inbtn'); await pg.wait_for_timeout(300)
        q5 = [await pg.evaluate(f"({qtyOf})('cb{i}')") for i in range(3)]
        check('6 remove type from all', q5==[0,0,0], str(q5))
        # summary counts
        tot = await pg.evaluate("(()=>{const r=FP.computeSummary([FP.curFloor().id]).tot;return r.byType[window.__X]||0})()")
        check('7 summary excludes removed type', tot==0, str(tot))
        check('8 no page errors', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
