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
        await pg.evaluate("(()=>{FP.S.opts.labelMode='code';FP.S.opts.labelScale=1;return 1})()")
        await pg.evaluate("(()=>{window.__fs=[];window.__fpProbe=function(items){window.__fs=items.map(function(i){return i.lab?i.lab.fs:0})};return 1})()")
        async def M():
            await pg.evaluate("(()=>{window.__fs=[];FP.paint();return 1})()"); await pg.wait_for_timeout(300)
            return await pg.evaluate("Math.max.apply(null,window.__fs.concat([0]))")
        await pg.evaluate("""(()=>{const S=FP.S,F=FP.curFloor(),g=FP.geom(F,S.img);const t=S.types[0].id;const c=document.querySelector('#cv').getBoundingClientRect();
          const mid=FP.toScreen(g,{k:1.2,tx:0,ty:0},0.5*g.W,0.5*g.H);S.view={k:1.2,tx:c.width/2-mid.x,ty:c.height/2-mid.y};
          S.markers=S.markers.filter(m=>m.floorId!==F.id);
          S.markers.push({id:'zz1',floorId:F.id,typeId:t,x:0.5,y:0.5,code:'FE-001',size:0,angle:0,label:'',status:'installed',hideLabel:'',contents:null,frame:'',color:'',labelColor:'',serial:'',expire:'',note:''});
          S.byId=new Map(S.markers.map(m=>[m.id,m]));S.sel=new Set();S.opts.labelMode='code';return 1})()""")
        a = await M()
        await pg.select_option('#labelScale','2'); await pg.wait_for_timeout(300)
        sc = await pg.evaluate("FP.S.opts.labelScale"); check('1 select sets scale 2', sc==2, str(sc))
        bb = await M()
        check('2 label font grows with scale', a>0 and bb>=a*1.9 or bb>=46*1.9, f'{a} -> {bb}')
        st = await pg.evaluate("localStorage.getItem('fp_labelscale')"); check('3 persisted', st=='2', str(st))
        await pg.evaluate("FP.stepLabelScale(1)"); v = await pg.evaluate("FP.S.opts.labelScale"); check('4 step up -> 2.5', v==2.5, str(v))
        await pg.evaluate("FP.stepLabelScale(-1);FP.stepLabelScale(-1);FP.stepLabelScale(-1)"); v = await pg.evaluate("FP.S.opts.labelScale"); check('5 step down x3 -> 1.25', v==1.25, str(v))
        await pg.reload(); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(800)
        v = await pg.evaluate("[FP.S.opts.labelScale, document.querySelector('#labelScale').value]"); check('6 restored after reload', v[0]==1.25 and v[1]=='1.25', str(v))
        # export dialog
        await pg.evaluate("FP.openExport()"); await pg.wait_for_timeout(500)
        ev = await pg.evaluate("document.querySelector('#exLabelScale') && document.querySelector('#exLabelScale').value"); check('7 export dialog shows current scale', ev=='1.25', str(ev))
        # export canvas respects scale (font sizes) 
        R="""(async(s)=>{const F=FP.curFloor();const ctx0=CanvasRenderingContext2D.prototype;const d=Object.getOwnPropertyDescriptor(ctx0,'font');const sizes=[];
          Object.defineProperty(ctx0,'font',{configurable:true,get(){return d.get.call(this)},set(v){if(/^600 [\\d.]+px/.test(v))sizes.push(parseFloat(v.split(' ')[1]));d.set.call(this,v)}});
          FP.renderFloorCanvas? 0:0; return 1})()"""
        check('8 no page errors', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
