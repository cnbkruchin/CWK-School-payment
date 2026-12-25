/* ===========================================================================
 *  Service Worker — ทำให้ระบบใช้งานแบบแอปและเปิดดูย้อนหลังได้เมื่อออฟไลน์
 *
 *  หลักการ
 *    - ไฟล์หน้าเว็บ (HTML/CSS/JS/ไอคอน): เอาจากแคชก่อนเพื่อให้เปิดเร็ว
 *      แล้วดึงของใหม่มาอัปเดตแคชเบื้องหลัง
 *    - ข้อมูลจาก API แบบอ่าน (GET): เอาจากเครือข่ายก่อนเพื่อให้ได้ของล่าสุด
 *      ถ้าเน็ตล่มค่อยใช้ของในแคช พร้อมติดหัวบอกว่าเป็นข้อมูลเก่า
 *    - การเขียนข้อมูล (POST/PUT/DELETE) และไฟล์สลิป: ไม่แคชเด็ดขาด
 *      เพราะต้องถึงเซิร์ฟเวอร์จริงเสมอ
 * =========================================================================== */
'use strict';

var VERSION = 'cwk-v1';
var SHELL = VERSION + '-shell';
var DATA = VERSION + '-data';

/** ไฟล์หลักที่ต้องมีเพื่อให้เปิดแอปได้แม้ไม่มีเน็ต */
var SHELL_FILES = [
  '/', '/index.html', '/collection.html', '/check.html', '/my.html', '/offline.html',
  '/css/app.css',
  '/js/common.js', '/js/public-home.js', '/js/public-collection.js',
  '/js/public-check.js', '/js/public-my.js', '/js/offline.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(SHELL)
      // ใช้ addAll แบบทีละไฟล์ ถ้าไฟล์ใดโหลดไม่ได้จะได้ไม่ล้มทั้งชุด
      .then(function (c) {
        return Promise.all(SHELL_FILES.map(function (u) {
          return c.add(new Request(u, { cache: 'reload' })).catch(function () { return null; });
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (k) {
          return k.indexOf(VERSION) === 0 ? null : caches.delete(k);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

/** ข้อมูลที่ห้ามเก็บแคช */
function neverCache(url, req) {
  if (req.method !== 'GET') return true;
  return url.pathname.indexOf('/api/admin') === 0 ||       // ข้อมูลผู้ดูแล มีข้อมูลอ่อนไหว
         url.pathname.indexOf('/uploads') === 0 ||          // ไฟล์สลิป
         url.pathname.indexOf('/slip') >= 0 ||
         url.pathname.indexOf('/promptpay-qr') >= 0;        // QR ต้องตรงยอดเสมอ
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }

  if (url.origin !== self.location.origin) return;         // ปล่อยคำขอข้ามโดเมนไปตามปกติ
  if (neverCache(url, req)) return;

  // ---- ข้อมูลสาธารณะจาก API: เอาของใหม่ก่อน ถ้าเน็ตล่มค่อยใช้ของเดิม ----
  if (url.pathname.indexOf('/api/') === 0) {
    e.respondWith(
      fetch(req)
        .then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(DATA).then(function (c) { c.put(req, copy); });
          }
          return res;
        })
        .catch(function () {
          return caches.match(req).then(function (hit) {
            if (!hit) {
              return new Response(
                JSON.stringify({ error: 'ขณะนี้ออฟไลน์ ไม่สามารถดึงข้อมูลใหม่ได้', offline: true }),
                { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
            }
            // บอกหน้าเว็บว่านี่คือข้อมูลเก่าจากแคช
            var h = new Headers(hit.headers);
            h.set('X-From-Cache', '1');
            return hit.blob().then(function (b) {
              return new Response(b, { status: 200, headers: h });
            });
          });
        })
    );
    return;
  }

  // ---- ไฟล์หน้าเว็บ: ใช้ของในแคชก่อน แล้วอัปเดตเบื้องหลัง ----
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req)
        .then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(SHELL).then(function (c) { c.put(req, copy); });
          }
          return res;
        })
        .catch(function () {
          if (req.mode === 'navigate') return caches.match('/offline.html');
          return hit;
        });
      return hit || net;
    })
  );
});

/** ให้หน้าเว็บสั่งข้ามคิวรออัปเดตได้ */
self.addEventListener('message', function (e) {
  if (e.data === 'skip-waiting') self.skipWaiting();
});
