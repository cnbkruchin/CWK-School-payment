/**
 * ===========================================================================
 *  เอกสารสำหรับตรวจสอบ (A4)
 *
 *  สร้างข้อมูลสำหรับพิมพ์เอกสารตรวจสอบการชำระเงินขนาด A4
 *  ผู้ดูแลเลือกได้ว่าจะออกเอกสารแบบใด
 *    - เลือกรายการจัดเก็บ (ประเภทการชำระ)
 *    - แสดงทั้งหมด / เฉพาะชำระแล้ว / เฉพาะค้างชำระ / แยกเป็นสองส่วน
 *    - แสดงช่องทางการชำระเงินท้ายเอกสารหรือไม่
 *    - เรียงลำดับตามรหัสสมาชิก ชื่อ ตำแหน่ง ประเภท สถานะ หรือยอดค้าง
 * ===========================================================================
 */

/** รูปแบบการแบ่งส่วนของเอกสาร */
var DOC_MODES = [
  { key: 'all',    label: 'ทุกคนในรายการเดียว' },
  { key: 'paid',   label: 'เฉพาะผู้ชำระแล้ว' },
  { key: 'unpaid', label: 'เฉพาะผู้ค้างชำระ' },
  { key: 'split',  label: 'แยกเป็น 2 ส่วน (ชำระแล้ว / ค้างชำระ)' }
];

/** สถานะที่ถือว่า "ชำระครบแล้ว" */
function isSettled_(row) {
  return row.status === 'paid' || row.status === 'waived';
}

/** แปลงหนึ่งแถวของตารางให้เหลือเฉพาะข้อมูลที่เอกสารใช้ */
function docRow_(r, index) {
  return {
    no: index + 1,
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
    paid_at: r.last_verified_at || ''
  };
}

/** สรุปยอดของหนึ่งส่วนในเอกสาร */
function docTotals_(rows) {
  var t = { count: rows.length, amount_due: 0, paid_amount: 0, outstanding: 0 };
  for (var i = 0; i < rows.length; i++) {
    t.amount_due += Number(rows[i].amount_due) || 0;
    t.paid_amount += Number(rows[i].paid_amount) || 0;
    t.outstanding += Number(rows[i].outstanding) || 0;
  }
  t.amount_due = Math.round(t.amount_due * 100) / 100;
  t.paid_amount = Math.round(t.paid_amount * 100) / 100;
  t.outstanding = Math.round(t.outstanding * 100) / 100;
  return t;
}

/**
 * ข้อมูลทั้งหมดที่ใช้สร้างเอกสาร A4
 * คืนค่าเป็น "ส่วน" (sections) เพื่อให้หน้าเว็บวางเป็นหน้ากระดาษได้ตรงไปตรงมา
 */
function apiDocumentData(payload) {
  return apiCall_('documentData', function () {
    payload = payload || {};
    requireAdmin_(payload.token);

    var cid = id_(payload.collection);
    if (!cid) fail_('กรุณาเลือกรายการจัดเก็บ');
    var c = dbGet('Collections', cid);
    if (!c) fail_('ไม่พบรายการจัดเก็บนี้');

    var mode = str_(payload.mode, 20) || 'all';
    var sortKey = str_(payload.sort, 20) || setting('default_sort', 'group');

    var rows = boardOf_(cid).slice();
    if (payload.group_id) {
      var gid = Number(payload.group_id);
      rows = rows.filter(function (r) { return Number(r.group_id) === gid; });
    }
    if (payload.member_type) {
      var mt = String(payload.member_type);
      rows = rows.filter(function (r) { return String(r.member_type || '') === mt; });
    }
    rows.sort(sorterFor_(sortKey));

    var settled = rows.filter(isSettled_);
    var owing = rows.filter(function (r) { return !isSettled_(r); });

    var sections = [];
    if (mode === 'paid') {
      sections.push({ key: 'paid', title: 'รายชื่อผู้ชำระเรียบร้อยแล้ว', rows: settled.map(docRow_), totals: docTotals_(settled.map(docRow_)) });
    } else if (mode === 'unpaid') {
      sections.push({ key: 'unpaid', title: 'รายชื่อผู้ค้างชำระ', rows: owing.map(docRow_), totals: docTotals_(owing.map(docRow_)) });
    } else if (mode === 'split') {
      sections.push({ key: 'paid', title: 'ส่วนที่ 1 — รายชื่อผู้ชำระเรียบร้อยแล้ว', rows: settled.map(docRow_), totals: docTotals_(settled.map(docRow_)) });
      sections.push({ key: 'unpaid', title: 'ส่วนที่ 2 — รายชื่อผู้ค้างชำระ', rows: owing.map(docRow_), totals: docTotals_(owing.map(docRow_)) });
    } else {
      sections.push({ key: 'all', title: 'รายชื่อผู้ต้องชำระทั้งหมด', rows: rows.map(docRow_), totals: docTotals_(rows.map(docRow_)) });
    }

    // ช่องทางการชำระเงิน (แสดงท้ายเอกสารเมื่อเลือก)
    var channels = [];
    if (payload.show_channels) {
      var banks = dbWhere('BankAccounts', function (b) { return b.is_active; });
      banks.sort(function (a, b) {
        if (!!a.is_default !== !!b.is_default) return a.is_default ? -1 : 1;
        return (a.sort_order || 0) - (b.sort_order || 0);
      });
      channels = banks.map(function (b) {
        return {
          bank_name: b.bank_name, account_name: b.account_name,
          account_number: b.account_number, branch: b.branch || '',
          promptpay_id: b.promptpay_id || '', is_default: !!b.is_default, note: b.note || ''
        };
      });
    }

    var s = settingsAll();
    var group = payload.group_id ? dbGet('Groups', id_(payload.group_id)) : null;

    return {
      school: {
        name: s.school_name, short: s.school_short, address: s.school_address,
        phone: s.school_phone, logo: s.school_logo
      },
      collection: {
        id: c.id, code: c.code, name: c.name, description: c.description,
        fiscal_year: c.fiscal_year, term: c.term, due_date: c.due_date,
        status: c.status
      },
      scope: {
        mode: mode,
        mode_label: (function () {
          for (var i = 0; i < DOC_MODES.length; i++) if (DOC_MODES[i].key === mode) return DOC_MODES[i].label;
          return mode;
        })(),
        sort: sortKey,
        sort_label: (function () {
          for (var i = 0; i < SORT_OPTIONS.length; i++) if (SORT_OPTIONS[i].key === sortKey) return SORT_OPTIONS[i].label;
          return sortKey;
        })(),
        group_name: group ? group.name : '',
        member_type: str_(payload.member_type, 80)
      },
      sections: sections,
      grand_totals: docTotals_(rows.map(docRow_)),
      channels: channels,
      printed_at: new Date().toISOString()
    };
  });
}

/** ตัวเลือกสำหรับหน้าสร้างเอกสาร */
function apiDocumentOptions(payload) {
  return apiCall_('documentOptions', function () {
    payload = payload || {};
    requireAdmin_(payload.token);

    var cols = dbWhere('Collections', function (c) { return c.status !== 'draft'; });
    cols.sort(function (a, b) {
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    var groups = dbWhere('Groups', function (g) { return g.is_active; });
    groups.sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });

    // ประเภทสมาชิกที่มีอยู่จริงในระบบ
    var seen = {};
    var types = [];
    dbAll('Members').forEach(function (m) {
      var t = String(m.member_type || '').trim();
      if (t && !seen[t]) { seen[t] = true; types.push(t); }
    });
    types.sort(function (a, b) { return a.localeCompare(b, 'th'); });

    return {
      collections: cols.map(function (c) {
        return { id: c.id, code: c.code, name: c.name, status: c.status, fiscal_year: c.fiscal_year, term: c.term };
      }),
      groups: groups.map(function (g) { return { id: g.id, name: g.name }; }),
      member_types: types,
      modes: DOC_MODES,
      sorts: SORT_OPTIONS,
      default_sort: setting('default_sort', 'group')
    };
  });
}
