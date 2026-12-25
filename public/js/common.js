/* ตัวช่วยที่ใช้ร่วมกันทุกหน้า */
'use strict';

/* --------------------------- เลือก element --------------------------- */
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* --------------------------- สร้าง element --------------------------- */
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, val] of Object.entries(props)) {
    if (val === null || val === undefined || val === false) continue;
    if (k === 'class') node.className = val;
    else if (k === 'html') node.innerHTML = val;
    else if (k === 'text') node.textContent = val;
    else if (k === 'dataset') Object.assign(node.dataset, val);
    else if (k.startsWith('on') && typeof val === 'function') node.addEventListener(k.slice(2).toLowerCase(), val);
    else node.setAttribute(k, val === true ? '' : String(val));
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

/* ป้องกัน XSS เมื่อต้องใช้ innerHTML */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------ รูปแบบข้อมูล ------------------------------ */
const TH_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const TH_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

function toDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  let d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(s + 'T00:00:00');
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) d = new Date(s.replace(' ', 'T') + 'Z');
  else d = new Date(s);
  return isNaN(d) ? null : d;
}

function thaiDate(v, opts = {}) {
  const d = toDate(v);
  if (!d) return '-';
  const M = opts.short ? TH_MONTHS_SHORT : TH_MONTHS;
  let out = `${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear() + 543}`;
  if (opts.withTime) {
    out += ` ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} น.`;
  }
  return out;
}

function money(n, decimals = 2) {
  const v = Number(n) || 0;
  // money มักถูกใช้เป็น callback (เช่น fmt: money) ซึ่งจะได้อาร์กิวเมนต์ที่สองเป็น object
  // จึงต้องตรวจสอบให้แน่ใจว่าเป็นจำนวนเต็ม 0-20 ก่อนส่งให้ toLocaleString
  const d = Number.isInteger(decimals) && decimals >= 0 && decimals <= 20 ? decimals : 2;
  return v.toLocaleString('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function relativeTime(v) {
  const d = toDate(v);
  if (!d) return '-';
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return 'เมื่อสักครู่';
  if (diff < 3600) return `${Math.floor(diff / 60)} นาทีที่แล้ว`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ชั่วโมงที่แล้ว`;
  if (diff < 604800) return `${Math.floor(diff / 86400)} วันที่แล้ว`;
  return thaiDate(v, { short: true });
}

function fileSize(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
  return `${(b / 1073741824).toFixed(2)} GB`;
}

/* ------------------------------ เรียก API ------------------------------ */
let CSRF_TOKEN = '';
function setCsrf(t) { CSRF_TOKEN = t || ''; }
function getCsrf() { return CSRF_TOKEN; }

class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

async function api(path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});
  let body = opts.body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  if (CSRF_TOKEN) headers['x-csrf-token'] = CSRF_TOKEN;

  const startedAt = Date.now();
  let res;
  try {
    res = await fetch(path, {
      method: opts.method || (body ? 'POST' : 'GET'),
      headers, body, credentials: 'same-origin',
    });
  } catch (e) {
    // fetch โยน error เฉพาะตอนติดต่อเครือข่ายไม่ได้จริง ๆ
    connFail(true);
    throw new ApiError('เชื่อมต่อระบบไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', 0, null);
  }
  connOk(Date.now() - startedAt, res.headers.get('X-From-Cache') === '1');

  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    if (!res.ok) throw new ApiError('เกิดข้อผิดพลาดในการเชื่อมต่อระบบ', res.status, null);
    return res;
  }
  const data = await res.json();
  if (!res.ok) throw new ApiError(data.error || 'เกิดข้อผิดพลาด', res.status, data);
  return data;
}

/* ดาวน์โหลดไฟล์จาก API พร้อมแนบคุกกี้/โทเคน */
async function download(path, fallbackName = 'download') {
  const headers = {};
  if (CSRF_TOKEN) headers['x-csrf-token'] = CSRF_TOKEN;
  const res = await fetch(path, { credentials: 'same-origin', headers });
  if (!res.ok) {
    let msg = 'ดาวน์โหลดไม่สำเร็จ';
    try { msg = (await res.json()).error || msg; } catch { /* ignore */ }
    throw new ApiError(msg, res.status, null);
  }
  const disp = res.headers.get('content-disposition') || '';
  let name = fallbackName;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disp);
  const plain = /filename="([^"]+)"/i.exec(disp);
  if (star) name = decodeURIComponent(star[1]);
  else if (plain) name = plain[1];

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ------------------------------ ข้อความลอย ------------------------------ */
function toast(message, type = 'info', ms = 3800) {
  let box = $('#toasts');
  if (!box) { box = el('div', { id: 'toasts' }); document.body.appendChild(box); }
  const t = el('div', { class: `toast toast-${type}`, role: 'status', text: message });
  box.appendChild(t);
  setTimeout(() => {
    t.style.transition = 'opacity .25s, transform .25s';
    t.style.opacity = '0';
    t.style.transform = 'translateY(8px)';
    setTimeout(() => t.remove(), 260);
  }, ms);
}

/* ------------------------------- ป๊อปอัป ------------------------------- */
let openModals = 0;
function modal({ title, body, footer, size = '', onClose, closeOnBackdrop = true }) {
  const backdrop = el('div', { class: 'modal-backdrop' });
  const box = el('div', { class: `modal ${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '' });

  const close = () => {
    backdrop.remove();
    openModals = Math.max(0, openModals - 1);
    if (!openModals) document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };

  if (title) {
    box.appendChild(el('div', { class: 'modal-head' }, [
      el('h3', { text: title }),
      el('button', { class: 'modal-close', type: 'button', 'aria-label': 'ปิด', onclick: close, html: '&times;' }),
    ]));
  }
  const bodyEl = el('div', { class: 'modal-body' });
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.appendChild(body);
  box.appendChild(bodyEl);

  if (footer) {
    const f = el('div', { class: 'modal-foot' });
    [].concat(footer).forEach((b) => b && f.appendChild(b));
    box.appendChild(f);
  }

  backdrop.appendChild(box);
  if (closeOnBackdrop) backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  openModals++;

  const focusable = box.querySelector('input:not([type=hidden]), select, textarea, button.btn-primary, button');
  if (focusable) setTimeout(() => focusable.focus(), 60);

  return { close, box, body: bodyEl, backdrop };
}

function confirmDialog({ title = 'ยืนยันการทำรายการ', message, confirmText = 'ยืนยัน', cancelText = 'ยกเลิก', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => { if (done) return; done = true; m.close(); resolve(val); };
    const m = modal({
      title, size: 'modal-sm',
      body: el('div', {}, [typeof message === 'string' ? el('p', { text: message, style: 'margin:0' }) : message]),
      footer: [
        el('button', { class: 'btn', type: 'button', text: cancelText, onclick: () => finish(false) }),
        el('button', { class: `btn ${danger ? 'btn-red' : 'btn-primary'}`, type: 'button', text: confirmText, onclick: () => finish(true) }),
      ],
      onClose: () => finish(false),
    });
  });
}

/* --------------------------- สถานะปุ่มขณะทำงาน --------------------------- */
function busy(btn, on = true, labelWhenBusy = 'กำลังทำงาน...') {
  if (!btn) return;
  if (on) {
    btn.dataset.label = btn.innerHTML;
    btn.classList.add('is-loading');
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" style="width:15px;height:15px;border-width:2px"></span> ${esc(labelWhenBusy)}`;
  } else {
    btn.classList.remove('is-loading');
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

/* -------------------------------- ธีม -------------------------------- */
function initTheme() {
  try {
    const saved = localStorage.getItem('cwk-theme');
    if (saved) document.documentElement.dataset.theme = saved;
  } catch { /* ไม่มีสิทธิ์เข้าถึง localStorage ก็ใช้ค่าตามระบบ */ }
}
function toggleTheme() {
  const cur = document.documentElement.dataset.theme;
  const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const next = cur ? (cur === 'dark' ? 'light' : 'dark') : (sysDark ? 'light' : 'dark');
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('cwk-theme', next); } catch { /* ignore */ }
  return next;
}
initTheme();

/* ----------------------------- สถานะการชำระ ----------------------------- */
const STATUS_META = {
  unpaid:   { label: 'ยังไม่ชำระ',          badge: 'badge-unpaid',   btn: 'btn-red',   action: 'แจ้งชำระเงิน' },
  rejected: { label: 'ไม่ผ่านการตรวจสอบ',   badge: 'badge-rejected', btn: 'btn-red',   action: 'แจ้งชำระใหม่' },
  pending:  { label: 'รอตรวจสอบ',           badge: 'badge-pending',  btn: 'btn-amber', action: 'ดูสลิปที่แจ้ง' },
  partial:  { label: 'ชำระบางส่วน',         badge: 'badge-partial',  btn: 'btn-blue',  action: 'ชำระส่วนที่เหลือ' },
  paid:     { label: 'ชำระแล้ว',            badge: 'badge-paid',     btn: 'btn-green', action: 'ดูหลักฐาน' },
  waived:   { label: 'ยกเว้นการชำระ',       badge: 'badge-waived',   btn: 'btn',       action: 'ยกเว้น' },
};
function statusBadge(status, label) {
  const m = STATUS_META[status] || { label: label || status, badge: 'badge-draft' };
  return el('span', { class: `badge ${m.badge}`, text: label || m.label });
}

/* -------------------------------- อื่น ๆ -------------------------------- */
function debounce(fn, ms = 320) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* ใช้วิธีสำรองด้านล่าง */ }
  try {
    const ta = el('textarea', { style: 'position:fixed;opacity:0;top:0;left:0' });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

function qs(name, def = null) {
  return new URLSearchParams(location.search).get(name) ?? def;
}

/* ============================ แอป (PWA) และสถานะออนไลน์ ============================ */

/**
 * ติดตั้ง Service Worker เพื่อให้เปิดแอปได้เร็วและดูข้อมูลย้อนหลังได้เมื่อออฟไลน์
 * ต้องเปิดผ่าน HTTPS หรือ localhost เท่านั้น เบราว์เซอร์จึงจะอนุญาต
 */
function initPWA() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => {
      console.warn('ลงทะเบียน Service Worker ไม่สำเร็จ:', e && e.message);
    });
  });
}

/** ปุ่ม "ติดตั้งแอป" — แสดงเมื่อเบราว์เซอร์พร้อมให้ติดตั้งเท่านั้น */
let INSTALL_EVENT = null;

function initInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    INSTALL_EVENT = e;
    const btn = $('#installBtn');
    if (btn) btn.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    INSTALL_EVENT = null;
    const btn = $('#installBtn');
    if (btn) btn.classList.add('hidden');
    toast('ติดตั้งแอปเรียบร้อยแล้ว', 'success');
  });
}

async function installApp() {
  if (!INSTALL_EVENT) {
    toast('เบราว์เซอร์นี้ยังไม่พร้อมติดตั้ง — บน iPhone ให้กดปุ่มแชร์ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"', 'warn', 7000);
    return;
  }
  INSTALL_EVENT.prompt();
  try { await INSTALL_EVENT.userChoice; } catch (e) { /* ผู้ใช้ปิดหน้าต่างไป */ }
  INSTALL_EVENT = null;
  const btn = $('#installBtn');
  if (btn) btn.classList.add('hidden');
}

/* ---------------------- สถานะการเชื่อมต่อ ออนไลน์/ออฟไลน์ ---------------------- */

const CONN = { state: 'online', lastOkAt: Date.now(), _els: [] };

function connLabel(state) {
  if (state === 'offline') return 'ออฟไลน์';
  if (state === 'slow') return 'สัญญาณอ่อน';
  return 'ออนไลน์';
}

/** สร้างป้ายสถานะ (ใส่ไว้ตรงไหนของหน้าก็ได้) */
function connBadge() {
  const dot = el('span', { class: 'conn-dot' });
  const text = el('span', { class: 'conn-text' });
  const wrap = el('span', { class: 'conn', title: 'สถานะการเชื่อมต่อกับระบบ' }, [dot, text]);
  CONN._els.push(wrap);
  paintConn(wrap);
  return wrap;
}

function paintConn(node) {
  node.className = 'conn is-' + CONN.state;
  const t = node.querySelector('.conn-text');
  if (t) t.textContent = connLabel(CONN.state);
}

function setConn(state) {
  if (CONN.state === state) return;
  CONN.state = state;
  CONN._els.forEach(paintConn);

  const bar = $('#offlineBar');
  if (bar) bar.classList.toggle('hidden', state !== 'offline');

  if (state === 'offline') {
    toast('ขาดการเชื่อมต่อ — ข้อมูลที่แสดงอาจไม่เป็นปัจจุบัน', 'warn', 6000);
  } else if (state === 'online' && Date.now() - CONN.lastOkAt > 3000) {
    toast('กลับมาออนไลน์แล้ว', 'success', 2500);
  }
}

function connOk(ms, fromCache) {
  if (fromCache) { setConn('offline'); return; }   // ได้ข้อมูลจากแคช แปลว่าเน็ตไม่ถึงเซิร์ฟเวอร์
  CONN.lastOkAt = Date.now();
  setConn(ms > 6000 ? 'slow' : 'online');
}

function connFail(isNetwork) {
  if (isNetwork) setConn('offline');
}

/** ผูกกับเหตุการณ์ของเบราว์เซอร์ และใส่แถบเตือนท้ายจอ */
function initConn() {
  if (!$('#offlineBar')) {
    const bar = el('div', { class: 'offline-bar hidden', id: 'offlineBar' }, [
      '⚠️ ขาดการเชื่อมต่ออินเทอร์เน็ต — กำลังแสดงข้อมูลที่บันทึกไว้ล่าสุด',
    ]);
    document.body.appendChild(bar);
  }
  try {
    window.addEventListener('online', () => setConn('online'));
    window.addEventListener('offline', () => setConn('offline'));
    if (navigator.onLine === false) setConn('offline');
  } catch (e) { /* เบราว์เซอร์เก่าไม่รองรับก็ไม่เป็นไร */ }
}

/** ผูกป้ายสถานะที่วางไว้ใน HTML เข้ากับตัวติดตามการเชื่อมต่อ */
function bindStaticConnBadge() {
  const node = $('#connBadge');
  if (node && CONN._els.indexOf(node) < 0) {
    CONN._els.push(node);
    paintConn(node);
  }
  // ผูกปุ่มติดตั้งด้วย addEventListener เพราะ CSP ของระบบปิด inline handler ไว้
  const btn = $('#installBtn');
  if (btn && !btn.dataset.bound) {
    btn.dataset.bound = '1';
    btn.addEventListener('click', installApp);
  }
}

initPWA();
initInstallPrompt();
document.addEventListener('DOMContentLoaded', () => {
  initConn();
  bindStaticConnBadge();
});
