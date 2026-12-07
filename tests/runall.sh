#!/bin/bash
cd "$(dirname "$0")"
node fixtures.js >/dev/null
node server_test.js 2>&1 | tail -1
node server_test2.js 2>&1 | tail -1
for t in ui2 ui6 ui12 ui13 ui15 ui17 ui19 ui20 ui21 ui22 ui23 ui24 ui25 ui26 ui27 ui28 ui29 ui30 ui31 ui32 ui33 ui34 ui35 ui36 ui37 ui38 ui39 ui40 ui41 ui42 ui43; do
  pkill -f devserver.js; sleep 1; (setsid node devserver.js > dev.log 2>&1 &); sleep 3
  echo "== $t"; timeout 200 python3 $t.py 2>&1 | grep -E "✗|PASS|FAIL|Error|Traceback" | head -8
done
pkill -f devserver.js; sleep 1; (setsid node devserver.js > dev.log 2>&1 &); sleep 3
echo "== wrap"; timeout 100 python3 wrap.py 2>&1 | grep -E "✗|PASS|FAIL|Error" | head
echo DONE
