import asyncio, base64
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width':1500,'height':950})).new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(700)
        await pg.evaluate("""(()=>{window.__co=null;window.__fpProbeCo=function(gs,items){window.__co={groups:gs.map(function(g){return {text:g.text,n:g.its.length,box:g.box,lines:g.lines,ids:g.its.map(function(i){return i.m.id})}}),plates:items.map(function(i){return {id:i.m.id,x0:i.px,y0:i.py,x1:i.px+i.pw,y1:i.py+i.ph}})}};return 1})()"""); 
        setup = await pg.evaluate("""(()=>{const F=FP.curFloor(),S=FP.S;
          const base={floorId:F.id,size:0,angle:0,label:'',status:'installed',hideLabel:'',contents:null,frame:'',color:'',labelColor:'',serial:'',expire:'',note:''};
          S.markers=S.markers.filter(m=>m.floorId!==F.id);
          const add=(id,t,x,y,label)=>{const m=Object.assign({},base,{id:id,typeId:t,x:x,y:y,code:id.toUpperCase(),label:label});S.markers.push(m);};
          // pair of extinguishers (different types) with same location, a single one, a door, an unlabeled ext, plus a dense cluster
          add('p1','ext_abc',.30,.40,'หน้าลิฟต์โถง B'); add('p2','ext_co2',.3055,.40,'หน้าลิฟต์โถง B');
          add('s1','ext_foam',.55,.45,'ข้างบันไดหนีไฟ 2 ฝั่งตะวันออก ใกล้ห้องควบคุม');
          add('d1','door_single',.70,.50,'ประตูทางออก ฝั่งตะวันออก');
          add('n1','ext_abc',.45,.60,'');
          for(let i=0;i<10;i++) add('c'+i,i%2?'ext_abc':'ext_co2',.40+0.011*i,.30+0.006*(i%3),'โซน C ตำแหน่ง '+(i+1));
          S.byId=new Map(S.markers.map(m=>[m.id,m]));
          return S.markers.length})()""")
        spy = """(args)=>{const F=FP.curFloor();const tx=[];const P=CanvasRenderingContext2D.prototype,ft=P.fillText;P.fillText=function(t,...a){tx.push(String(t));return ft.call(this,t,...a)};
          let c; try{ c=FP.renderFloorCanvas(F,FP.S.img,Object.assign({longSide:2400,logo:false,title:true,labelMode:'both'},args)); } finally { P.fillText=ft; }
          return {t:tx,url:args.__img?c.toDataURL('image/png'):''}}"""
        await pg.evaluate("(()=>{window.__spy="+spy+"; return 1})()")
        off = await pg.evaluate("(a)=>window.__spy(a)", {})
        check('1 without callout: labels drawn under icons (both mode)', 'หน้าลิฟต์โถง B' in off['t'] and off['t'].count('หน้าลิฟต์โถง B')==2, str(off['t'].count('หน้าลิฟต์โถง B')))
        check('1b no callout data when off', await pg.evaluate("window.__co")==None)
        on = await pg.evaluate("(a)=>window.__spy(a)", {'callout':{'scope':'all'},'__img':True})
        co = await pg.evaluate("window.__co")
        gs = co['groups']
        check('2a one callout per distinct text (pair shares one box)', any(g['text']=='หน้าลิฟต์โถง B' and g['n']==2 for g in gs), str([(g['text'],g['n']) for g in gs]))
        check('2b callout count = labelled markers grouped (pair merged)', len(gs)==1+1+1+10, str(len(gs)))
        check('2c location text drawn once for the pair (callout), not under icons', on['t'].count('หน้าลิฟต์โถง B')==1, str(on['t'].count('หน้าลิฟต์โถง B')))
        check('2d codes still drawn under icons', 'P1' in on['t'] and 'S1' in on['t'])
        check('2e unlabeled ext has no callout', not any('N1' in g['ids'] for g in gs) and not any(i for g in gs for i in g['ids'] if i=='n1'))
        check('2f long text wrapped (<=3 lines) / ellipsis allowed', all(len(g['lines'])<=3 for g in gs))
        ov = lambda a,c: a['x0']<c['x1'] and c['x0']<a['x1'] and a['y0']<c['y1'] and c['y0']<a['y1']
        boxes=[g['box'] for g in gs]
        bad=[(i,j) for i in range(len(boxes)) for j in range(i+1,len(boxes)) if ov(boxes[i],boxes[j])]
        check('3a callout boxes do not overlap each other', not bad, str(bad[:5]))
        plates={p['id']:p for p in co['plates']}
        bad2=[(g['text'],pid) for g in gs for pid,pl in plates.items() if pid not in g['ids'] and ov(g['box'],pl)]
        check('3b callout boxes do not cover other markers', not bad2, str(bad2[:5]))
        # inside plan bounds: boxes within canvas
        W,H = await pg.evaluate("(()=>{const c=FP.renderFloorCanvas(FP.curFloor(),FP.S.img,{longSide:2400,logo:false,title:true});return [c.width,c.height]})()")
        check('3c boxes inside canvas', all(b['x0']>=0 and b['y0']>=0 and b['x1']<=W and b['y1']<=H for b in boxes))
        scope = await pg.evaluate("(a)=>window.__spy(a)", {'callout':{'scope':'ext'}})
        co2 = await pg.evaluate("window.__co")
        check('4a scope ext: door not a callout', not any(g['text'].startswith('ประตู') for g in co2['groups']) and len(co2['groups'])==len(gs)-1, str([g['text'] for g in co2['groups']]))
        check('4b scope ext: door label still under its icon (both mode)', scope['t'].count('ประตูทางออก ฝั่งตะวันออก')==1)
        open('/tmp/callout.png','wb').write(base64.b64decode(on['url'].split(',')[1]) if on['url'] else b'')
        # dialog option
        await pg.click('#btnExport'); await pg.wait_for_selector('#exCallout')
        check('5a export dialog: callout checkbox default off, scope disabled', await pg.evaluate("!document.querySelector('#exCallout').checked && document.querySelector('#exCalloutScope').disabled"))
        await pg.click('#exCallout')
        check('5b ticking enables scope & persists', await pg.evaluate("!document.querySelector('#exCalloutScope').disabled && localStorage.getItem('fp_callout')")=='1')
        await pg.select_option('#exCalloutScope','ext')
        check('5c scope persists', await pg.evaluate("localStorage.getItem('fp_calloutscope')")=='ext')
        async with pg.expect_download() as dl: await pg.click('button:has-text("PNG แปลน")')
        d = await dl.value; await d.save_as('/tmp/export_callout.png')
        co3 = await pg.evaluate("window.__co")
        check('5d PNG export used callouts (ext scope)', co3 and len(co3['groups'])==len(gs)-1, str(co3 and len(co3['groups'])))
        check('6 no page errors', not errs, str(errs))
        await b.close()
    print(f'PASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
