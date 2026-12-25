'use strict';
/**
 * เอกสารสำหรับตรวจสอบ (A4)
 *
 * ให้ข้อมูลสำหรับพิมพ์เอกสารตรวจสอบการชำระเงินขนาด A4
 * ผู้ดูแลเลือกได้ว่าจะออกเอกสารแบบใด
 *   - เลือกรายการจัดเก็บ (ประเภทการชำระ)
 *   - แสดงทั้งหมด / เฉพาะชำระแล้ว / เฉพาะค้างชำระ / แยกเป็นสองส่วน
 *   - แสดงช่องทางการชำระเงินท้ายเอกสารหรือไม่
 *   - เรียงลำดับตามรหัสสมาชิก ชื่อ ตำแหน่ง ประเภท สถานะ หรือยอดค้าง
 */
const express = require('express');

const { db, getAllSettings, getSetting } = require('../db');
const finance = require('../services/finance');
const { requireAdmin } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/security');
const v = require('../utils/validate');

const router = express.Router();
router.use(requireAdmin, csrfProtect);

/** รูปแบบการแบ่งส่วนของเอกสาร */
const DOC_MODES = [
  { key: 'all',    label: 'ทุกคนในรายการเดียว' },
  { key: 'paid',   label: 'เฉพาะผู้ชำระแล้ว' },
  { key: 'unpaid', label: 'เฉพาะผู้ค้างชำระ' },
  { key: 'split',  label: 'แยกเป็น 2 ส่วน (ชำระแล้ว / ค้างชำระ)' },
];

const isSettled = (r) => r.status === 'paid' || r.status === 'waived';

/** แปลงหนึ่งแถวให้เหลือเฉพาะข้อมูลที่เอกสารใช้ */
const docRow = (r, i) => ({
  no: i + 1,
  member_code: r.member_code,
  full_name: r.full_name,
  group_name: r.group_name || '',
  position: r.position || '',
  member_type: r.member_type || '',
  amount_due: r.net_due,
  paid_amount: r.paid_amount,
  outstanding: r.outstanding,
  status: r.status,
  status_label: r.status_label,
  latest_ref: r.latest_ref || '',
  paid_at: r.last_verified_at || '',
});

/** สรุปยอดของหนึ่งส่วนในเอกสาร */
function docTotals(rows) {
  const t = { count: rows.length, amount_due: 0, paid_amount: 0, outstanding: 0 };
  for (const r of rows) {
    t.amount_due += Number(r.amount_due) || 0;
    t.paid_amount += Number(r.paid_amount) || 0;
    t.outstanding += Number(r.outstanding) || 0;
  }
  t.amount_due = Math.round(t.amount_due * 100) / 100;
  t.paid_amount = Math.round(t.paid_amount * 100) / 100;
  t.outstanding = Math.round(t.outstanding * 100) / 100;
  return t;
}

/* --------------------------- ตัวเลือกของหน้าสร้างเอกสาร --------------------------- */
router.get('/options', v.wrap((req, res) => {
  const collections = db
    .prepare(`SELECT id, code, name, status, fiscal_year, term FROM collections
               WHERE status <> 'draft' ORDER BY created_at DESC, id DESC`)
    .all();
  const groups = db
    .prepare('SELECT id, name FROM groups WHERE is_active = 1 ORDER BY sort_order, name')
    .all();
  const types = db
    .prepare(`SELECT DISTINCT member_type AS t FROM members
               WHERE member_type IS NOT NULL AND member_type <> '' ORDER BY member_type`)
    .all()
    .map((r) => r.t);

  res.json({
    collections,
    groups,
    member_types: types,
    modes: DOC_MODES,
    sorts: finance.SORT_OPTIONS,
    default_sort: getSetting('default_sort') || 'group',
  });
}));

/* ------------------------------ ข้อมูลของเอกสาร ------------------------------ */
router.get('/data', v.wrap((req, res) => {
  const cid = v.id(req.query.collection);
  if (!cid) v.fail(400, 'กรุณาเลือกรายการจัดเก็บ');

  const c = db
    .prepare(`SELECT id, code, name, description, fiscal_year, term, due_date, status
                FROM collections WHERE id = ?`)
    .get(cid);
  if (!c) v.fail(404, 'ไม่พบรายการจัดเก็บนี้');

  const mode = v.str(req.query.mode, 20) || 'all';
  const sortKey = v.str(req.query.sort, 20) || getSetting('default_sort') || 'group';
  const memberType = v.str(req.query.member_type, 80);

  let rows = finance.getBoard(cid, { groupId: v.id(req.query.group_id), sort: sortKey });
  if (memberType) rows = rows.filter((r) => String(r.member_type || '') === memberType);

  const settled = rows.filter(isSettled);
  const owing = rows.filter((r) => !isSettled(r));
  const section = (key, title, list) => {
    const mapped = list.map(docRow);
    return { key, title, rows: mapped, totals: docTotals(mapped) };
  };

  let sections;
  if (mode === 'paid') sections = [section('paid', 'รายชื่อผู้ชำระเรียบร้อยแล้ว', settled)];
  else if (mode === 'unpaid') sections = [section('unpaid', 'รายชื่อผู้ค้างชำระ', owing)];
  else if (mode === 'split') {
    sections = [
      section('paid', 'ส่วนที่ 1 — รายชื่อผู้ชำระเรียบร้อยแล้ว', settled),
      section('unpaid', 'ส่วนที่ 2 — รายชื่อผู้ค้างชำระ', owing),
    ];
  } else sections = [section('all', 'รายชื่อผู้ต้องชำระทั้งหมด', rows)];

  let channels = [];
  if (v.bool(req.query.show_channels)) {
    channels = db
      .prepare(`SELECT bank_name, account_name, account_number, branch, promptpay_id, note, is_default
                  FROM bank_accounts WHERE is_active = 1 ORDER BY is_default DESC, sort_order, id`)
      .all()
      .map((b) => ({ ...b, is_default: !!b.is_default, branch: b.branch || '', promptpay_id: b.promptpay_id || '', note: b.note || '' }));
  }

  const s = getAllSettings();
  const group = v.id(req.query.group_id)
    ? db.prepare('SELECT name FROM groups WHERE id = ?').get(v.id(req.query.group_id))
    : null;
  const label = (list, key) => (list.find((x) => x.key === key) || {}).label || key;

  res.json({
    school: {
      name: s.school_name, short: s.school_short, address: s.school_address,
      phone: s.school_phone, logo: s.school_logo,
    },
    collection: c,
    scope: {
      mode,
      mode_label: label(DOC_MODES, mode),
      sort: sortKey,
      sort_label: label(finance.SORT_OPTIONS, sortKey),
      group_name: group ? group.name : '',
      member_type: memberType,
    },
    sections,
    grand_totals: docTotals(rows.map(docRow)),
    channels,
    printed_at: new Date().toISOString(),
  });
}));

module.exports = router;
