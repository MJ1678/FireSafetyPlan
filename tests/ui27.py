import asyncio, urllib.request
from playwright.async_api import async_playwright
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
URL='http://localhost:8765/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        tok = urllib.request.urlopen(URL+'debug/token').read().decode()
        pg = await (await b.new_context(viewport={'width':1500,'height':900})).new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL+'?s='+tok); await pg.wait_for_function("window.FP && FP.S.img && FP.S.cur", timeout=25000); await pg.wait_for_timeout(900)
        info = await pg.evaluate("""(()=>{const F=FP.curFloor(),all=FP.markersOf(F.id);
          const inner={};all.forEach(m=>FP.innerItems(m).forEach(c=>{inner[c.typeId]=(inner[c.typeId]||0)+c.qty}));
          const X=Object.keys(inner)[0];
          const cabs=all.filter(m=>m.typeId!==X&&FP.innerItems(m).some(c=>c.typeId===X));
          const Y=cabs[0].typeId;
          const other=[...new Set(all.map(m=>m.typeId))].find(t=>t!==X&&t!==Y&&!all.some(m=>m.typeId!==t&&FP.innerItems(m).some(c=>c.typeId===t)));
          return {X,Y,Z:other||'',total:all.length,
            directX:all.filter(m=>m.typeId===X).length,
            cabsY:all.filter(m=>m.typeId===Y).length,
            cabsYwithX:all.filter(m=>m.typeId===Y&&FP.innerItems(m).some(c=>c.typeId===X)).length,
            cabsOtherWithX:all.filter(m=>m.typeId!==Y&&m.typeId!==X&&FP.innerItems(m).some(c=>c.typeId===X)).length,
            directZ: other?all.filter(m=>m.typeId===other).length:0, nameX:FP.typeById(X).name, nameY:FP.typeById(Y).name}})()""")
        print(info)
        X,Y,Z = info['X'],info['Y'],info['Z']
        check('0 scenario: cabinet type Y contains X', info['cabsYwithX']>=1, str(info))
        S = lambda e: pg.evaluate(e)
        dm = "(()=>{const l=FP.displayMarkers(FP.curFloor().id);return {n:l.length,types:[...new Set(l.map(m=>m.typeId))].sort(),virt:l.filter(m=>m._virt).length,virtFromY:l.filter(m=>m._virt&&m._from===%r).length,yReal:l.filter(m=>!m._virt&&m.typeId===%r).length}})()" % (Y,Y)
        # tap X tile then Y tile
        await pg.locator('#paneTools .tile[data-type="%s"]'%X).scroll_into_view_if_needed()
        await pg.locator('#paneTools .tile[data-type="%s"]'%X).click()
        check('1a tap X -> focus X', await S("FP.S.focusType")==X)
        d = await S(dm)
        check('1b X only: Y-cabinets shown as X (virtual)', d['types']==[X] and d['virtFromY']==info['cabsYwithX'], str(d))
        await pg.locator('#paneTools .tile[data-type="%s"]'%Y).scroll_into_view_if_needed()
        await pg.locator('#paneTools .tile[data-type="%s"]'%Y).click()
        ft = await S("FP.S.focusType")
        check('2a tap Y adds to filter (two types)', sorted(ft.split(','))==sorted([X,Y]), ft)
        d = await S(dm)
        check('2b X+Y: types shown are exactly X and Y', d['types']==sorted([X,Y]), str(d))
        check('2c cabinet Y shown as cabinet only (no virtual X from Y cabinets)', d['virtFromY']==0 and d['yReal']==info['cabsY'], str(d))
        check('2d count = direct X + all Y + other cabinets containing X', d['n']==info['directX']+info['cabsY']+info['cabsOtherWithX'], str(d)+str(info))
        on = await S("[...document.querySelectorAll('#paneTools .tile.on')].map(t=>t.dataset.type).sort()")
        check('2e both tiles highlighted', on==sorted([X,Y]), str(on))
        await pg.wait_for_timeout(400); hud = await pg.locator('#hud').inner_text()
        check('2f HUD chip lists both names', info['nameX'] in hud and info['nameY'] in hud, hud)
        # third type
        if Z:
            await pg.locator('#paneTools .tile[data-type="%s"]'%Z).scroll_into_view_if_needed()
            await pg.locator('#paneTools .tile[data-type="%s"]'%Z).click()
            d = await S(dm)
            check('3 three types: Z shown too', Z in d['types'] and len(d['types'])==3, str(d))
            await pg.locator('#paneTools .tile[data-type="%s"]'%Z).click()
        # untap X -> only Y
        await pg.locator('#paneTools .tile[data-type="%s"]'%X).scroll_into_view_if_needed()
        await pg.locator('#paneTools .tile[data-type="%s"]'%X).click()
        d = await S(dm)
        check('4 tap X again removes it: only Y (cabinets as cabinets)', await S("FP.S.focusType")==Y and d['types']==[Y] and d['n']==info['cabsY'], str(d))
        # Clear
        await pg.evaluate("FP.clearFocus()")
        check('5 clear shows everything', await S("FP.displayMarkers(FP.curFloor().id).length")==info['total'])
        # slots: unselected cabinet containing two selected inner types -> two virtuals side by side
        r = await pg.evaluate("""(()=>{const F=FP.curFloor();const A='__ta',B='__tb',C='__tc';
          FP.S.types.push({id:A,name:'ชนิด A',category:FP.S.cats[0].id,active:true,size:30,iconId:FP.S.types[0].iconId,contents:[]},{id:B,name:'ชนิด B',category:FP.S.cats[0].id,active:true,size:30,iconId:FP.S.types[0].iconId,contents:[]},
            {id:C,name:'ตู้ C',category:FP.S.cats[0].id,active:true,size:40,iconId:FP.S.types[0].iconId,contents:[{typeId:A,qty:2},{typeId:B,qty:1}]});
          const m=Object.assign({},FP.markersOf(F.id)[0],{id:'__mc',typeId:C,x:.5,y:.5,contents:null});FP.S.markers.push(m);FP.S.byId.set(m.id,m);
          FP.setFocus([A,B].join(','));
          const l=FP.displayMarkers(F.id).filter(v=>v.id==='__mc');const g=FP.getG();
          const xs=l.map(v=>FP.markerBox(v,g,FP.S.view,F).cx);
          return {n:l.length,types:l.map(v=>v.typeId),qty:l.map(v=>v._qty),slots:l.map(v=>v._slot),xs:xs,sameY:new Set(l.map(v=>FP.markerBox(v,g,FP.S.view,F).cy)).size}})()""")
        check('6a two selected inner types in one cabinet -> two virtuals', r['n']==2 and r['types']==['__ta','__tb'] and r['qty']==[2,1], str(r))
        check('6b icons placed side by side (different x, same y)', r['n']==2 and abs(r['xs'][0]-r['xs'][1])>5 and r['sameY']==1, str(r))
        # export with multi focus
        out = await pg.evaluate("""(args)=>{const F=FP.curFloor();const tx=[];const P=CanvasRenderingContext2D.prototype,ft=P.fillText;P.fillText=function(t,...a){tx.push(String(t));return ft.call(this,t,...a)};
          const c=FP.renderLegendCanvas(F,{longSide:1800,focusType:args.X+','+args.Y});const t=tx.slice();P.fillText=ft;
          const c2=FP.renderFloorCanvas(F,FP.S.img,{longSide:1800,logo:false,title:true,legend:true,focusType:args.X+','+args.Y});
          return {ok:!!c&&!!c2,t:t.join('|')}}""", {'X':X,'Y':Y})
        check('7a export (legend + plan) with two types runs', out['ok'])
        check('7b legend lists both focused types', info['nameX'] in out['t'] and info['nameY'] in out['t'], out['t'][:300])
        check('8 no page errors', not errs, str(errs))
        await b.close()
    print(f'PASS {len(OK)} FAIL {len(BAD)}')
asyncio.run(main())
