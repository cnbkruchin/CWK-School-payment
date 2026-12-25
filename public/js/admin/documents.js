/* เอกสารตรวจสอบขนาด A4 — เลือกประเภทการชำระ แยกชำระแล้ว/ค้างชำระ และเรียงลำดับได้ */
'use strict';

route('documents', {
  async render(view) {
    view.appendChild(el('div', { class: 'page-head no-print' }, [
      el('h1', { text: '🖨 เอกสารตรวจสอบ (A4)' }),
      el('p', { class: 'muted', text: 'สร้างเอกสารสำหรับตรวจสอบการชำระเงิน พิมพ์ลงกระดาษ A4 หรือบันทึกเป็น PDF ได้' }),
    ]));

    const opt = await api('/api/admin/documents/options');
    if (!opt.collections.length) {
      view.appendChild(emptyState('📋', 'ยังไม่มีรายการจัดเก็บ',
        'กรุณาสร้างรายการจัดเก็บและเปิดรับชำระก่อน จึงจะออกเอกสารได้'));
      return;
    }

    const form = el('form', { id: 'docForm', class: 'no-print', autocomplete: 'off' }, [
      el('div', { class: 'grid grid-2', style: 'gap:.75rem' }, [
        el('div', { class: 'field', style: 'margin:0' }, [
          el('label', { class: 'req', for: 'docCollection', text: 'ประเภทการชำระ (รายการจัดเก็บ)' }),
          el('select', { id: 'docCollection' }, opt.collections.map((c) =>
            el('option', { value: String(c.id), text: `${c.code} — ${c.name}` }))),
        ]),
        el('div', { class: 'field', style: 'margin:0' }, [
          el('label', { for: 'docMode', text: 'รูปแบบเอกสาร' }),
          el('select', { id: 'docMode' }, opt.modes.map((m) =>
            el('option', { value: m.key, text: m.label }))),
        ]),
      ]),
      el('div', { class: 'grid grid-3', style: 'gap:.75rem;margin-top:.75rem' }, [
        el('div', { class: 'field', style: 'margin:0' }, [
          el('label', { for: 'docSort', text: 'เรียงลำดับตาม' }),
          el('select', { id: 'docSort' }, opt.sorts.map((o) =>
            el('option', { value: o.key, text: o.label, selected: o.key === opt.default_sort }))),
        ]),
        el('div', { class: 'field', style: 'margin:0' }, [
          el('label', { for: 'docGroup', text: 'เฉพาะกลุ่ม/ชั้นเรียน' }),
          el('select', { id: 'docGroup' }, [el('option', { value: '', text: 'ทุกกลุ่ม' })].concat(
            opt.groups.map((g) => el('option', { value: String(g.id), text: g.name })))),
        ]),
        el('div', { class: 'field', style: 'margin:0' }, [
          el('label', { for: 'docType', text: 'เฉพาะประเภท' }),
          el('select', { id: 'docType' }, [el('option', { value: '', text: 'ทุกประเภท' })].concat(
            (opt.member_types || []).map((t) => el('option', { value: t, text: t })))),
        ]),
      ]),
      el('div', { class: 'row', style: 'gap:1.25rem;flex-wrap:wrap;margin-top:.75rem' }, [
        el('label', { class: 'check' }, [
          el('input', { type: 'checkbox', id: 'docChannels', checked: true }),
          el('span', { text: 'แสดงช่องทางการชำระเงินท้ายเอกสาร' }),
        ]),
        el('label', { class: 'check' }, [
          el('input', { type: 'checkbox', id: 'docSignCol' }),
          el('span', { text: 'เพิ่มช่องลงลายมือชื่อในตาราง' }),
        ]),
        el('label', { class: 'check' }, [
          el('input', { type: 'checkbox', id: 'docContact' }),
          el('span', { text: 'แสดงตำแหน่งและประเภท' }),
        ]),
      ]),
      el('div', { class: 'link-row', style: 'margin-top:1rem' }, [
        el('button', { class: 'btn btn-primary', type: 'submit', id: 'docBuildBtn', text: '📄 สร้างเอกสาร' }),
        el('button', { class: 'btn', type: 'button', id: 'docPrintBtn', text: '🖨 พิมพ์ / บันทึก PDF',
          disabled: true, onclick: () => window.print() }),
      ]),
    ]);

    view.appendChild(el('section', { class: 'card no-print' }, [form]));
    const stage = el('div', { class: 'doc-print-area', id: 'docStage' });
    view.appendChild(stage);

    form.addEventListener('submit', (e) => { e.preventDefault(); buildDocument(stage); });
    await buildDocument(stage);
  },
});

async function buildDocument(stage) {
  const btn = $('#docBuildBtn');
  busy(btn, true, 'กำลังสร้าง...');
  stage.innerHTML = '<div class="loading"><span class="spinner"></span> กำลังสร้างเอกสาร...</div>';

  const q = new URLSearchParams({
    collection: $('#docCollection').value,
    mode: $('#docMode').value,
    sort: $('#docSort').value,
    group_id: $('#docGroup').value || '',
    member_type: $('#docType').value || '',
    show_channels: $('#docChannels').checked ? '1' : '',
  });
  const withSign = $('#docSignCol').checked;
  const withRole = $('#docContact').checked;

  try {
    const d = await api('/api/admin/documents/data?' + q.toString());
    stage.innerHTML = '';
    stage.appendChild(renderA4(d, { sign: withSign, role: withRole }));
    $('#docPrintBtn').disabled = false;
  } catch (e) {
    stage.innerHTML = '';
    stage.appendChild(el('div', { class: 'alert alert-error' }, [e.message]));
    $('#docPrintBtn').disabled = true;
  } finally {
    busy(btn, false);
  }
}

/** วาดกระดาษ A4 หนึ่งแผ่น (เนื้อหายาวจะไหลไปหน้าถัดไปเองตอนพิมพ์) */
function renderA4(d, opt) {
  const stage = el('div', { class: 'doc-stage' });
  const sheet = el('div', { class: 'a4' });

  sheet.appendChild(el('div', { class: 'doc-head' }, [
    d.school.logo ? el('img', { class: 'doc-logo', src: d.school.logo, alt: '' }) : null,
    el('div', { class: 'doc-school', text: d.school.name }),
    d.school.address ? el('div', { class: 'doc-sub', text: d.school.address }) : null,
    d.school.phone ? el('div', { class: 'doc-sub', text: 'โทร. ' + d.school.phone }) : null,
  ]));
  sheet.appendChild(el('div', { class: 'doc-title', text: 'เอกสารตรวจสอบการชำระเงิน' }));
  sheet.appendChild(el('div', { class: 'doc-title', style: 'font-size:11.5pt;margin-top:0', text: d.collection.name }));

  const meta = el('div', { class: 'doc-meta' });
  const metaItem = (label, value) => {
    if (!value) return;
    meta.appendChild(el('span', {}, [el('b', { text: label + ': ' }), String(value)]));
  };
  metaItem('รหัสรายการ', d.collection.code);
  metaItem('ปีการศึกษา', d.collection.fiscal_year);
  metaItem('ภาคเรียนที่', d.collection.term);
  metaItem('กำหนดชำระภายใน', d.collection.due_date ? thaiDate(d.collection.due_date) : '');
  metaItem('ขอบเขต', d.scope.mode_label);
  metaItem('เฉพาะกลุ่ม', d.scope.group_name);
  metaItem('เฉพาะประเภท', d.scope.member_type);
  metaItem('เรียงตาม', d.scope.sort_label);
  sheet.appendChild(meta);

  d.sections.forEach((sec) => {
    sheet.appendChild(el('div', { class: 'doc-section-title', text: `${sec.title} (${sec.rows.length} คน)` }));
    if (!sec.rows.length) {
      sheet.appendChild(el('p', { class: 'muted', style: 'font-size:9.5pt', text: '— ไม่มีรายชื่อในส่วนนี้ —' }));
      return;
    }

    const cols = [
      { h: 'ลำดับ', w: '9mm', cls: 'mid', get: (r) => String(r.no) },
      { h: 'รหัสสมาชิก', w: '20mm', cls: 'mid', get: (r) => r.member_code },
      { h: 'ชื่อ-สกุล', w: '', cls: '', get: (r) => r.full_name },
      { h: 'กลุ่ม/ชั้น', w: '22mm', cls: 'mid', get: (r) => r.group_name },
    ];
    if (opt.role) {
      cols.push({ h: 'ตำแหน่ง', w: '26mm', cls: '', get: (r) => r.position });
      cols.push({ h: 'ประเภท', w: '20mm', cls: 'mid', get: (r) => r.member_type });
    }
    cols.push({ h: 'ยอดที่ต้องชำระ', w: '22mm', cls: 'num', get: (r) => money(r.amount_due) });
    cols.push({ h: 'ชำระแล้ว', w: '20mm', cls: 'num', get: (r) => money(r.paid_amount) });
    cols.push({ h: 'คงค้าง', w: '20mm', cls: 'num', get: (r) => money(r.outstanding) });
    cols.push({ h: 'สถานะ', w: '20mm', cls: 'mid', get: (r) => r.status_label });
    if (opt.sign) cols.push({ h: 'ลายมือชื่อ', w: '28mm', cls: 'mid doc-sign-cell', get: () => '' });

    const span = opt.role ? 5 : 3;
    sheet.appendChild(el('table', { class: 'doc' }, [
      el('thead', {}, [el('tr', {}, cols.map((c) =>
        el('th', { text: c.h, style: c.w ? 'width:' + c.w : '' })))]),
      el('tbody', {}, sec.rows.map((r) =>
        el('tr', {}, cols.map((c) => el('td', { class: c.cls, text: c.get(r) }))))),
      el('tfoot', {}, [el('tr', {}, cols.map((c, i) => {
        if (i === 0) return el('td', { class: 'mid', colspan: String(span), text: `รวม ${sec.rows.length} คน` });
        if (i < span) return null;
        if (c.h === 'ยอดที่ต้องชำระ') return el('td', { class: 'num', text: money(sec.totals.amount_due) });
        if (c.h === 'ชำระแล้ว') return el('td', { class: 'num', text: money(sec.totals.paid_amount) });
        if (c.h === 'คงค้าง') return el('td', { class: 'num', text: money(sec.totals.outstanding) });
        return el('td', { text: '' });
      }).filter(Boolean))]),
    ]));
  });

  const g = d.grand_totals;
  sheet.appendChild(el('div', { class: 'doc-total-box' }, [
    el('span', { text: `ผู้ต้องชำระทั้งหมด ${g.count} คน` }),
    el('span', { text: `ยอดที่ต้องจัดเก็บ ${money(g.amount_due)} บาท` }),
    el('span', { text: `เก็บได้แล้ว ${money(g.paid_amount)} บาท` }),
    el('span', { text: `คงค้าง ${money(g.outstanding)} บาท` }),
  ]));

  if (d.channels && d.channels.length) {
    const ch = el('div', { class: 'doc-channels' }, [el('h4', { text: 'ช่องทางการชำระเงิน' })]);
    d.channels.forEach((b) => {
      ch.appendChild(el('div', { class: 'doc-channel' }, [
        el('b', { text: b.bank_name + (b.is_default ? ' (ช่องทางหลัก)' : '') }),
        el('div', {}, [`ชื่อบัญชี ${b.account_name} · เลขที่บัญชี ${b.account_number}` + (b.branch ? ` · ${b.branch}` : '')]),
        b.promptpay_id ? el('div', { text: 'พร้อมเพย์ ' + b.promptpay_id }) : null,
        b.note ? el('div', { class: 'muted', text: b.note }) : null,
      ]));
    });
    sheet.appendChild(ch);
  }

  const sign = (role) => el('div', { class: 'doc-sign' }, [
    el('div', { class: 'doc-sign-line' }),
    el('div', { text: '(...............................................)' }),
    el('div', { text: role }),
  ]);
  sheet.appendChild(el('div', { class: 'doc-signs' }, [
    sign('ผู้จัดทำ / เจ้าหน้าที่การเงิน'), sign('ผู้ตรวจสอบ'), sign('ผู้อำนวยการโรงเรียน'),
  ]));

  sheet.appendChild(el('div', { class: 'doc-foot' }, [
    el('span', { text: 'พิมพ์เมื่อ ' + thaiDate(d.printed_at, { withTime: true }) }),
    el('span', { text: d.school.short || d.school.name }),
  ]));

  stage.appendChild(sheet);
  return stage;
}
