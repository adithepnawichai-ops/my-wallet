/* storage.js — โมดูลความมั่นคงของข้อมูล & ความปลอดภัย (v1.1)
 * 1. IndexedDB Storage (ย้ายข้อมูลจาก localStorage อัตโนมัติ + เก็บสำเนาคู่ขนานกันพลาด)
 * 2. App Lock ด้วยรหัส PIN ขั้นต่ำ 6 หลัก (SHA-256 + Per-device Salt, ล็อกอัตโนมัติเมื่อสลับหน้าจอ)
 * 3. Recovery Code (รหัสกู้คืน 12 หลักแบบเข้ารหัส SHA-256 ใช้รีเซ็ต PIN เมื่อลืมโดยข้อมูลไม่หาย)
 * 4. ระบบแจ้งเตือนสำรองข้อมูล JSON (ค่าเริ่มต้น 30 วัน · ปรับแต่งจำนวนวันหรือปิดได้เอง)
 * Zero external dependencies — ทำงานออฟไลน์ 100% บน iPhone, iPad, Android, Windows, macOS
 */
(function () {
  'use strict';

  const DB_NAME = 'mywallet_idb_v1';
  const DB_STORE = 'kv';
  const DATA_KEY = 'wallet_data';
  const LS_DATA_KEY = 'money_v2';
  const LS_LEGACY_KEY = 'money';

  const LS_PIN_HASH = 'money_pin_hash_v1';
  const LS_PIN_SALT = 'money_pin_salt_v1';
  const LS_PIN_TIMEOUT = 'money_pin_timeout_v1'; // '0' (เฉพาะตอนเปิดแอป), '1', '5', '15' (นาที)
  const LS_REC_HASH = 'money_rec_hash_v1';
  const LS_REC_SALT = 'money_rec_salt_v1';
  const LS_BKP_DAYS = 'money_bkp_days_v1';       // ค่าเริ่มต้น 30 (0 = ปิด)
  const LS_BKP_LAST = 'money_bkp_last_v1';       // ISO string
  const LS_BKP_SNOOZE = 'money_bkp_snooze_v1';   // ISO date YYYY-MM-DD

  const STYLE_ID = 'ws-storage-styles';
  const MIN_PIN_LEN = 6;
  const MAX_PIN_LEN = 8;
  const REC_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // ตัดตัวอักษรที่สับสนง่าย 0,O,1,I,L

  let dbPromise = null;
  let idbReady = false;
  let isLocked = false;
  let recoveryViewOn = false;
  let pinBuffer = '';
  let hiddenAt = 0;
  let failCount = 0;
  let lockUntil = 0;
  let pinModalMode = null; // 'set' | 'change' | 'disable' | 'regen_rec'
  let lastShownRecCode = '';
  let onBackupAction = null;
  let onRefreshCb = () => {};
  let onStatusCb = () => {};

  // ---------- Safe localStorage ----------
  const lsGet = (k, fb = null) => { try { const v = localStorage.getItem(k); return v === null ? fb : v; } catch (e) { return fb; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
  const lsDel = k => { try { localStorage.removeItem(k); } catch (e) {} };
  const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

  // ---------- IndexedDB Engine ----------
  function openDB() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    dbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(DB_STORE)) {
            db.createObjectStore(DB_STORE);
          }
        };
        req.onsuccess = () => { idbReady = true; resolve(req.result); };
        req.onerror = () => { idbReady = false; resolve(null); };
      } catch (e) {
        idbReady = false;
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbGet(key) {
    const db = await openDB();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  async function idbSet(key, val) {
    const db = await openDB();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(val, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function loadData() {
    const fromIdb = await idbGet(DATA_KEY);
    if (fromIdb && typeof fromIdb === 'object') {
      return { data: fromIdb, source: 'indexeddb' };
    }
    const raw = lsGet(LS_DATA_KEY) || lsGet(LS_LEGACY_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          await idbSet(DATA_KEY, parsed);
          return { data: parsed, source: 'migrated' };
        }
      } catch (e) {}
    }
    return { data: null, source: 'empty' };
  }

  function saveData(obj) {
    const snap = { tx: obj.tx, assets: obj.assets, cfg: obj.cfg };
    idbSet(DATA_KEY, snap).catch(() => {});
    try {
      const json = JSON.stringify(snap);
      const lsOk = lsSet(LS_DATA_KEY, json);
      return lsOk || idbReady;
    } catch (e) {
      return idbReady;
    }
  }

  function getStorageModeLabel() {
    return idbReady ? 'IndexedDB (ความจุสูง + สำรอง localStorage)' : 'localStorage (โหมดสำรอง)';
  }

  // ---------- Crypto Hash (SHA-256 + Salt) ----------
  function genSalt() {
    const arr = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) {
      crypto.getRandomValues(arr);
      return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    }
    return String(Date.now()) + Math.random().toString(36).slice(2);
  }

  async function hashSecret(ns, secret, salt) {
    const text = `${ns}::${salt}::${secret}`;
    if (window.crypto && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
    }
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 'fb_' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }

  function hasPin() {
    return !!(lsGet(LS_PIN_HASH, '') && lsGet(LS_PIN_SALT, ''));
  }

  function hasRecoveryCode() {
    return !!(lsGet(LS_REC_HASH, '') && lsGet(LS_REC_SALT, ''));
  }

  function getPinTimeoutMin() {
    const v = lsGet(LS_PIN_TIMEOUT, '5');
    return ['0', '1', '5', '15'].includes(v) ? Number(v) : 5;
  }

  async function verifyPin(pin) {
    const savedHash = lsGet(LS_PIN_HASH, '');
    const salt = lsGet(LS_PIN_SALT, '');
    if (!savedHash || !salt) return true;
    const h = await hashSecret('mywallet', pin, salt);
    return h === savedHash;
  }

  async function setPinCode(pin) {
    const salt = genSalt();
    const h = await hashSecret('mywallet', pin, salt);
    lsSet(LS_PIN_SALT, salt);
    lsSet(LS_PIN_HASH, h);
  }

  function clearPinCode() {
    lsDel(LS_PIN_HASH);
    lsDel(LS_PIN_SALT);
    clearRecoveryCode();
  }

  // ---------- Recovery Code Engine (12 chars: XXXX-XXXX-XXXX) ----------
  function normalizeRecoveryCode(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function generateRecoveryCodeString() {
    const len = 12;
    let raw = '';
    if (window.crypto && crypto.getRandomValues) {
      const bytes = new Uint8Array(len * 2);
      crypto.getRandomValues(bytes);
      for (let i = 0; i < bytes.length && raw.length < len; i++) {
        // Rejection sampling เพื่อลด Modulo Bias
        if (bytes[i] < 248) {
          raw += REC_ALPHABET[bytes[i] % REC_ALPHABET.length];
        }
      }
    }
    while (raw.length < len) {
      raw += REC_ALPHABET[Math.floor(Math.random() * REC_ALPHABET.length)];
    }
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  }

  async function createAndSaveRecoveryCode() {
    const code = generateRecoveryCodeString();
    const norm = normalizeRecoveryCode(code);
    const salt = genSalt();
    const h = await hashSecret('mywallet-rec', norm, salt);
    lsSet(LS_REC_SALT, salt);
    lsSet(LS_REC_HASH, h);
    return code;
  }

  async function verifyRecoveryCode(inputCode) {
    const savedHash = lsGet(LS_REC_HASH, '');
    const salt = lsGet(LS_REC_SALT, '');
    if (!savedHash || !salt) return false;
    const norm = normalizeRecoveryCode(inputCode);
    if (norm.length < 8) return false;
    const h = await hashSecret('mywallet-rec', norm, salt);
    return h === savedHash;
  }

  function clearRecoveryCode() {
    lsDel(LS_REC_HASH);
    lsDel(LS_REC_SALT);
  }

  // ---------- Backup Reminder (Customizable Days, Default 30) ----------
  function getBackupIntervalDays() {
    const raw = lsGet(LS_BKP_DAYS, '30');
    const n = Math.floor(+raw);
    if (!Number.isFinite(n) || n < 0) return 30;
    return Math.min(365, n);
  }

  function setBackupIntervalDays(days) {
    const n = Math.min(365, Math.max(0, Math.floor(+days || 0)));
    lsSet(LS_BKP_DAYS, String(n));
    return n;
  }

  function recordBackupDone() {
    lsSet(LS_BKP_LAST, new Date().toISOString());
    lsDel(LS_BKP_SNOOZE);
    hideBackupBanner();
  }

  function getBackupStatus() {
    const interval = getBackupIntervalDays();
    const lastIso = lsGet(LS_BKP_LAST, '');
    const snoozeUntil = lsGet(LS_BKP_SNOOZE, '');
    const td = todayIso();
    if (!lastIso) {
      return { interval, lastIso: '', daysSince: null, isDue: interval > 0 && !(snoozeUntil && td < snoozeUntil) };
    }
    const diffMs = Date.now() - new Date(lastIso).getTime();
    const daysSince = Math.max(0, Math.floor(diffMs / 86400000));
    const isDue = interval > 0 && daysSince >= interval && !(snoozeUntil && td < snoozeUntil);
    return { interval, lastIso, daysSince, isDue };
  }

  function snoozeBackup(days = 3) {
    const dt = new Date(Date.now() + days * 86400000 - new Date().getTimezoneOffset() * 6e4);
    lsSet(LS_BKP_SNOOZE, dt.toISOString().slice(0, 10));
    hideBackupBanner();
  }

  function hideBackupBanner() {
    const el = document.getElementById('backupReminderBanner');
    if (el) el.classList.remove('show');
  }

  function checkBackupReminder(hasData) {
    const el = document.getElementById('backupReminderBanner');
    if (!el || !hasData) return;
    const st = getBackupStatus();
    if (!st.isDue) {
      el.classList.remove('show');
      return;
    }
    const txt = st.daysSince == null
      ? `ยังไม่เคยสำรองไฟล์ JSON (ตั้งเตือนทุก ${st.interval} วัน)`
      : `ไม่ได้สำรองไฟล์ JSON มาแล้ว ${st.daysSince} วัน (รอบเตือน ${st.interval} วัน)`;
    const msgEl = document.getElementById('bkpRemindText');
    if (msgEl) msgEl.textContent = '💾 ' + txt;
    el.classList.add('show');
  }

  // ---------- Styles & UI Injection ----------
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.ws-lock-overlay{
  display:none;position:fixed;inset:0;z-index:999;background:var(--bg);color:var(--fg);
  align-items:center;justify-content:center;padding:20px;overflow-y:auto;
}
.ws-lock-overlay.show{display:flex}
.ws-lock-box{
  width:100%;max-width:360px;text-align:center;background:var(--card);
  border:1px solid var(--line);border-radius:24px;padding:24px 18px;
  box-shadow:0 16px 40px #00000024;
}
.ws-lock-icon{font-size:2.2rem;margin-bottom:4px}
.ws-lock-title{font-size:1.15rem;font-weight:700;margin:0 0 4px}
.ws-dots{display:flex;justify-content:center;gap:10px;margin:16px 0 8px;min-height:18px}
.ws-dot{width:13px;height:13px;border-radius:50%;border:2px solid var(--ac);background:transparent;transition:background .12s,transform .12s}
.ws-dot.on{background:var(--ac);transform:scale(1.1)}
.ws-keypad{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:14px}
.ws-keypad button{
  min-height:54px;font-size:1.25rem;font-weight:700;border-radius:16px;
  background:var(--bg);border:1px solid var(--line);color:var(--fg);
}
.ws-keypad button.ok-btn{background:var(--ac);border-color:var(--ac);color:var(--bg);font-size:1rem}
.ws-keypad button:active{transform:scale(.96)}
.ws-link-btn{
  background:none;border:0;color:var(--ac);font-size:.86rem;font-weight:600;
  min-height:36px;padding:4px 10px;margin-top:10px;text-decoration:underline;text-underline-offset:3px;
}
.ws-rec-code-box{
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  font-size:1.35rem;font-weight:800;letter-spacing:2px;text-align:center;
  background:var(--bg);border:2px dashed var(--ac);border-radius:14px;
  padding:14px 10px;margin:12px 0;color:var(--fg);user-select:all;
}
.ws-rec-form{text-align:left;margin-top:10px}
.bkp-banner{
  display:none;background:var(--warn-bg);color:var(--warn-fg);border:1px solid var(--warn);
  padding:10px 14px;border-radius:14px;margin-bottom:12px;
  justify-content:space-between;align-items:center;gap:8px;font-size:.86rem;flex-wrap:wrap;
}
.bkp-banner.show{display:flex}
.bkp-banner-btns{display:flex;gap:6px;flex-shrink:0}
.bkp-banner button{min-height:34px;padding:4px 10px;font-size:.82rem;border-radius:9px}
`;
    document.head.appendChild(style);
  }

  function injectUI() {
    if (!document.getElementById('wsPinOverlay')) {
      const div = document.createElement('div');
      div.innerHTML = `
<!-- App Lock Overlay -->
<div id="wsPinOverlay" class="ws-lock-overlay" role="dialog" aria-modal="true" aria-labelledby="wsLockTitle">
  <div class="ws-lock-box">
    <div id="wsLockPinPanel">
      <div class="ws-lock-icon">🔒</div>
      <h2 id="wsLockTitle" class="ws-lock-title">ปลดล็อกสมุดบันทึก</h2>
      <div id="wsLockSub" class="mute">กรอกรหัส PIN 6–8 หลักเพื่อเข้าใช้งาน</div>
      <div id="wsLockDots" class="ws-dots"></div>
      <div id="wsLockMsg" class="bad" style="font-size:.84rem;min-height:20px" role="status"></div>
      <div class="ws-keypad">
        <button type="button" data-wspin="1">1</button>
        <button type="button" data-wspin="2">2</button>
        <button type="button" data-wspin="3">3</button>
        <button type="button" data-wspin="4">4</button>
        <button type="button" data-wspin="5">5</button>
        <button type="button" data-wspin="6">6</button>
        <button type="button" data-wspin="7">7</button>
        <button type="button" data-wspin="8">8</button>
        <button type="button" data-wspin="9">9</button>
        <button type="button" data-wspin="bk" aria-label="ลบ">⌫</button>
        <button type="button" data-wspin="0">0</button>
        <button type="button" data-wspin="ok" class="ok-btn">ตกลง</button>
      </div>
      <button type="button" id="wsBtnForgotPin" class="ws-link-btn" style="display:none">ลืมรหัส PIN? ใช้รหัสกู้คืน</button>
      <div class="mute" style="font-size:.74rem;margin-top:8px">รหัส PIN เก็บเฉพาะในเครื่องนี้แบบเข้ารหัส SHA-256</div>
    </div>

    <div id="wsLockRecPanel" style="display:none">
      <div class="ws-lock-icon">🛟</div>
      <h2 class="ws-lock-title">กู้คืนสิทธิ์ด้วย Recovery Code</h2>
      <div class="mute">กรอกรหัสกู้คืน 12 หลักเพื่อปลดล็อกและตั้งรหัส PIN ใหม่</div>
      <form id="wsRecUnlockForm" class="ws-rec-form">
        <label>รหัสกู้คืน (เช่น XXXX-XXXX-XXXX)
          <input id="wsRecInput" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" required>
        </label>
        <label>ตั้งรหัส PIN ใหม่ (ตัวเลข 6–8 หลัก)
          <input id="wsRecNewPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="ขั้นต่ำ 6 หลัก" required>
        </label>
        <label>ยืนยันรหัส PIN ใหม่
          <input id="wsRecNewPinConfirm" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="กรอกซ้ำอีกครั้ง" required>
        </label>
        <div id="wsRecMsg" class="bad" style="font-size:.84rem;min-height:20px;margin-top:6px" role="status"></div>
        <button type="submit" class="on" style="width:100%;margin-top:8px">ยืนยันกู้คืนและตั้ง PIN ใหม่</button>
      </form>
      <button type="button" id="wsBtnBackToPin" class="ws-link-btn">← กลับไปกรอก PIN</button>
    </div>
  </div>
</div>

<!-- PIN Setup / Change / Disable / Regenerate Recovery Modal -->
<div id="wsPinSetupModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="wsPinSetupTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="wsPinSetupTitle">🔒 ตั้งรหัส PIN ล็อกแอป</h2>
      <button type="button" id="wsClosePinSetup" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="wsPinSetupForm">
      <div id="wsPinCurWrap" style="display:none">
        <label>รหัส PIN เดิม<input id="wsPinCur" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="กรอกรหัสเดิม"></label>
      </div>
      <div id="wsPinNewWrap">
        <label>รหัส PIN ใหม่ (ตัวเลข 6–8 หลัก)<input id="wsPinNew" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="ขั้นต่ำ 6 หลัก"></label>
        <label>ยืนยันรหัส PIN ใหม่<input id="wsPinConfirm" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="กรอกซ้ำอีกครั้ง"></label>
      </div>
      <div id="wsPinSetupMsg" class="mute" style="margin-top:8px" role="status"></div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="wsCancelPinSetup">ยกเลิก</button>
        <button type="submit" id="wsPinSetupSubmit" class="on">บันทึกรหัส PIN</button>
      </div>
    </form>
  </div>
</div>

<!-- One-Time Recovery Code Display Modal -->
<div id="wsRecoveryShowModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="wsRecShowTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="wsRecShowTitle">🛟 รหัสกู้คืนฉุกเฉิน (Recovery Code)</h2>
    </div>
    <div class="callout" style="margin-top:0">
      <b>สำคัญมาก:</b> รหัสนี้จะแสดงเพียงครั้งเดียวและไม่ถูกเก็บเป็นข้อความเปล่าในเครื่อง กรุณาจดหรือคัดลอกเก็บไว้ในที่ปลอดภัยเพื่อใช้ปลดล็อกเมื่อลืมรหัส PIN
    </div>
    <div id="wsRecCodeDisplay" class="ws-rec-code-box">XXXX-XXXX-XXXX</div>
    <div id="wsRecCopyMsg" class="good" style="font-size:.84rem;min-height:20px;text-align:center" role="status"></div>
    <div class="two" style="margin-top:8px">
      <button type="button" id="wsBtnCopyRec">📋 คัดลอกรหัส</button>
      <button type="button" id="wsBtnAckRec" class="on">✅ จดเก็บไว้แล้ว</button>
    </div>
  </div>
</div>`;
      document.body.appendChild(div);
    }
  }

  function renderLockDots() {
    const box = document.getElementById('wsLockDots');
    if (!box) return;
    const total = Math.max(MIN_PIN_LEN, pinBuffer.length);
    let html = '';
    for (let i = 0; i < total; i++) {
      html += `<span class="ws-dot${i < pinBuffer.length ? ' on' : ''}"></span>`;
    }
    box.innerHTML = html;
  }

  function setLockPanelMode(showRecovery) {
    recoveryViewOn = !!showRecovery;
    const pinPanel = document.getElementById('wsLockPinPanel');
    const recPanel = document.getElementById('wsLockRecPanel');
    if (pinPanel) pinPanel.style.display = recoveryViewOn ? 'none' : 'block';
    if (recPanel) recPanel.style.display = recoveryViewOn ? 'block' : 'none';
    if (recoveryViewOn) {
      document.getElementById('wsRecInput').value = '';
      document.getElementById('wsRecNewPin').value = '';
      document.getElementById('wsRecNewPinConfirm').value = '';
      document.getElementById('wsRecMsg').textContent = '';
      setTimeout(() => { try { document.getElementById('wsRecInput').focus(); } catch (e) {} }, 50);
    } else {
      pinBuffer = '';
      renderLockDots();
      const msg = document.getElementById('wsLockMsg');
      if (msg) msg.textContent = '';
    }
  }

  function lockApp() {
    if (!hasPin()) return;
    isLocked = true;
    setLockPanelMode(false);
    const forgotBtn = document.getElementById('wsBtnForgotPin');
    if (forgotBtn) forgotBtn.style.display = hasRecoveryCode() ? 'inline-block' : 'none';
    const ov = document.getElementById('wsPinOverlay');
    if (ov) ov.classList.add('show');
  }

  function unlockApp() {
    isLocked = false;
    recoveryViewOn = false;
    pinBuffer = '';
    failCount = 0;
    const ov = document.getElementById('wsPinOverlay');
    if (ov) ov.classList.remove('show');
  }

  async function tryUnlock() {
    const msg = document.getElementById('wsLockMsg');
    if (Date.now() < lockUntil) {
      const sec = Math.ceil((lockUntil - Date.now()) / 1000);
      if (msg) msg.textContent = `ใส่ผิดหลายครั้ง กรุณารอ ${sec} วินาที`;
      return;
    }
    if (pinBuffer.length < MIN_PIN_LEN) {
      if (msg) msg.textContent = `กรุณากรอกรหัส PIN อย่างน้อย ${MIN_PIN_LEN} หลัก`;
      return;
    }
    const ok = await verifyPin(pinBuffer);
    if (ok) {
      unlockApp();
    } else {
      failCount++;
      pinBuffer = '';
      renderLockDots();
      if (failCount >= 5) {
        lockUntil = Date.now() + 30000;
        failCount = 0;
        if (msg) msg.textContent = 'รหัส PIN ไม่ถูกต้องหลายครั้ง พัก 30 วินาที';
      } else {
        if (msg) msg.textContent = `รหัส PIN ไม่ถูกต้อง (${failCount}/5)`;
      }
    }
  }

  async function submitRecoveryUnlock() {
    const msg = document.getElementById('wsRecMsg');
    if (Date.now() < lockUntil) {
      const sec = Math.ceil((lockUntil - Date.now()) / 1000);
      msg.textContent = `ใส่ผิดหลายครั้ง กรุณารอ ${sec} วินาที`;
      return;
    }
    const codeIn = document.getElementById('wsRecInput').value.trim();
    const newPin = document.getElementById('wsRecNewPin').value.trim();
    const confirmPin = document.getElementById('wsRecNewPinConfirm').value.trim();

    if (!/^\d{6,8}$/.test(newPin)) {
      msg.textContent = 'รหัส PIN ใหม่ต้องเป็นตัวเลข 6–8 หลัก';
      return;
    }
    if (newPin !== confirmPin) {
      msg.textContent = 'รหัส PIN ใหม่ที่ยืนยันไม่ตรงกัน';
      return;
    }
    const ok = await verifyRecoveryCode(codeIn);
    if (!ok) {
      failCount++;
      if (failCount >= 5) {
        lockUntil = Date.now() + 30000;
        failCount = 0;
        msg.textContent = 'รหัสกู้คืนไม่ถูกต้องหลายครั้ง พัก 30 วินาที';
      } else {
        msg.textContent = `รหัสกู้คืนไม่ถูกต้อง (${failCount}/5)`;
      }
      return;
    }
    // ผ่านการยืนยัน -> ตั้ง PIN ใหม่ + หมุนเวียน Recovery Code ชุดใหม่ทันทีเพื่อความปลอดภัย
    await setPinCode(newPin);
    const nextCode = await createAndSaveRecoveryCode();
    unlockApp();
    onRefreshCb();
    onStatusCb('กู้คืนและตั้งรหัส PIN ใหม่แล้ว (สร้างรหัสกู้คืนชุดใหม่ให้แล้ว)', 'good');
    showRecoveryCodeModal(nextCode, '🛟 รหัสกู้คืนชุดใหม่ (ชุดเดิมถูกยกเลิกแล้ว)');
  }

  function showRecoveryCodeModal(code, titleText) {
    lastShownRecCode = code;
    const titleEl = document.getElementById('wsRecShowTitle');
    if (titleEl) titleEl.textContent = titleText || '🛟 รหัสกู้คืนฉุกเฉิน (Recovery Code)';
    const disp = document.getElementById('wsRecCodeDisplay');
    if (disp) disp.textContent = code;
    const cmsg = document.getElementById('wsRecCopyMsg');
    if (cmsg) cmsg.textContent = '';
    const m = document.getElementById('wsRecoveryShowModal');
    if (m) m.classList.add('show');
  }

  function closeRecoveryCodeModal() {
    lastShownRecCode = '';
    const m = document.getElementById('wsRecoveryShowModal');
    if (m) m.classList.remove('show');
  }

  async function copyRecoveryCode() {
    const cmsg = document.getElementById('wsRecCopyMsg');
    if (!lastShownRecCode) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(lastShownRecCode);
        if (cmsg) cmsg.textContent = '✅ คัดลอกรหัสกู้คืนไปยังคลิปบอร์ดแล้ว';
        return;
      }
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = lastShownRecCode;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      if (cmsg) cmsg.textContent = '✅ คัดลอกรหัสกู้คืนแล้ว';
    } catch (e) {
      if (cmsg) cmsg.textContent = 'กรุณาแตะค้างที่รหัสเพื่อคัดลอกด้วยตนเอง';
    }
  }

  function openPinSetupModal(mode) {
    pinModalMode = mode; // 'set' | 'change' | 'disable' | 'regen_rec'
    const titles = {
      set: '🔒 ตั้งรหัส PIN (ขั้นต่ำ 6 หลัก)',
      change: '🔑 เปลี่ยนรหัส PIN',
      disable: '🔓 ปิดการล็อกด้วยรหัส PIN',
      regen_rec: '🛟 สร้างรหัสกู้คืนชุดใหม่'
    };
    const submitLabels = {
      set: 'บันทึกรหัส PIN',
      change: 'เปลี่ยนรหัส PIN',
      disable: 'ยืนยันปิดล็อกแอป',
      regen_rec: 'ยืนยันสร้างรหัสกู้คืนใหม่'
    };
    document.getElementById('wsPinSetupTitle').textContent = titles[mode] || titles.set;
    document.getElementById('wsPinCurWrap').style.display = mode === 'set' ? 'none' : 'block';
    document.getElementById('wsPinNewWrap').style.display = (mode === 'disable' || mode === 'regen_rec') ? 'none' : 'block';
    document.getElementById('wsPinSetupSubmit').textContent = submitLabels[mode] || 'บันทึก';
    document.getElementById('wsPinSetupSubmit').className = mode === 'disable' ? 'danger' : 'on';
    document.getElementById('wsPinCur').value = '';
    document.getElementById('wsPinNew').value = '';
    document.getElementById('wsPinConfirm').value = '';
    document.getElementById('wsPinSetupMsg').textContent = mode === 'regen_rec'
      ? 'การสร้างรหัสกู้คืนใหม่จะยกเลิกรหัสกู้คืนเดิมทันที' : '';
    document.getElementById('wsPinSetupMsg').className = 'mute';
    document.getElementById('wsPinSetupModal').classList.add('show');
    setTimeout(() => {
      try { (mode === 'set' ? document.getElementById('wsPinNew') : document.getElementById('wsPinCur')).focus(); } catch (e) {}
    }, 50);
  }

  function closePinSetupModal() {
    document.getElementById('wsPinSetupModal').classList.remove('show');
    pinModalMode = null;
  }

  async function submitPinSetup(onDone) {
    const msg = document.getElementById('wsPinSetupMsg');
    const cur = document.getElementById('wsPinCur').value.trim();
    const nw = document.getElementById('wsPinNew').value.trim();
    const cf = document.getElementById('wsPinConfirm').value.trim();

    if (pinModalMode !== 'set') {
      if (!(await verifyPin(cur))) {
        msg.textContent = 'รหัส PIN เดิมไม่ถูกต้อง';
        msg.className = 'bad';
        return;
      }
    }
    if (pinModalMode === 'disable') {
      clearPinCode();
      closePinSetupModal();
      if (onDone) onDone('ปิดการล็อกด้วยรหัส PIN และล้างรหัสกู้คืนแล้ว');
      return;
    }
    if (pinModalMode === 'regen_rec') {
      const code = await createAndSaveRecoveryCode();
      closePinSetupModal();
      if (onDone) onDone('สร้างรหัสกู้คืนชุดใหม่แล้ว');
      showRecoveryCodeModal(code, '🛟 รหัสกู้คืนชุดใหม่ของคุณ');
      return;
    }
    if (!/^\d{6,8}$/.test(nw)) {
      msg.textContent = 'รหัส PIN ต้องเป็นตัวเลข 6–8 หลัก';
      msg.className = 'bad';
      return;
    }
    if (nw !== cf) {
      msg.textContent = 'รหัส PIN ยืนยันไม่ตรงกัน';
      msg.className = 'bad';
      return;
    }
    const modeWas = pinModalMode;
    await setPinCode(nw);
    let generatedCode = '';
    if (modeWas === 'set' || !hasRecoveryCode()) {
      generatedCode = await createAndSaveRecoveryCode();
    }
    closePinSetupModal();
    if (onDone) onDone(modeWas === 'change' ? 'เปลี่ยนรหัส PIN เรียบร้อยแล้ว' : 'เปิดใช้งานล็อกแอปด้วยรหัส PIN แล้ว');
    if (generatedCode) {
      showRecoveryCodeModal(generatedCode, '🛟 จดเก็บรหัสกู้คืนฉุกเฉินนี้ไว้');
    }
  }

  // ---------- Settings Card Renderer (for ⚙️ ข้อมูล & Cloud) ----------
  function renderSecurityCard() {
    const lockedOn = hasPin();
    const recOn = hasRecoveryCode();
    const timeout = getPinTimeoutMin();
    const bkp = getBackupStatus();
    const lastTxt = bkp.lastIso
      ? new Date(bkp.lastIso).toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' })
      : 'ยังไม่เคยสำรอง';

    return `<div class="card span-all">
      <h2>🔒 ความปลอดภัย & การจัดเก็บข้อมูล</h2>
      <div class="mini-box" style="margin-bottom:10px">
        <span class="mute">ระบบจัดเก็บข้อมูลในเครื่อง</span>
        <b>💾 ${getStorageModeLabel()}</b>
      </div>
      <div class="two">
        <div class="mini-box">
          <span class="mute">ล็อกแอปด้วย PIN (ขั้นต่ำ 6 หลัก)</span>
          <b class="${lockedOn ? 'good' : 'mute'}">${lockedOn ? '🔒 เปิดใช้งานอยู่' : '🔓 ยังไม่ได้ตั้ง'}</b>
          ${lockedOn ? `<div class="mute" style="font-size:.75rem;margin-top:2px">รหัสกู้คืน: ${recOn ? '<span class="good">พร้อมใช้งาน</span>' : '<span class="warn">ยังไม่ได้สร้าง</span>'}</div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
            ${lockedOn
              ? `<button type="button" id="wsBtnLockNow" class="sm">🔒 ล็อกตอนนี้</button>
                 <button type="button" id="wsBtnChangePin" class="sm">เปลี่ยน PIN</button>
                 <button type="button" id="wsBtnRegenRec" class="sm${recOn ? '' : ' on'}">🛟 ${recOn ? 'สร้างรหัสกู้คืนใหม่' : 'สร้างรหัสกู้คืน'}</button>
                 <button type="button" id="wsBtnDisablePin" class="sm bad">ปิดล็อก</button>`
              : `<button type="button" id="wsBtnSetPin" class="sm on">+ ตั้งรหัส PIN 6 หลัก</button>`}
          </div>
          ${lockedOn ? `<label style="margin-top:8px">ล็อกอัตโนมัติเมื่อสลับหน้าจอ
            <select id="wsPinTimeout">
              <option value="0" ${timeout === 0 ? 'selected' : ''}>เฉพาะตอนเปิดแอปใหม่</option>
              <option value="1" ${timeout === 1 ? 'selected' : ''}>หลังสลับหน้าจอ 1 นาที</option>
              <option value="5" ${timeout === 5 ? 'selected' : ''}>หลังสลับหน้าจอ 5 นาที</option>
              <option value="15" ${timeout === 15 ? 'selected' : ''}>หลังสลับหน้าจอ 15 นาที</option>
            </select>
          </label>` : ''}
        </div>
        <div class="mini-box">
          <span class="mute">แจ้งเตือนสำรองข้อมูล JSON (ปรับแต่งได้)</span>
          <b>${bkp.interval > 0 ? `ทุก ${bkp.interval} วัน` : 'ปิดการแจ้งเตือน'}</b>
          <div class="mute" style="font-size:.76rem;margin-top:2px">สำรองล่าสุด: ${lastTxt}</div>
          <div class="search-row" style="margin-top:8px">
            <input id="wsBkpDays" type="number" inputmode="numeric" min="0" max="365" value="${bkp.interval}" aria-label="จำนวนวันแจ้งเตือนสำรองข้อมูล" placeholder="30">
            <button type="button" id="wsSaveBkpDays" class="sm on">บันทึก</button>
          </div>
          <div class="mute" style="font-size:.72rem;margin-top:4px">* ใส่ 0 เพื่อปิดแจ้งเตือน (แนะนำ 7–30 วัน)</div>
        </div>
      </div>
    </div>`;
  }

  // ---------- Event Binding ----------
  function init(opts = {}) {
    onBackupAction = opts.onBackup || null;
    onRefreshCb = opts.onRefresh || (() => {});
    onStatusCb = opts.onStatus || (() => {});

    injectStyles();
    injectUI();

    if (hasPin()) lockApp();

    document.addEventListener('visibilitychange', () => {
      if (!hasPin()) return;
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (document.visibilityState === 'visible') {
        const min = getPinTimeoutMin();
        if (min > 0 && hiddenAt > 0 && Date.now() - hiddenAt >= min * 60000) {
          lockApp();
        }
      }
    });

    document.addEventListener('keydown', e => {
      if (isLocked) {
        if (recoveryViewOn) return;
        if (/^\d$/.test(e.key) && pinBuffer.length < MAX_PIN_LEN) {
          pinBuffer += e.key; renderLockDots();
        } else if (e.key === 'Backspace') {
          pinBuffer = pinBuffer.slice(0, -1); renderLockDots();
        } else if (e.key === 'Enter') {
          tryUnlock();
        }
        return;
      }
      if (e.key === 'Escape' && document.getElementById('wsPinSetupModal')?.classList.contains('show')) {
        closePinSetupModal();
      }
    });

    document.addEventListener('submit', e => {
      if (e.target.id === 'wsPinSetupForm') {
        e.preventDefault();
        submitPinSetup(msg => { onRefreshCb(); onStatusCb(msg, 'good'); });
      } else if (e.target.id === 'wsRecUnlockForm') {
        e.preventDefault();
        submitRecoveryUnlock();
      }
    });

    document.addEventListener('change', e => {
      if (e.target.id === 'wsPinTimeout') {
        lsSet(LS_PIN_TIMEOUT, e.target.value);
        onStatusCb('บันทึกเวลาล็อกอัตโนมัติแล้ว', 'good');
      }
    });

    document.addEventListener('click', e => {
      if (e.target.id === 'wsPinSetupModal') { closePinSetupModal(); return; }
      const btn = e.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;

      if (d.wspin !== undefined) {
        const v = d.wspin;
        if (v === 'bk') { pinBuffer = pinBuffer.slice(0, -1); renderLockDots(); }
        else if (v === 'ok') { tryUnlock(); }
        else if (pinBuffer.length < MAX_PIN_LEN) { pinBuffer += v; renderLockDots(); }
        return;
      }
      if (btn.id === 'wsBtnForgotPin') { setLockPanelMode(true); return; }
      if (btn.id === 'wsBtnBackToPin') { setLockPanelMode(false); return; }
      if (btn.id === 'wsBtnCopyRec') { copyRecoveryCode(); return; }
      if (btn.id === 'wsBtnAckRec') { closeRecoveryCodeModal(); return; }

      if (btn.id === 'wsClosePinSetup' || btn.id === 'wsCancelPinSetup') { closePinSetupModal(); return; }
      if (btn.id === 'wsBtnSetPin') { openPinSetupModal('set'); return; }
      if (btn.id === 'wsBtnChangePin') { openPinSetupModal('change'); return; }
      if (btn.id === 'wsBtnRegenRec') { openPinSetupModal('regen_rec'); return; }
      if (btn.id === 'wsBtnDisablePin') { openPinSetupModal('disable'); return; }
      if (btn.id === 'wsBtnLockNow') { lockApp(); return; }
      if (btn.id === 'wsSaveBkpDays') {
        const v = setBackupIntervalDays(document.getElementById('wsBkpDays')?.value);
        onRefreshCb();
        onStatusCb(v > 0 ? `ตั้งเตือนสำรองข้อมูลทุก ${v} วันแล้ว` : 'ปิดการแจ้งเตือนสำรองข้อมูลแล้ว', 'good');
        return;
      }
      if (btn.id === 'bkpRemindNow') {
        if (onBackupAction) onBackupAction();
        return;
      }
      if (btn.id === 'bkpRemindSnooze') {
        snoozeBackup(3);
        onStatusCb('เลื่อนแจ้งเตือนสำรองข้อมูลไปอีก 3 วัน');
        return;
      }
    });
  }

  window.WalletStorage = {
    init,
    loadData,
    saveData,
    hasPin,
    hasRecoveryCode,
    lockApp,
    recordBackupDone,
    checkBackupReminder,
    renderSecurityCard,
    getBackupStatus
  };
})();
