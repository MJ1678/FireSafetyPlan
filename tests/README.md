# ชุดทดสอบ

| ไฟล์ | ทดสอบอะไร |
|---|---|
| `gasmock.js` | จำลอง Apps Script (SpreadsheetApp / DriveApp / PropertiesService / LockService …) เพื่อรัน `Code.gs` `Auth.gs` `Setup.gs` ใน Node |
| `server_test.js` | ฝั่งเซิร์ฟเวอร์: ข้อมูล, สิทธิ์, ลิงก์ผู้ชม, ล็อกอิน (รันทั้งแบบ bound และ standalone) |
| `server_test2.js` | ฝั่งเซิร์ฟเวอร์ v50: ตรวจชนกัน/ข้ามจุดเสีย/เลขเวอร์ชัน/ขอบเขตลิงก์/จำกัดรหัสผ่าน/ตรวจไฟล์อัปโหลด/ตัดแผ่น Log |
| `devserver.js` | เซิร์ฟเวอร์จำลองที่พอร์ต 8765 ให้ UI test (ข้อมูลเริ่มต้นสร้างจากแปลนจำลองใน `fixtures.js`) |
| `ui*.py`, `wrap.py` | ทดสอบหน้าเว็บด้วย Playwright + Chrome (`wrap.py` ทดสอบหน้าห่อ `docs/index.html`) |
| `chk.sh` | ตรวจ syntax ของสคริปต์ทุกก้อนในหน้า (ต้องเปิด devserver ก่อน) |

รัน: `./tests/runall.sh` (ใช้เวลาราว 9 นาที) · เฉพาะเซิร์ฟเวอร์: `node tests/server_test.js && node tests/server_test2.js`

หมายเหตุ: ชุดนี้ไม่ได้รวมการทดสอบนำเข้า PDF (ต้องใช้ไฟล์ PDF จริงและสำเนา pdf.js) · ไม่มีภาพแปลนจริงในที่เก็บ
