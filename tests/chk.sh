#!/bin/bash
curl -s localhost:8765/ > /tmp/page.html
python3 - <<'PY'
import re,subprocess
h=open('/tmp/page.html',encoding='utf8').read()
bad=0
for i,m in enumerate(re.finditer(r'<script(?:[^>]*)>(.*?)</script>',h,re.S)):
    code=m.group(1)
    if not code.strip(): continue
    open(f'/tmp/s{i}.js','w',encoding='utf8').write(code)
    r=subprocess.run(['node','--check',f'/tmp/s{i}.js'],capture_output=True,text=True)
    if r.returncode: bad+=1; print(i,r.stderr[:600])
print('syntax ok' if not bad else 'SYNTAX ERRORS')
PY
