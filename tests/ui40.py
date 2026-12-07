import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
LOADING = """(()=>{const vw=innerWidth,vh=innerHeight;const R=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {l:Math.round(r.left),r:Math.round(r.right),t:Math.round(r.top),b:Math.round(r.bottom),w:Math.round(r.width),disp:getComputedStyle(e).display}};
 const tb=document.querySelector('#topbar');const kids=[...tb.children].filter(c=>getComputedStyle(c).display!=='none'&&c.getBoundingClientRect().width>0).map(c=>c.id||c.className);
 const ft=document.querySelector('#appFooter');
 return {vw,vh,pre:document.documentElement.classList.contains('pre-phone'),phone:document.body.classList.contains('phone'),loadingShown:!document.querySelector('#loading').hidden,
  app:R('#app'),tb:R('#topbar'),tbOver:tb.scrollWidth>tb.clientWidth,kids,left:R('#btnLeft'),sel:R('#floorSelect'),ft:R('#appFooter'),ftTxt:ft.textContent,ftClip:ft.scrollWidth>ft.clientWidth,
  docOver:document.documentElement.scrollWidth>vw,loading:R('#loading'),ls:R('#left'),rs:R('#right')}})()"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        ctx = await b.new_context(viewport={'width':390,'height':780}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_timeout(800)
        # reload with a slow bootstrap so the loading screen stays visible
        async def slow(route):
            if 'api_bootstrap' in (route.request.post_data or ''): await asyncio.sleep(4)
            await route.continue_()
        await pg.route('**/rpc/api_call', slow)
        await pg.reload(); await pg.wait_for_selector('#topbar', state='attached'); await pg.wait_for_timeout(1200)
        r = await pg.evaluate(LOADING); print(r)
        check('1 loading: pre-phone class set, still loading', r['pre'] and r['loadingShown'] and not r['phone'], str(r))
        check('2 loading: nothing overflows horizontally', not r['docOver'] and r['app']['w']<=r['vw'] and r['app']['r']<=r['vw'], str(r['app']))
        check('3 loading: top bar is phone-style (logo + floor group only, no hamburger)', r['left'] and r['left']['disp']=='none' and set(r['kids'])<= {'','brand','tb-group grp-floor'} and len(r['kids'])==2, str(r['kids']))
        check('4 loading: top bar fits the screen and floor selector has real width', r['tb']['r']<=r['vw'] and not r['tbOver'] and r['sel']['w']>=100, str(r['tb'])+str(r['sel']))
        check('5 loading: footer fully visible inside the screen, text not clipped', r['ft']['disp']!='none' and r['ft']['l']>=0 and r['ft']['r']<=r['vw'] and r['ft']['b']<=r['vh'] and not r['ftClip'], str(r['ft']))
        check('6 loading: side panels not taking space', r['ls']['disp']=='none' and r['rs']['disp']=='none', str(r['ls']))
        check('7 loading overlay covers the whole stage width', r['loading']['w']>=r['vw']-1, str(r['loading']))
        await pg.screenshot(path='shot40_loading.png')
        await pg.wait_for_function("document.body.classList.contains('phone') && FP.S.img", timeout=20000); await pg.wait_for_timeout(800)
        a = await pg.evaluate(LOADING); print(a)
        check('8 after load: normal phone mode, footer hidden, loading gone', a['phone'] and a['ft']['disp']=='none' and not a['loadingShown'], str(a['ft']))
        more = await pg.evaluate("!!document.querySelector('#btnMoreTop')")
        check('9 after load: ⋯ button present and top bar fits', more and not a['tbOver'], str(a['tb']))
        await pg.screenshot(path='shot40_loaded.png')
        check('10 no page errors', not errs, str(errs))
        # no forced upper-case on any footer line
        tt = await pg.evaluate("[getComputedStyle(document.querySelector('#appFooter')).textTransform, getComputedStyle(document.createElement('div')).textTransform]")
        check('12a footer text-transform is none', tt[0]=='none', str(tt))
        # custom footer text (from settings) must show during loading, long text must wrap fully, empty must hide
        CFG = "FP.api('api_saveConfig', {footerText: %s}).then(()=>1)"
        for label, txt in (('HYI text', 'Health, Safety & Environmental HYI'), ('80-char text', 'Health, Safety & Environmental Department - Central Festival Hat Yai Building A'), ('empty', '')):
            await pg.evaluate(CFG % ("'"+txt+"'")); await pg.wait_for_timeout(300)
            await pg.reload(); await pg.wait_for_selector('#appFooter', state='attached'); await pg.wait_for_timeout(1200)
            f = await pg.evaluate("(()=>{const f=document.querySelector('#appFooter');const r=f.getBoundingClientRect();const lo=document.querySelector('#loading');return {txt:f.textContent,shown:f.innerText,disp:getComputedStyle(f).display,l:Math.round(r.left),r:Math.round(r.right),b:Math.round(r.bottom),h:Math.round(r.height),vh:innerHeight,vw:innerWidth,clip:f.scrollWidth>f.clientWidth||f.scrollHeight>f.clientHeight+1,loading:!lo.hidden,stageB:Math.round(document.querySelector('#stage').getBoundingClientRect().bottom)}})()")
            print(label, f)
            if txt:
                check('12b footer ('+label+') is shown exactly as typed (no forced upper-case)', f['shown']==txt, str(f['shown']))
                check('12 loading footer ('+label+') shows the configured text completely', f['loading'] and f['txt']==txt and f['disp']!='none' and f['l']>=0 and f['r']<=f['vw'] and f['b']<=f['vh'] and not f['clip'], str(f))
            else:
                check('12 loading footer (empty) is hidden and stage fills down', f['loading'] and f['disp']=='none' and f['stageB']>=f['vh']-1, str(f))
            await pg.wait_for_function("document.body.classList.contains('phone') && FP.S.img", timeout=20000)
        await pg.evaluate("FP.api('api_saveConfig', {footerText: 'Health, Safety & Environmental HYI'}).then(c=>{FP.S.cfg=c;FP.applyFooter()})"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#btnMoreTop').click()"); await pg.wait_for_timeout(700)
        m = await pg.evaluate("(()=>{const e=document.querySelector('#moreSheet .hse-line');return e?{tt:getComputedStyle(e).textTransform,shown:e.innerText}:null})()")
        check('12c More-sheet footer line shown as typed', m and m['tt']=='none' and m['shown']=='Health, Safety & Environmental HYI', str(m))
        await pg.evaluate("document.querySelector('.sheet-back').click()")
        # login page footer (fresh context = not signed in)
        ctxL = await b.new_context(viewport={'width':390,'height':780}, is_mobile=True, has_touch=True); pl = await ctxL.new_page()
        await pl.goto('http://localhost:8765/'); await pl.wait_for_selector('.auth-card .foot.hse', timeout=15000)
        lg = await pl.evaluate("(()=>{const e=document.querySelector('.auth-card .foot.hse');return {tt:getComputedStyle(e).textTransform,shown:e.innerText}})()")
        check('12d login-page footer shown as typed', lg['tt']=='none' and lg['shown']=='Health, Safety & Environmental HYI', str(lg))
        await ctxL.close()
        await pg.evaluate(CFG % "'Health, Safety & Environmental'")
        await b.close()
        # desktop must be untouched
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1400,'height':900}); pg = await ctx.new_page()
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_timeout(800)
        await pg.route('**/rpc/api_call', slow); await pg.reload(); await pg.wait_for_selector('#topbar', state='attached'); await pg.wait_for_timeout(1000)
        d = await pg.evaluate(LOADING); print(d)
        check('11 desktop: no pre-phone, normal 3-column layout & footer', (not d['pre']) and d['ls']['disp']!='none' and d['ft']['disp']!='none' and d['ft']['w']>1000, str(d['ft']))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
