async def _login(pg, user='admin', pw='Adm1nPass9'):
    try: await pg.wait_for_selector('#lgUser', timeout=8000)
    except Exception: return
    await pg.fill('#lgUser', user); await pg.fill('#lgPass', pw)
    await pg.click('.lgform button[type=submit]')
    await pg.wait_for_function("window.FP && FP.S.img", timeout=25000)
