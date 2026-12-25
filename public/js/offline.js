/* หน้าออฟไลน์: ลองเชื่อมต่อใหม่ และกลับหน้าแรกทันทีที่ออนไลน์ */
'use strict';

document.addEventListener('DOMContentLoaded', function () {
  var btn = document.getElementById('retryBtn');
  if (btn) btn.addEventListener('click', function () { location.reload(); });
});

window.addEventListener('online', function () { location.replace('/'); });
