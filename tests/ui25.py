import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
PROBE = """(()=>{ window.__items=[]; window.__fpProbe=function(items){ window.__items=items.map(function(it){return {id:it.m.id,type:it.m.typeId,col:it.col,r:{x0:it.r.x0,y0:it.r.y0,x1:it.r.x1,y1:it.r.y1},o:{x0:it.px,y0:it.py,x1:it.px+it.pw,y1:it.py+it.ph},hx:it.hx,hy:it.hy,x:it.x,y:it.y,merge:it.merge.map(function(n){return n.m.id}),lab:it.lab?{x0:it.lab.rc.x0,y0:it.lab.rc.y0,x1:it.lab.rc.x1,y1:it.lab.rc.y1}:null}}); }; return 1})()"""
SETUP = """(pts)=>{
  const S=FP.S, F=FP.curFloor(), g=FP.geom(F,S.img);
  const base={floorId:F.id,size:0,angle:0,label:'',status:'installed',hideLabel:'',contents:null,frame:'',color:'',labelColor:'',serial:'',expire:'',note:''};
  S.markers=S.markers.filter(m=>m.floorId!==F.id);
  const c=document.querySelector('#cv').getBoundingClientRect(), k=1.4;
  const mid=FP.toScreen(g,{k:k,tx:0,ty:0},0.5*g.W,0.5*g.H);
  S.view={k:k,tx:c.width/2-mid.x,ty:c.height/2-mid.y};
  pts.forEach(p=>{ let x=p.x,y=p.y; if(p.sx!==undefined){ const q=FP.toImage(g,S.view,c.width/2+p.sx,c.height/2+p.sy); x=q.x/g.W; y=q.y/g.H; }
    S.markers.push(Object.assign({},base,{id:p.id,typeId:p.t,x:x,y:y,code:p.id.toUpperCase()})); });
  S.byId=new Map(S.markers.map(m=>[m.id,m])); S.sel=new Set();
  S.opts.plate=true; S.opts.labelMode='code'; S.opts.grid=false;
  FP.emit('selection'); FP.paint(); return 1; }"""
OV = "(a,b)=>a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1"
async def items(pg):
    await pg.evaluate("(()=>{FP.paint(); return 1})()"); await pg.wait_for_timeout(150)
    return await pg.evaluate("window.__items")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width':1500,'height':950})).new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(600)
        await pg.evaluate(PROBE)
        ov = lambda a,c: a['x0']<c['x1'] and c['x0']<a['x1'] and a['y0']<c['y1'] and c['y0']<a['y1']
        # ---- 1 same type, overlapping, + far single
        await pg.evaluate("(()=>{ window.__setup="+SETUP+"; return 1})()")
        await pg.evaluate("window.__setup([{id:'a1',t:'ext_abc',sx:-22,sy:0},{id:'a2',t:'ext_abc',sx:22,sy:0},{id:'z',t:'ext_abc',sx:-300,sy:-250}])")
        it = {i['id']:i for i in await items(pg)}
        check('1a same type: two items listed as merge neighbours', it['a1']['merge']==['a2'] and it['a2']['merge']==['a1'], str(it['a1']['merge']))
        check('1b same type: plates not trimmed (union kept)', it['a1']['r']==it['a1']['o'] and it['a2']['r']==it['a2']['o'])
        check('1c far item untouched', it['z']['merge']==[] and it['z']['r']==it['z']['o'])
        la, lb = it['a1']['lab'], it['a2']['lab']
        check('1d labels of the pair do not overlap', la and lb and not ov(la,lb), str((la,lb)))
        check('1e labels do not cover the other plate', not ov(la,it['a2']['o']) and not ov(lb,it['a1']['o']), str((la,lb)))
        await pg.screenshot(path='/tmp/p1.png', clip={'x':380,'y':250,'width':400,'height':450})
        # ---- 2 extinguishers of different types, overlapping -> merged frame
        await pg.evaluate("window.__setup([{id:'b1',t:'ext_abc',sx:-31,sy:0},{id:'b2',t:'ext_co2',sx:31,sy:0}])")
        it = {i['id']:i for i in await items(pg)}
        a,c = it['b1'],it['b2']
        check('2a different extinguisher types (precondition)', a['type']!=c['type'])
        check('2b original plates overlap (precondition)', ov(a['o'],c['o']))
        check('2c different extinguisher types: frames merged (union)', a['merge']==['b2'] and c['merge']==['b1'] and a['r']==a['o'] and c['r']==c['o'], str((a['merge'],c['merge'])))
        check('2f labels do not overlap each other', a['lab'] and c['lab'] and not ov(a['lab'],c['lab']))
        await pg.screenshot(path='/tmp/p2.png', clip={'x':380,'y':250,'width':400,'height':450})
        # ---- 2d other categories with different types (doors) -> trimmed, not merged
        await pg.evaluate("""(()=>{ window.__setup([{id:'d1',t:'door_single',sx:0,sy:0},{id:'d2',t:'door_double',sx:0,sy:0}]);
           const F=FP.curFloor(),g=FP.geom(F,FP.S.img),v=FP.S.view,m1=FP.S.byId.get('d1'),m2=FP.S.byId.get('d2');
           const b1=FP.markerBox(m1,g,v,F),b2=FP.markerBox(m2,g,v,F);const dist=(b1.w+b2.w)/2+4;
           const c=document.querySelector('#cv').getBoundingClientRect();
           const q1=FP.toImage(g,v,c.width/2-dist/2,c.height/2),q2=FP.toImage(g,v,c.width/2+dist/2,c.height/2);
           m1.x=q1.x/g.W;m1.y=q1.y/g.H;m2.x=q2.x/g.W;m2.y=q2.y/g.H;FP.paint();return 1})()""")
        it = {i['id']:i for i in await items(pg)}
        a,c = it['d1'],it['d2']
        check('2d door types (not extinguishers): trimmed, not merged', ov(a['o'],c['o']) and a['merge']==[] and not ov(a['r'],c['r']), str((a['o'],c['o'],a['r'],c['r'])))
        def holds(i):
            r=i['r']; return r['x0']<=i['x']-i['hx'] and r['x1']>=i['x']+i['hx'] and r['y0']<=i['y']-i['hy'] and r['y1']>=i['y']+i['hy']
        check('2e icons stay inside their trimmed plates', holds(a) and holds(c))
        await pg.evaluate("window.__setup([{id:'k1',t:'ext_abc',sx:-22,sy:0},{id:'k2',t:'ext_abc',sx:22,sy:0}]); FP.S.byId.get('k2').color='#2563eb';")
        it = {i['id']:i for i in await items(pg)}
        check('2g same type but custom different colour: trimmed not merged', it['k1']['merge']==[] and not ov(it['k1']['r'],it['k2']['r']))
        # ---- 3 three in a row (chain) same type
        await pg.evaluate("window.__setup([{id:'c1',t:'ext_abc',sx:-44,sy:0},{id:'c2',t:'ext_abc',sx:0,sy:0},{id:'c3',t:'ext_abc',sx:44,sy:0}])")
        it = {i['id']:i for i in await items(pg)}
        ls=[it[k]['lab'] for k in ('c1','c2','c3')]
        check('3 chain of three: no two labels overlap', all(l for l in ls) and not any(ov(ls[i],ls[j]) for i in range(3) for j in range(i+1,3)))
        # ---- 4 duplicate / paste / pair spacing (grid off and on, any floor rotation)
        for grid in (False, True):
            await pg.evaluate("window.__setup([{id:'d1',t:'ext_abc',sx:0,sy:0}])")
            await pg.evaluate("(g=>{FP.S.opts.grid=g; FP.S.opts.gridSnap=g; FP.S.sel=new Set(['d1']); FP.emit('selection'); return 1})("+('true' if grid else 'false')+")")
            await pg.evaluate("(()=>{FP.duplicateSelected(); return 1})()")
            it = await items(pg)
            check(f'4a duplicate (grid={grid}): 2 items, frames separate', len(it)==2 and not ov(it[0]['o'],it[1]['o']) and it[0]['merge']==[], str([i['o'] for i in it]))
            await pg.evaluate("(()=>{FP.S.sel=new Set(['d1']); FP.copySel&&FP.copySel(); return 1})()")
        await pg.evaluate("window.__setup([{id:'e1',t:'ext_abc',x:.5,y:.5}]); FP.S.sel=new Set(['e1']);")
        await pg.keyboard.press('Control+c'); await pg.keyboard.press('Control+v'); await pg.wait_for_timeout(200)
        it = await items(pg)
        check('4b paste: frames separate', len(it)==2 and not ov(it[0]['o'],it[1]['o']), str(len(it)))
        # ---- 5 pair button same type / other type
        await pg.evaluate("window.__setup([{id:'f1',t:'ext_abc',x:.5,y:.5}]); FP.S.sel=new Set(['f1']); FP.emit('selection');")
        await pg.wait_for_selector('#pf_pairbtn', timeout=5000)
        check('5a pair UI present on single selection', True)
        n0 = len(await items(pg))
        await pg.click('#pf_pairbtn'); it = await items(pg)
        sel = await pg.evaluate("Array.from(FP.S.sel)")
        check('5b pair same type: +1 item, selected is the new one, frames separate', len(it)==n0+1 and len(sel)==1 and sel[0]!='f1' and not ov(it[0]['o'],it[1]['o']))
        await pg.evaluate("window.__setup([{id:'g1',t:'ext_abc',x:.5,y:.5}]); FP.S.sel=new Set(['g1']); FP.emit('selection');")
        await pg.wait_for_selector('#pf_pairtype'); await pg.select_option('#pf_pairtype','ext_co2'); await pg.click('#pf_pairbtn'); it = await items(pg)
        types = sorted(i['type'] for i in it)
        check('5c pair other type: co2 added, frames separate', types==['ext_abc','ext_co2'] and not ov(it[0]['o'],it[1]['o']), str(types))
        # near right edge -> goes left
        await pg.evaluate("window.__setup([{id:'h1',t:'ext_abc',x:.999,y:.5}]); FP.S.sel=new Set(['h1']); FP.emit('selection');")
        await pg.wait_for_selector('#pf_pairbtn'); await pg.click('#pf_pairbtn')
        m = await pg.evaluate("FP.S.markers.filter(m=>m.floorId===FP.curFloor().id).map(m=>[m.x,m.y])")
        check('5d near edge: new marker stays inside plan', all(0<=a<=1 and 0<=c<=1 for a,c in m) and len(m)==2, str(m))
        await pg.evaluate("window.__setup([{id:'i1',t:'ext_abc',x:.5,y:.5},{id:'i2',t:'ext_abc',x:.6,y:.5}]); FP.S.sel=new Set(['i1','i2']); FP.emit('selection');")
        await pg.wait_for_timeout(200)
        check('5e pair button hidden with multi-selection', await pg.locator('#pf_pairbtn').count()==0)
        # ---- 6 export path uses same drawing (noCull) without error
        await pg.evaluate("window.__setup([{id:'j1',t:'ext_abc',sx:-22,sy:0},{id:'j2',t:'ext_co2',sx:22,sy:0}])")
        await pg.click('#btnExport'); await pg.wait_for_selector('#exDate')
        async with pg.expect_download() as dl: await pg.click('button:has-text("PNG แปลน")')
        d = await dl.value; await d.save_as('/tmp/export_pair.png')
        check('6 export PNG produced', (await d.path()) is not None)
        check('7 no page errors', not errs, str(errs))
        await b.close()
    print(f'PASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
