/**
 * ทดสอบ API ของฉบับ Node.js ผ่าน HTTP จริง
 *
 * วิธีใช้
 *   1) ตั้งค่าฐานข้อมูลใหม่  ADMIN_USERNAME=admin ADMIN_PASSWORD=Admin1234 \
 *        ADMIN_EMAIL=admin@example.com node scripts/setup.js
 *   2) สร้างข้อมูลตัวอย่าง   node scripts/seed-demo.js
 *   3) เริ่มเซิร์ฟเวอร์       PORT=3111 node server.js
 *   4) รันชุดทดสอบ          node test/api-test.mjs
 */
const BASE = process.env.BASE || 'http://127.0.0.1:3111';
let cookie = '';
let csrf = '';
let pass = 0;
let fail = 0;

function ok(label, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} ${extra}`); }
}

async function req(method, path, body) {
  const headers = { Origin: BASE };
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers['x-csrf-token'] = csrf;
  let payload;
  if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const c of sc) if (c.startsWith('cwk.sid=')) cookie = c.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
}

console.log('\n=== 1. เข้าสู่ระบบผู้ดูแล ===');
let r = await req('POST', '/api/admin/login', { username: 'admin', password: 'wrong' });
ok('รหัสผ่านผิดถูกปฏิเสธ', r.status === 401);
r = await req('POST', '/api/admin/login', { username: 'admin', password: 'Admin1234' });
ok('เข้าสู่ระบบสำเร็จ', r.status === 200, JSON.stringify(r.data).slice(0, 120));
csrf = r.data.csrfToken || '';

console.log('\n=== 2. ช่องตำแหน่งและประเภทของสมาชิก ===');
// ลบข้อมูลทดสอบที่อาจค้างจากรอบก่อน เพื่อให้รันซ้ำได้เสมอ
r = await req('GET', '/api/admin/members?q=T9001');
for (const old of (r.data.members || [])) await req('DELETE', `/api/admin/members/${old.id}`);

r = await req('GET', '/api/admin/groups');
const gid = r.data.groups[0].id;
r = await req('POST', '/api/admin/members', {
  member_code: 'T9001', prefix: 'นาย', first_name: 'ทดสอบ', last_name: 'ตำแหน่ง',
  group_id: gid, position: 'ข้าราชการครู', member_type: 'ครู',
});
ok('เพิ่มสมาชิกพร้อมตำแหน่งและประเภทได้', r.status === 201, JSON.stringify(r.data).slice(0, 140));
const mid = r.data.id || null;

r = await req('GET', '/api/admin/members?q=T9001');
const m = (r.data.members || [])[0];
ok('บันทึกตำแหน่งถูกต้อง', m && m.position === 'ข้าราชการครู', m && m.position);
ok('บันทึกประเภทถูกต้อง', m && m.member_type === 'ครู', m && m.member_type);
ok('ส่งค่าที่เคยใช้มาช่วยเติมในฟอร์ม',
  r.data.hints && r.data.hints.positions.includes('ข้าราชการครู'), JSON.stringify(r.data.hints));

r = await req('PUT', `/api/admin/members/${mid}`, { position: 'ครูอัตราจ้าง', member_type: 'บุคลากร' });
ok('แก้ไขตำแหน่งและประเภทได้', r.status === 200, JSON.stringify(r.data).slice(0, 120));
r = await req('GET', '/api/admin/members?q=T9001');
const m2 = (r.data.members || [])[0];
ok('ค่าที่แก้ถูกบันทึกจริง',
  !!m2 && m2.position === 'ครูอัตราจ้าง' && m2.member_type === 'บุคลากร',
  JSON.stringify(m2 && { p: m2.position, t: m2.member_type }));

console.log('\n=== 3. เอกสารตรวจสอบ A4 ===');
r = await req('GET', '/api/admin/documents/options');
ok('โหลดตัวเลือกเอกสารได้', r.status === 200);
ok('มีรูปแบบเอกสาร 4 แบบ', (r.data.modes || []).length === 4);
ok('มีการเรียงลำดับ 7 แบบ', (r.data.sorts || []).length === 7);
ok('รวบรวมประเภทที่มีอยู่จริง', (r.data.member_types || []).includes('บุคลากร'), JSON.stringify(r.data.member_types));
const cid = r.data.collections[0].id;

for (const mode of ['all', 'paid', 'unpaid', 'split']) {
  const d = await req('GET', `/api/admin/documents/data?collection=${cid}&mode=${mode}&sort=code&show_channels=1`);
  const want = mode === 'split' ? 2 : 1;
  ok(`เอกสารโหมด ${mode} มี ${want} ส่วน`, d.status === 200 && d.data.sections.length === want,
    JSON.stringify(d.data).slice(0, 100));
}

const split = await req('GET', `/api/admin/documents/data?collection=${cid}&mode=split`);
const paidSec = split.data.sections.find((s) => s.key === 'paid');
const owedSec = split.data.sections.find((s) => s.key === 'unpaid');
ok('ส่วนชำระแล้วมีแต่ผู้ชำระครบ',
  paidSec.rows.every((x) => x.status === 'paid' || x.status === 'waived'));
ok('ส่วนค้างชำระไม่มีผู้ชำระครบ',
  owedSec.rows.every((x) => x.status !== 'paid' && x.status !== 'waived'));
ok('สองส่วนรวมกันเท่ายอดรวมทั้งเอกสาร',
  paidSec.rows.length + owedSec.rows.length === split.data.grand_totals.count);

const ch = await req('GET', `/api/admin/documents/data?collection=${cid}&mode=all&show_channels=1`);
ok('แสดงช่องทางการชำระเงินได้', (ch.data.channels || []).length > 0);
const noCh = await req('GET', `/api/admin/documents/data?collection=${cid}&mode=all`);
ok('ปิดช่องทางการชำระเงินได้', (noCh.data.channels || []).length === 0);

console.log('\n=== 4. การเรียงลำดับ ===');
for (const key of ['code', 'name', 'position', 'type', 'status', 'amount']) {
  const d = await req('GET', `/api/admin/documents/data?collection=${cid}&mode=all&sort=${key}`);
  ok(`เรียงตาม ${key} ได้`, d.status === 200 && d.data.scope.sort === key);
}
const byCode = await req('GET', `/api/admin/documents/data?collection=${cid}&mode=all&sort=code`);
const codes = byCode.data.sections[0].rows.map((x) => x.member_code);
ok('ลำดับตามรหัสถูกต้องจริง', codes.every((v, i) => i === 0 || codes[i - 1] <= v), codes.slice(0, 4).join(' '));

const byAmt = await req('GET', `/api/admin/documents/data?collection=${cid}&mode=all&sort=amount`);
const amts = byAmt.data.sections[0].rows.map((x) => x.outstanding);
ok('ลำดับตามยอดค้างจากมากไปน้อย', amts.every((v, i) => i === 0 || amts[i - 1] >= v), amts.slice(0, 4).join(' '));

console.log('\n=== 5. หน้าสาธารณะ ===');
const savedCookie = cookie; const savedCsrf = csrf;
cookie = ''; csrf = '';
const pub = await req('GET', `/api/public/collections/${cid}?sort=code`);
ok('หน้าสาธารณะรับค่าการเรียงลำดับ', pub.status === 200 && pub.data.sort === 'code');
ok('ส่งตัวเลือกการเรียงลำดับไปด้วย', (pub.data.sort_options || []).length === 7);
ok('ไม่เปิดเผยรหัส PIN', !JSON.stringify(pub.data).includes('pin_hash') && !JSON.stringify(pub.data).includes('pin_plain'));
const pubCodes = (pub.data.members || []).map((x) => x.member_code);
ok('รายชื่อเรียงตามรหัสจริง', pubCodes.every((v, i) => i === 0 || pubCodes[i - 1] <= v), pubCodes.slice(0, 4).join(' '));
cookie = savedCookie; csrf = savedCsrf;

console.log('\n=== 6. สิทธิ์การเข้าถึง ===');
cookie = ''; csrf = '';
r = await req('GET', '/api/admin/documents/options');
ok('ไม่เข้าสู่ระบบ เรียกเอกสารไม่ได้', r.status === 401);
r = await req('GET', `/api/admin/documents/data?collection=${cid}`);
ok('ไม่เข้าสู่ระบบ ดึงข้อมูลเอกสารไม่ได้', r.status === 401);
cookie = savedCookie; csrf = savedCsrf;

console.log('\n=== 7. ไฟล์ของแอป (PWA) ===');
for (const [path, type] of [['/manifest.webmanifest', 'manifest'], ['/sw.js', 'javascript'],
                            ['/icons/icon-192.png', 'image/png'], ['/offline.html', 'text/html']]) {
  const res = await fetch(BASE + path);
  ok(`เสิร์ฟ ${path} ได้ถูกชนิด`, res.ok && (res.headers.get('content-type') || '').includes(type),
    `${res.status} ${res.headers.get('content-type')}`);
}

// เก็บกวาดข้อมูลทดสอบ
if (mid) await req('DELETE', `/api/admin/members/${mid}`);

console.log('\n══════════════════════════════════════════');
console.log(`  ผ่าน ${pass} รายการ / ไม่ผ่าน ${fail} รายการ`);
console.log('══════════════════════════════════════════\n');
process.exit(fail ? 1 : 0);
