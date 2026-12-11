# Supabase

สำหรับการวาง SQL ผ่าน Dashboard ตามที่เลือก:

1. ใช้โปรเจกต์ใหม่/ทดสอบ และรัน `setup.sql` ทั้งไฟล์ใน SQL Editor ด้วย role `postgres`
2. รัน `diagnostics/rooms_security.sql` ทั้งไฟล์เพื่อตรวจสิทธิ์ใน SQL Editor และแสดงข้อที่ล้มชัดเจน (ข้อมูลทดสอบ rollback)
3. เปิด Anonymous Sign-Ins และปิด public Realtime channels ตาม `../docs/step-03.md`

Step 3 เสร็จแล้ว: ผู้ใช้ยืนยันว่า SQL/ชุดทดสอบผ่านและตั้งค่า Auth/Realtime ครบ มี types จาก hosted ที่ตรวจแล้ว ห้ามรัน setup ซ้ำ ขั้นตอนเชื่อม UI กับ backend ยังเป็น Step 4–5

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.
