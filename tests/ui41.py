import asyncio, json
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]; calls=[]
        ctx = await b.new_context(viewport={'width':1400,'height':800})
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        async def spy(route):
            try: calls.append(json.loads(route.request.post_data)[1] if route.request.post_data else '')
            except Exception: calls.append('?')
            await route.continue_()
        await pg.route('**/rpc/api_call', spy)
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_timeout(800)
        vp = await pg.evaluate("document.querySelector('meta[name=viewport]').content")
        import os
        src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','Code.gs'),encoding='utf8').read()
        check('1b Code.gs doGet viewport (the one the live page really uses) has no maximum-scale', "addMetaTag('viewport'" in src and 'maximum-scale' not in src)
        check('1 viewport allows pinch zoom (no maximum-scale / user-scalable=no)', 'maximum-scale' not in vp and 'user-scalable' not in vp, vp)
        # --- poll uses the cheap version check
        await pg.evaluate("FP.pollOnce(true)"); calls.clear()
        r = await pg.evaluate("FP.api('api_pollMarkers', FP.S.mver)")
        check('2 mver set by bootstrap and a poll with it returns same', bool(await pg.evaluate("FP.S.mver")) and r.get('same') is True, str(r)[:100])
        calls.clear(); await pg.evaluate("FP.pollOnce(true)")
        check('3 forced poll uses api_pollMarkers (not the full api_getMarkers)', 'api_pollMarkers' in calls and 'api_getMarkers' not in calls, str(calls))
        # --- create a marker, then conflict
        fid = await pg.evaluate("FP.S.cur"); tid = await pg.evaluate("FP.S.types[0].id")
        mk = "{id:'cf1',floorId:'%s',typeId:'%s',x:.2,y:.2,size:0,angle:0,code:'CF-1',label:'',status:'installed',serial:'',expire:'',note:'',baseAt:''}" % (fid, tid)
        r = await pg.evaluate("FP.api('api_saveMarkers','%s',[%s],[])" % (fid, mk))
        check('4 save returns a stamp for the new marker', bool(r['stamps'].get('cf1')) and not r['conflicts'], str(r))
        await pg.evaluate("FP.pollOnce(true)"); await pg.wait_for_timeout(300)
        have = await pg.evaluate("!!FP.S.byId.get('cf1') && !!FP.S.byId.get('cf1').updatedAt")
        check('5 client has the marker with its updatedAt', have)
        # another editor changes it first
        other = await pg.evaluate("(async()=>{const m=FP.S.byId.get('cf1');const r=await FP.api('api_saveMarkers',FP.S.cur,[{id:'cf1',floorId:FP.S.cur,typeId:m.typeId,x:.7,y:.7,size:0,angle:0,code:'CF-1',label:'',status:'installed',serial:'',expire:'',note:'คนอื่น',baseAt:m.updatedAt}],[]);return r})()")
        check('6 other editor saved ok', other['changed']==1 and not other['conflicts'], str(other))
        # local stale edit -> conflict -> toast + refreshed to server value
        await pg.evaluate("(()=>{const m=FP.S.byId.get('cf1');m.x=.3;m.note='ของฉัน';FP.markDirty ? FP.markDirty('cf1') : null;})()")
        has_md = await pg.evaluate("typeof FP.markDirty==='function'")
        if not has_md:
            await pg.evaluate("FP.S.dirty.ups.add('cf1')")
        await pg.evaluate("FP.flush()"); await pg.wait_for_timeout(2500)
        txt = await pg.evaluate("document.body.innerText")
        check('7 conflict toast shown', 'มีผู้อื่นแก้' in txt, txt[-300:])
        st = await pg.evaluate("(()=>{const m=FP.S.byId.get('cf1');return m&&{x:m.x,note:m.note}})()")
        check('8 after conflict the client shows the other editor value', st and abs(st['x']-.7)<1e-6 and st['note']=='คนอื่น', str(st))
        check('9 nothing left pending', not await pg.evaluate("FP.hasPending()"))
        # a second edit now works (stamp refreshed) and does not conflict with its own previous save
        await pg.evaluate("(()=>{const m=FP.S.byId.get('cf1');m.x=.4;FP.S.dirty.ups.add('cf1');})()")
        await pg.evaluate("FP.flush()"); await pg.wait_for_timeout(1500)
        await pg.evaluate("(()=>{const m=FP.S.byId.get('cf1');m.x=.45;FP.S.dirty.ups.add('cf1');})()")
        await pg.evaluate("FP.flush()"); await pg.wait_for_timeout(1500)
        sv = await pg.evaluate("FP.api('api_getMarkers').then(l=>l.find(m=>m.id==='cf1').x)")
        check('10 two consecutive own saves both land (stamps chain)', abs(sv-.45)<1e-6, str(sv))
        # delete by someone else -> our edit does not resurrect it
        await pg.evaluate("FP.api('api_saveMarkers',FP.S.cur,[],['cf1'])")
        await pg.evaluate("(()=>{const m=FP.S.byId.get('cf1');m.x=.5;FP.S.dirty.ups.add('cf1');})()")
        await pg.evaluate("FP.flush()"); await pg.wait_for_timeout(2500)
        gone = await pg.evaluate("FP.api('api_getMarkers').then(l=>!l.some(m=>m.id==='cf1'))")
        check('11 marker deleted elsewhere is not resurrected', gone and not await pg.evaluate("FP.S.byId.has('cf1')"))
        # undo of own delete re-creates (empty baseAt)
        await pg.evaluate("FP.api('api_saveMarkers','%s',[%s],[])" % (fid, mk.replace("cf1","cf2")))
        await pg.evaluate("FP.pollOnce(true)"); await pg.wait_for_timeout(300)
        await pg.evaluate("(()=>{FP.S.sel.clear();FP.S.sel.add('cf2');})()")
        await pg.keyboard.press('Delete'); await pg.wait_for_timeout(1500)
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(2500)
        back = await pg.evaluate("FP.api('api_getMarkers').then(l=>l.some(m=>m.id==='cf2'))")
        check('12 undo of a delete saves the marker again (no false conflict)', back)
        # share dialog: no floors chosen -> confirm
        await pg.evaluate("FP.openSettings()"); await pg.wait_for_timeout(600)
        check('13 no page errors', not errs, str(errs))
        await pg.evaluate("FP.api('api_saveMarkers',FP.S.cur,[],['cf2'])")
        await b.close()
    print('PASS', len(OK), 'FAIL', len(BAD))
asyncio.run(main())
