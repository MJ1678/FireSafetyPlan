import asyncio
from playwright.async_api import async_playwright
from lg import _login
OK=[];BAD=[]
def check(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('  ✓ ' if cond else '  ✗ ')+name, '' if cond else extra)
PROBE = """(()=>{const wrap=document.querySelector('table.sumtbl').parentElement;
  wrap.style.maxHeight='150px';
  // many rows so the body really scrolls
  const t=document.querySelector('table.sumtbl');const last=t.querySelector('tr.tot');
  for(let i=0;i<40;i++){const tr=document.createElement('tr');tr.innerHTML='<td>x'+i+'</td><td>y</td>'+'<td class="n">1</td>'.repeat(t.querySelector('tr.tot').children.length-2);t.insertBefore(tr,last)}
  wrap.scrollTop=400;
  const w=wrap.getBoundingClientRect();
  const r1=[...t.rows[0].children].filter(c=>c.hasAttribute('colspan')).map(c=>c.getBoundingClientRect());
  const r2=[...t.rows[1].children].map(c=>c.getBoundingClientRect());
  const f=r=>({t:Math.round(r.top-w.top),b:Math.round(r.bottom-w.top)});
  return {st:wrap.scrollTop,ov:wrap.scrollHeight>wrap.clientHeight,r1:r1.map(f),r2:r2.map(f),catText:[...t.rows[0].children].filter(c=>c.hasAttribute('colspan')).map(c=>c.textContent)}})()"""
async def run(pg, label):
    await pg.evaluate("FP.openSummaryModal()"); await pg.wait_for_selector('table.sumtbl', timeout=5000); await pg.wait_for_timeout(500)
    r = await pg.evaluate(PROBE); print(label, r)
    check(label+': body actually scrolled', r['ov'] and r['st']>100, str(r))
    check(label+': category header row stays visible (top row)', len(r['r1'])>0 and all(0<=c['t']<=2 for c in r['r1']), str(r['r1']))
    check(label+': sticky header not taller than 150px', r['r2'][0]['b']<=150, str(r['r2'][0]))
    check(label+': icon header row sits below, not overlapping', all(c['t']>=r['r1'][0]['b']-2 for c in r['r2']) and all(c['t']<60 for c in r['r2']), str(r))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        ctx = await b.new_context(viewport={'width':1400,'height':900}); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(1000)
        await run(pg,'desktop')
        await b.close()
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':780}, is_mobile=True, has_touch=True); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/'); await _login(pg); await pg.wait_for_function("FP.S.img", timeout=20000); await pg.wait_for_timeout(900)
        check('phone mode', await pg.evaluate("document.body.classList.contains('phone')"))
        await run(pg,'phone')
        check('no page errors', not errs, str(errs))
        await b.close()
    print('PASS',len(OK),'FAIL',len(BAD))
asyncio.run(main())
