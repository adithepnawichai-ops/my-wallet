/* diary.js — โมดูลสมุดไดอารีส่วนตัว & ผู้ช่วยวางแผนชีวิตอัจฉริยะ (v1.0)
 * 1. สมุดไดอารีรายวัน (Daily Diary): บันทึกเรื่องราว, อารมณ์ (Mood), เป้าหมาย และสิ่งที่ต้องทำ
 * 2. Smart Quick-Capture: พิมพ์ประโยคสั้น ๆ แล้วช่วยวิเคราะห์หมวดหมู่, วันที่, เวลา, ยอดเงิน อัตโนมัติ (ออฟไลน์ 100%)
 * 3. Unified Day View: รวมบันทึกไดอารี + รายรับ-รายจ่าย + ตารางชีวิต + งาน/นัดหมายของวันนั้นไว้ในหน้าเดียว
 * 4. Personal Assistant Alerts: แจ้งเตือนล่วงหน้าเชื่อมเข้ากล่อง "สิ่งที่ต้องจัดการวันนี้" บนหน้าหลัก + ส่งออก .ics
 * 5. Monthly Mood & Life Review: สรุปอารมณ์ หมวดชีวิตที่โฟกัส และความคืบหน้าเป้าหมายรายเดือน
 * เก็บข้อมูลใน cfg.diary เพื่อซิงค์ Cloud (Code.gs) & สำรอง JSON อัตโนมัติ
 */
(function () {
  'use strict';

  const STYLE_ID = 'dy-module-styles';
  const NOTIFY_STORE = 'money_dy_notified_v1';
  const COLORS = ['#0f766e', '#2563eb', '#db2777', '#4f46e5', '#16a34a', '#ea580c', '#ca8a04', '#475569'];
  const REMIND_OPTS = [0, 1, 3, 7];

  const MOODS = [
    { id: 'great', icon: '😄', label: 'ดีมาก' },
    { id: 'good', icon: '🙂', label: 'ดี' },
    { id: 'okay', icon: '😐', label: 'เฉย ๆ' },
    { id: 'tired', icon: '😮‍💨', label: 'เหนื่อย' },
    { id: 'stressed', icon: '😣', label: 'เครียด' }
  ];

  const DEFAULT_CATS = [
    { id: 'dc_life', name: 'เรื่องราววันนี้', icon: '📝', color: '#0f766e', keywords: ['วันนี้', 'เล่า', 'รู้สึก', 'บันทึก', 'ไดอารี'] },
    { id: 'dc_goal', name: 'เป้าหมายชีวิต', icon: '🎯', color: '#2563eb', keywords: ['เป้าหมาย', 'ตั้งใจ', 'วางแผน', 'แผน', 'อยาก', 'ฝึก', 'อ่านหนังสือ'] },
    { id: 'dc_health', name: 'สุขภาพ', icon: '❤️', color: '#db2777', keywords: ['สุขภาพ', 'หมอ', 'รพ', 'โรงพยาบาล', 'ตรวจ', 'ยา', 'วิ่ง', 'ออกกำลัง', 'ฟิตเนส', 'นอน'] },
    { id: 'dc_work', name: 'งาน/โปรเจกต์', icon: '💼', color: '#4f46e5', keywords: ['งาน', 'ประชุม', 'ลูกค้า', 'ส่งงาน', 'โปรเจกต์', 'ออฟฟิศ', 'นัด', 'เวร'] },
    { id: 'dc_money', name: 'การเงิน', icon: '💰', color: '#16a34a', keywords: ['เงิน', 'จ่าย', 'ค่า', 'ซื้อ', 'โอน', 'บิล', 'ออม', 'ลงทุน', 'หนี้', 'บาท'] },
    { id: 'dc_fam', name: 'ครอบครัว/ส่วนตัว', icon: '🏠', color: '#ea580c', keywords: ['ครอบครัว', 'แม่', 'พ่อ', 'ลูก', 'แฟน', 'บ้าน', 'เที่ยว', 'วันเกิด'] },
    { id: 'dc_idea', name: 'ไอเดีย/เรียนรู้', icon: '💡', color: '#ca8a04', keywords: ['ไอเดีย', 'คิดออก', 'เรียน', 'คอร์ส', 'สรุป', 'หนังสือ', 'แรงบันดาลใจ'] }
  ];

  let B = null;
  let bound = false;
  let activeDate = '';
  let subMode = 'day'; // 'day' | 'review'
  let filterCatId = 'all';
  let quickDraft = '';
  let editingEntryId = null;
  let editingCatId = null;
  let selectedCatColor = COLORS[0];
  let armedDel = null;

  // ---------- Date Helpers ----------
  function isIsoDate(s) {
    return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(s || ''));
  }
  function isTime(s) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
  }
  function utcMs(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }
  function addDaysIso(iso, delta) {
    const dt = new Date(utcMs(iso) + delta * 86400000);
    return (
      dt.getUTCFullYear() + '-' +
      String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getUTCDate()).padStart(2, '0')
    );
  }
  function daysBetween(fromIso, toIso) {
    return Math.round((utcMs(toIso) - utcMs(fromIso)) / 86400000);
  }
  function genId(prefix) {
    return B ? B.genId(prefix) : prefix + Date.now() + Math.random().toString(36).slice(2, 6);
  }

  // ---------- Data Structure & Sanitizer ----------
  function cloneDefaultCats() {
    return DEFAULT_CATS.map(c => ({ ...c, keywords: [...c.keywords] }));
  }

  function defaultData() {
    return {
      cats: cloneDefaultCats(),
      entries: [],
      moods: {}
    };
  }

  function sanitizeCats(arr) {
    if (!Array.isArray(arr) || !arr.length) return cloneDefaultCats();
    const out = [], seen = new Set();
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const name = String(r.name || '').trim();
      if (!name) continue;
      const id = String(r.id || '').trim() || genId('dc');
      if (seen.has(id)) continue;
      seen.add(id);
      const icon = String(r.icon || '📝').trim() || '📝';
      const color = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? r.color : COLORS[0];
      const keywords = Array.isArray(r.keywords)
        ? [...new Set(r.keywords.map(k => String(k || '').trim()).filter(Boolean))]
        : [];
      out.push({ id, name, icon, color, keywords });
    }
    return out.length ? out : cloneDefaultCats();
  }

  function sanitize(raw) {
    const out = defaultData();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    out.cats = sanitizeCats(raw.cats);
    const validCatIds = new Set(out.cats.map(c => c.id));
    const fbCatId = out.cats[0]?.id || 'dc_life';

    if (Array.isArray(raw.entries)) {
      const seen = new Set();
      for (const r of raw.entries) {
        if (!r || typeof r !== 'object') continue;
        const date = String(r.date || '').trim();
        const title = String(r.title || '').trim();
        if (!isIsoDate(date) || !title) continue;
        const id = String(r.id || '').trim() || genId('dy');
        if (seen.has(id)) continue;
        seen.add(id);
        const time = isTime(r.time) ? String(r.time) : '';
        const catId = validCatIds.has(r.catId) ? r.catId : fbCatId;
        const remindDate = isIsoDate(r.remindDate) ? String(r.remindDate) : '';
        const rDaysNum = Math.floor(+r.remindDays);
        const remindDays = Number.isFinite(rDaysNum) && rDaysNum >= 0 && rDaysNum <= 30 ? rDaysNum : 0;
        const priority = ['normal', 'high'].includes(r.priority) ? r.priority : 'normal';
        out.entries.push({
          id,
          date,
          time,
          catId,
          title,
          body: String(r.body ?? '').trim(),
          isTodo: !!r.isTodo,
          done: !!r.done,
          remindDate,
          remindDays,
          priority
        });
      }
    }

    const validMoods = new Set(MOODS.map(m => m.id));
    if (raw.moods && typeof raw.moods === 'object' && !Array.isArray(raw.moods)) {
      for (const [d, m] of Object.entries(raw.moods)) {
        if (isIsoDate(d) && validMoods.has(m)) out.moods[d] = m;
      }
    }
    return out;
  }

  function getStore() {
    const cfg = B.getCfg();
    if (!cfg.diary || typeof cfg.diary !== 'object') cfg.diary = defaultData();
    const s = cfg.diary;
    if (!Array.isArray(s.cats) || !s.cats.length) s.cats = cloneDefaultCats();
    if (!Array.isArray(s.entries)) s.entries = [];
    if (!s.moods || typeof s.moods !== 'object') s.moods = {};
    return s;
  }

  function findCat(catId) {
    const cats = getStore().cats;
    return cats.find(c => c.id === catId) || cats[0] || DEFAULT_CATS[0];
  }

  function commitCfg() {
    B.saveLocal();
    B.scheduleSync('cfg', { action: 'saveConfig', cfg: B.getCfg() });
  }

  // ---------- Offline Smart Quick-Capture Parser ----------
  function parseQuickText(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return null;
    const td = B.today();
    let date = activeDate && isIsoDate(activeDate) ? activeDate : td;
    let time = '';
    let hasExplicitDate = false;

    // 1. Parse relative Thai dates
    if (text.includes('วันนี้')) { date = td; hasExplicitDate = true; }
    else if (text.includes('พรุ่งนี้')) { date = addDaysIso(td, 1); hasExplicitDate = true; }
    else if (text.includes('มะรืน')) { date = addDaysIso(td, 2); hasExplicitDate = true; }
    else {
      const dowMap = { 'อาทิตย์': 0, 'จันทร์': 1, 'อังคาร': 2, 'พุธ': 3, 'พฤหัส': 4, 'ศุกร์': 5, 'เสาร์': 6 };
      for (const [kw, targetDow] of Object.entries(dowMap)) {
        if (text.includes('วัน' + kw)) {
          const [y, m, d] = td.split('-').map(Number);
          const curDow = new Date(y, m - 1, d).getDay();
          let diff = (targetDow - curDow + 7) % 7;
          if (diff === 0) diff = 7;
          date = addDaysIso(td, diff);
          hasExplicitDate = true;
          break;
        }
      }
      const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (isoMatch && isIsoDate(isoMatch[1])) { date = isoMatch[1]; hasExplicitDate = true; }
    }

    // 2. Parse time (e.g. 10:00, 14.30 น., 9 โมง)
    const tmMatch = text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
    if (tmMatch) {
      time = String(tmMatch[1]).padStart(2, '0') + ':' + tmMatch[2];
    } else {
      const hrMatch = text.match(/(\d{1,2})\s*โมง/);
      if (hrMatch) {
        const h = Math.min(23, Math.max(0, parseInt(hrMatch[1], 10)));
        time = String(h).padStart(2, '0') + ':00';
      }
    }

    // 3. Parse amount for quick financial handoff
    let amt = 0;
    let txKind = 'e';
    const amtMatch = text.match(/(?:^|\s)(\d[\d,]*(?:\.\d{1,2})?)\s*(?:บาท|฿|$)/);
    if (amtMatch) {
      const num = parseFloat(amtMatch[1].replace(/,/g, ''));
      if (Number.isFinite(num) && num > 0 && num < 1e9) {
        // Avoid treating a time like 10.30 or year like 2570 as amount unless accompanied by money words
        const hasMoneyWord = /(ค่า|จ่าย|ซื้อ|โอน|รับ|เงิน|บาท|฿|บิล|กาแฟ|ข้าว|อาหาร|น้ำมัน)/.test(text);
        if (hasMoneyWord) {
          amt = B.round2(num);
          if (/(รับ|เงินเดือน|โบนัส|รายได้|ขายได้)/.test(text)) txKind = 'i';
        }
      }
    }

    // 4. Auto-categorize via category keywords
    const store = getStore();
    const low = text.toLowerCase();
    let bestCat = store.cats[0];
    let bestScore = 0;
    for (const c of store.cats) {
      let sc = 0;
      if (low.includes(c.name.toLowerCase())) sc += 3;
      for (const kw of (c.keywords || [])) {
        if (kw && low.includes(kw.toLowerCase())) sc += 2;
      }
      if (sc > bestScore) { bestScore = sc; bestCat = c; }
    }

    // 5. Detect Todo & Reminder intent
    const isTodo = /(นัด|ต้อง|เตือน|ส่ง|จ่าย|ตรวจ|ซื้อ|เป้าหมาย|ทำ|โทร)/.test(text) || hasExplicitDate || !!time;
    const remindDate = (hasExplicitDate || time || /(เตือน|นัด|ต้อง|จ่าย|ส่ง)/.test(text)) ? date : '';

    return {
      title: text,
      date,
      time,
      cat: bestCat,
      isTodo,
      remindDate,
      amt,
      txKind
    };
  }

  // ---------- Personal Assistant Alerts ----------
  function getAlerts(refToday) {
    const td = refToday || B.today();
    const store = getStore();
    const out = [];
    for (const e of store.entries) {
      if (e.done) continue;
      const targetDate = e.remindDate || (e.isTodo ? e.date : '');
      if (!isIsoDate(targetDate)) continue;
      const diff = daysBetween(td, targetDate);
      const rDays = Number.isFinite(+e.remindDays) ? Math.max(0, +e.remindDays) : 0;
      if (diff <= rDays) {
        const cat = findCat(e.catId);
        const timeTxt = e.time ? ` ${e.time} น.` : '';
        const text = diff < 0
          ? `เลยกำหนด ${-diff} วัน`
          : (diff === 0 ? `วันนี้${timeTxt}!` : `อีก ${diff} วัน${timeTxt}`);
        out.push({
          id: e.id,
          date: targetDate,
          time: e.time || '99:99',
          daysDiff: diff,
          severity: (diff < 0 || e.priority === 'high') ? 'bad' : 'warn',
          icon: cat.icon,
          catName: cat.name,
          title: e.title,
          text,
          entry: e
        });
      }
    }
    return out.sort((a, b) => a.daysDiff - b.daysDiff || a.time.localeCompare(b.time));
  }

  function checkBrowserNotify(force = false) {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
    const td = B.today();
    if (!force && B.lsGet(NOTIFY_STORE, '') === td) return;
    const alerts = getAlerts(td);
    if (!alerts.length) return;
    B.lsSet(NOTIFY_STORE, td);
    const top = alerts[0];
    const title = `📖 แจ้งเตือนไดอารีชีวิต (${alerts.length})`;
    const body = `${top.icon} ${top.title} — ${top.text}`;
    const opts = { body, tag: 'dy-remind-' + td, icon: './icon-512.png' };
    try {
      const swReg = B.getSwReg ? B.getSwReg() : null;
      if (swReg && typeof swReg.showNotification === 'function') {
        swReg.showNotification(title, opts).catch(() => { try { new Notification(title, opts); } catch (e) {} });
      } else {
        new Notification(title, opts);
      }
    } catch (e) {}
  }

  function exportDiaryIcs(ym) {
    const store = getStore();
    const list = store.entries.filter(e => !e.done && ((e.remindDate && e.remindDate.startsWith(ym)) || (e.isTodo && e.date.startsWith(ym))));
    if (!list.length) {
      B.status('ยังไม่มีรายการแจ้งเตือนไดอารีในเดือนนี้ให้ส่งออก', 'warn');
      return;
    }
    const escIcs = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MyWallet PWA//Life Diary//TH',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:ไดอารีวางแผนชีวิต'
    ];
    for (const e of list) {
      const d = e.remindDate || e.date;
      const cat = findCat(e.catId);
      const ds = d.replace(/-/g, '');
      const de = addDaysIso(d, 1).replace(/-/g, '');
      const trig = e.remindDays > 0 ? `-P${e.remindDays}D` : '-PT9H';
      lines.push(
        'BEGIN:VEVENT',
        `UID:dy-${e.id}@mywallet-diary`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART;VALUE=DATE:${ds}`,
        `DTEND;VALUE=DATE:${de}`,
        `SUMMARY:${escIcs(cat.icon + ' ' + e.title)}`,
        `DESCRIPTION:${escIcs('หมวด: ' + cat.name + (e.body ? '\n' + e.body : ''))}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escIcs(e.title)}`,
        `TRIGGER:${trig}`,
        'END:VALARM',
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');
    B.downloadFile(`diary-${ym}.ics`, lines.join('\r\n') + '\r\n', 'text/calendar;charset=utf-8');
    B.status('ส่งออกไฟล์ปฏิทินไดอารี (.ics) แล้ว', 'good');
  }

  // ---------- Styles & Modals ----------
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.dy-quick-box{border:1px solid var(--line);border-left:4px solid var(--ac);border-radius:16px;background:var(--card);padding:12px;margin-bottom:10px}
.dy-preview{margin-top:8px;padding:8px 10px;border-radius:12px;background:var(--bg);font-size:.82rem;display:flex;flex-direction:column;gap:6px}
.dy-mood-bar{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:6px}
.dy-mood-btn{display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 2px;min-height:54px;border-radius:12px;font-size:.72rem;background:var(--bg);border:1px solid var(--line);color:var(--fg)}
.dy-mood-btn span{font-size:1.3rem;line-height:1}
.dy-mood-btn.on{border-color:var(--ac);background:var(--ac-soft);font-weight:700}
.dy-entry{padding:11px 12px;border:1px solid var(--line);border-left:4px solid var(--ac);border-radius:14px;background:var(--card);margin-bottom:8px}
.dy-entry.done{opacity:.65}
.dy-entry.done .dy-etitle{text-decoration:line-through}
.dy-etitle{font-weight:700;font-size:.94rem}
.dy-ebody{font-size:.84rem;color:var(--mute);margin-top:4px;white-space:pre-line;word-break:break-word}
.dy-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.dy-acts button{min-height:32px;padding:3px 10px;font-size:.78rem;border-radius:9px}
.dy-pills{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;margin-bottom:8px;scrollbar-width:none}
.dy-pills::-webkit-scrollbar{display:none}
.dy-pills button{flex:0 0 auto;min-height:32px;padding:4px 10px;font-size:.78rem;border-radius:99px;white-space:nowrap}
.dy-swatch{width:26px;height:26px;min-height:26px;padding:0;border-radius:50%;border:2px solid transparent}
.dy-swatch.on{border-color:var(--fg);transform:scale(1.12)}
`;
    document.head.appendChild(style);
  }

  function injectModals() {
    if (document.getElementById('dyEntryModal')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
<!-- Diary Entry Add / Edit Modal -->
<div id="dyEntryModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="dyEmTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="dyEmTitle">📖 บันทึกไดอารี</h2>
      <button type="button" id="dyCloseEm" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="dyEntryForm">
      <div class="two">
        <label>หมวดชีวิต<select id="dyEmCat"></select></label>
        <div style="display:flex;align-items:flex-end"><button type="button" id="dyOpenCatFromEm" class="sm" style="width:100%;min-height:46px">⚙️ จัดการหมวด</button></div>
      </div>
      <label>หัวข้อ / สิ่งที่บันทึก *<input id="dyEmName" type="text" placeholder="เช่น นัดตรวจสุขภาพ, สรุปไอเดีย, เป้าหมายเดือนนี้" required></label>
      <div class="two">
        <label>วันที่ *<input id="dyEmDate" type="date" required></label>
        <label>เวลา (ไม่บังคับ)<input id="dyEmTime" type="time"></label>
      </div>
      <label>รายละเอียด / ความคิดเพิ่มเติม<textarea id="dyEmBody" rows="3" style="width:100%;font:inherit;font-size:16px;color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px" placeholder="จดรายละเอียดเหมือนสมุดบันทึกส่วนตัว…"></textarea></label>
      <div class="two">
        <label class="check"><input type="checkbox" id="dyEmTodo"><span>ทำเป็น To-do / เป้าหมาย (ติ๊กเสร็จได้)</span></label>
        <label>ระดับความสำคัญ<select id="dyEmPrio"><option value="normal">ปกติ</option><option value="high">🔴 สำคัญมาก</option></select></label>
      </div>
      <div class="two">
        <label>วันแจ้งเตือน (ไม่บังคับ)<input id="dyEmRemindDate" type="date"></label>
        <label>เตือนล่วงหน้า<select id="dyEmRemindDays">${REMIND_OPTS.map(d => `<option value="${d}">${d === 0 ? 'ตรงวัน' : `ล่วงหน้า ${d} วัน`}</option>`).join('')}</select></label>
      </div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="dyCancelEm">ยกเลิก</button>
        <button type="submit" class="on">บันทึกไดอารี</button>
      </div>
    </form>
  </div>
</div>

<!-- Diary Categories Manager Modal -->
<div id="dyCatModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="dyCmTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="dyCmTitle">⚙️ จัดการหมวดชีวิต (Diary)</h2>
      <button type="button" id="dyCloseCm" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="dyCatForm" style="margin-bottom:12px">
      <div class="two">
        <label>ชื่อหมวด *<input id="dyCmName" type="text" placeholder="เช่น การเรียน, สัตว์เลี้ยง, ท่องเที่ยว" required></label>
        <label>ไอคอน (Emoji)<input id="dyCmIcon" type="text" value="📝" maxlength="4"></label>
      </div>
      <label>คำสำคัญสำหรับจัดหมวดอัตโนมัติ (คั่นด้วยลูกน้ำ ,)<input id="dyCmKeywords" type="text" placeholder="เช่น หมา, แมว, อาหารสัตว์, วัคซีน"></label>
      <div style="margin-top:8px">
        <span class="mute" style="font-size:.82rem">สีประจำหมวด</span>
        <div id="dyCmSwatches" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"></div>
      </div>
      <div class="two" style="margin-top:10px">
        <button type="button" id="dyCmReset">ล้างฟอร์ม</button>
        <button type="submit" id="dyCmSubmit" class="on">+ เพิ่มหมวด</button>
      </div>
    </form>
    <div class="sec-title" style="margin-top:6px">หมวดชีวิตทั้งหมด</div>
    <div id="dyCatList"></div>
  </div>
</div>`;
    document.body.appendChild(wrap);
  }

  // ---------- Main View Renderer ----------
  function renderQuickPreviewHtml() {
    const parsed = parseQuickText(quickDraft);
    if (!parsed) return '';
    return `<div class="dy-preview">
      <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
        <span class="badge" style="background:${B.esc(parsed.cat.color)}22;color:${B.esc(parsed.cat.color)};font-weight:700">${B.esc(parsed.cat.icon)} ${B.esc(parsed.cat.name)}</span>
        <span class="badge">📅 ${B.esc(B.fmtThaiDate(parsed.date))}${parsed.time ? ' ' + B.esc(parsed.time) : ''}</span>
        ${parsed.isTodo ? '<span class="badge badge-warn">☑️ To-do</span>' : ''}
        ${parsed.remindDate ? '<span class="badge badge-ac">🔔 ตั้งเตือน</span>' : ''}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" id="dyQuickSave" class="sm on">✨ บันทึกลงไดอารีเลย</button>
        ${parsed.amt > 0 ? `<button type="button" id="dyQuickToTx" class="sm">💸 ส่งลงสมุด${parsed.txKind === 'i' ? 'รายรับ' : 'รายจ่าย'} (${B.fmt(parsed.amt)} ฿)</button>` : ''}
        <button type="button" id="dyQuickEdit" class="sm">แก้ไขรายละเอียด</button>
      </div>
    </div>`;
  }

  function renderReviewView(ym) {
    const store = getStore();
    const mEntries = store.entries.filter(e => e.date.startsWith(ym));
    const mMoods = Object.entries(store.moods).filter(([d]) => d.startsWith(ym));
    const moodCounts = MOODS.map(m => ({ ...m, cnt: mMoods.filter(([, v]) => v === m.id).length }));
    const catCounts = store.cats.map(c => ({ ...c, cnt: mEntries.filter(e => e.catId === c.id).length }))
      .filter(c => c.cnt > 0).sort((a, b) => b.cnt - a.cnt);
    const todos = mEntries.filter(e => e.isTodo);
    const doneTodos = todos.filter(e => e.done).length;

    return `<div class="grid-cards">
      <div class="card">
        <h2>😊 สรุปอารมณ์ประจำเดือน ${B.esc(B.ymToThai(ym))}</h2>
        ${mMoods.length ? `<div class="dy-mood-bar">${moodCounts.map(m => `<div class="dy-mood-btn${m.cnt > 0 ? ' on' : ''}"><span>${m.icon}</span><b>${m.cnt} วัน</b><small class="mute">${m.label}</small></div>`).join('')}</div>` : '<div class="mute">ยังไม่ได้บันทึกอารมณ์ในเดือนนี้</div>'}
      </div>
      <div class="card">
        <h2>🎯 ความคืบหน้าเป้าหมาย & โฟกัสชีวิต</h2>
        <div class="two" style="margin-bottom:8px">
          <div class="mini-box"><span class="mute">บันทึกทั้งหมด</span><b>${mEntries.length} รายการ</b></div>
          <div class="mini-box"><span class="mute">To-do / เป้าหมาย</span><b class="good">${doneTodos}/${todos.length} เสร็จ</b></div>
        </div>
        ${catCounts.length ? catCounts.map(c => {
          const pc = mEntries.length ? Math.round(c.cnt / mEntries.length * 100) : 0;
          return `<div style="margin-bottom:6px"><div class="row" style="border:0;padding:0;font-size:.84rem"><span>${B.esc(c.icon)} ${B.esc(c.name)}</span><b>${c.cnt} (${pc}%)</b></div><div class="bar"><i style="width:${pc}%;background:${B.esc(c.color)}"></i></div></div>`;
        }).join('') : '<div class="mute">ยังไม่มีบันทึกในเดือนนี้</div>'}
      </div>
    </div>`;
  }

  function renderView() {
    const td = B.today();
    if (!activeDate || !isIsoDate(activeDate)) activeDate = td;
    const store = getStore();
    const ym = B.getMonth();

    const modeBar = `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:10px;flex-wrap:wrap">
      <div class="seg-btns">
        <button type="button" data-dy-mode="day" class="${subMode === 'day' ? 'on' : ''}">📖 ไดอารีรายวัน</button>
        <button type="button" data-dy-mode="review" class="${subMode === 'review' ? 'on' : ''}">✨ สรุปเดือนนี้</button>
      </div>
      <div style="display:flex;gap:6px">
        <button type="button" id="dyBtnManageCats" class="sm">⚙️ หมวดชีวิต</button>
        <button type="button" id="dyBtnExportIcs" class="sm">📆 .ics</button>
      </div>
    </div>`;

    if (subMode === 'review') {
      return modeBar + renderReviewView(ym);
    }

    // Smart Quick-Capture Box
    const quickBox = `<div class="dy-quick-box">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <b style="font-size:.9rem">✨ จดด่วนแบบผู้ช่วย (ช่วยจัดหมวด & ตั้งเตือนอัตโนมัติ)</b>
        <button type="button" id="dyBtnNewEntry" class="sm">+ จดละเอียด</button>
      </div>
      <input id="dyQuickInput" type="text" placeholder="พิมพ์เช่น “พรุ่งนี้ 10:00 นัดตรวจสุขภาพ” หรือ “ค่ากาแฟ 85”…" value="${B.esc(quickDraft)}" autocomplete="off">
      <div id="dyQuickPreview">${renderQuickPreviewHtml()}</div>
    </div>`;

    // Date bar + Mood selector
    const curMood = store.moods[activeDate] || '';
    const dateAndMood = `<div class="card" style="padding:12px">
      <div class="rt-datebar" style="margin-bottom:8px">
        <button type="button" id="dyPrevDay" aria-label="วันก่อนหน้า">◀</button>
        <div class="rt-datelbl">${B.esc(B.fmtThaiDate(activeDate))}${activeDate === td ? ' (วันนี้)' : ''}</div>
        <button type="button" id="dyNextDay" aria-label="วันถัดไป">▶</button>
        <button type="button" id="dyTodayBtn">วันนี้</button>
      </div>
      <div class="mute" style="font-size:.78rem">ความรู้สึกวันนี้ (Mood):</div>
      <div class="dy-mood-bar">
        ${MOODS.map(m => `<button type="button" class="dy-mood-btn${curMood === m.id ? ' on' : ''}" data-dy-mood="${m.id}"><span>${m.icon}</span>${m.label}</button>`).join('')}
      </div>
    </div>`;

    // Entries for activeDate
    const dayEntries = store.entries
      .filter(e => e.date === activeDate && (filterCatId === 'all' || e.catId === filterCatId))
      .sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1) || (a.time || '99:99').localeCompare(b.time || '99:99'));

    const catPills = `<div class="dy-pills">
      <button type="button" data-dy-fcat="all" class="${filterCatId === 'all' ? 'on' : ''}">ทั้งหมด</button>
      ${store.cats.map(c => `<button type="button" data-dy-fcat="${B.esc(c.id)}" class="${filterCatId === c.id ? 'on' : ''}">${B.esc(c.icon)} ${B.esc(c.name)}</button>`).join('')}
    </div>`;

    const entriesHtml = dayEntries.length
      ? dayEntries.map(e => {
          const cat = findCat(e.catId);
          const dk = 'dy:' + e.id;
          return `<div class="dy-entry${e.done ? ' done' : ''}" style="border-left-color:${B.esc(cat.color)}">
            <div class="dy-etitle">${e.isTodo ? (e.done ? '☑️ ' : '⬜ ') : `${B.esc(cat.icon)} `}${e.priority === 'high' ? '🔴 ' : ''}${B.esc(e.title)}</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px">
              <span class="badge" style="background:${B.esc(cat.color)}22;color:${B.esc(cat.color)};font-weight:600">${B.esc(cat.icon)} ${B.esc(cat.name)}</span>
              ${e.time ? `<span class="badge">🕒 ${B.esc(e.time)} น.</span>` : ''}
              ${e.remindDate ? `<span class="badge badge-ac">🔔 เตือน ${B.esc(B.fmtThaiDate(e.remindDate))}</span>` : ''}
            </div>
            ${e.body ? `<div class="dy-ebody">${B.esc(e.body)}</div>` : ''}
            <div class="dy-acts">
              ${e.isTodo ? `<button type="button" class="${e.done ? '' : 'on'}" data-dy-done="${B.esc(e.id)}">${e.done ? '↩️ ยังไม่เสร็จ' : '✓ เสร็จแล้ว'}</button>` : ''}
              <button type="button" data-dy-edit="${B.esc(e.id)}">แก้ไข</button>
              <button type="button" class="${armedDel === dk ? 'danger' : ''}" data-dy-del="${B.esc(e.id)}">${armedDel === dk ? 'ยืนยันลบ' : 'ลบ'}</button>
            </div>
          </div>`;
        }).join('')
      : '<div class="card mute" style="text-align:center">ยังไม่มีบันทึกไดอารีในวันนี้ — พิมพ์ในช่องจดด่วนด้านบนได้เลยครับ</div>';

    // Unified Context for activeDate (Money + Work/Appointments)
    const dayTx = (B.getTx ? B.getTx() : []).filter(t => t.date === activeDate);
    const dayIn = dayTx.filter(t => B.isIncCat(t.cat)).reduce((s, t) => s + (+t.amt || 0), 0);
    const dayOut = dayTx.filter(t => !B.isIncCat(t.cat)).reduce((s, t) => s + (+t.amt || 0), 0);
    const fl = B.getCfg().freelance || {};
    const dayAppts = (fl.appointments || []).filter(a => a.date === activeDate && a.status !== 'cancelled');
    const unifiedSummary = (dayTx.length || dayAppts.length)
      ? `<div class="card" style="padding:12px">
          <div class="mute" style="font-size:.8rem;margin-bottom:4px">📌 สรุปกิจกรรมอื่นในวันนี้</div>
          ${dayTx.length ? `<div class="row" style="padding:4px 0"><span>🧾 การเงิน (${dayTx.length} รายการ)</span><span>${dayIn > 0 ? `<b class="good">+${B.fmt(dayIn)}</b> ` : ''}${dayOut > 0 ? `<b class="bad">-${B.fmt(dayOut)}</b>` : ''}</span></div>` : ''}
          ${dayAppts.map(a => `<div class="row" style="padding:4px 0"><span>🤝 ${a.time ? `<b>${B.esc(a.time)}</b> ` : ''}${B.esc(a.client || a.title)}</span><button type="button" class="sm" data-fl-apedit="${B.esc(a.id)}">เปิด</button></div>`).join('')}
        </div>`
      : '';

    return modeBar + quickBox + dateAndMood + catPills + entriesHtml + unifiedSummary;
  }

  // ---------- Modal Helpers ----------
  function syncCatSelect(preferId) {
    const sel = document.getElementById('dyEmCat');
    if (!sel) return;
    const cats = getStore().cats;
    const valid = cats.some(c => c.id === preferId) ? preferId : cats[0].id;
    sel.innerHTML = cats.map(c => `<option value="${B.esc(c.id)}" ${c.id === valid ? 'selected' : ''}>${B.esc(c.icon)} ${B.esc(c.name)}</option>`).join('');
  }

  function openEntryModal(entryId = null, prefill = null) {
    armedDel = null;
    const store = getStore();
    const e = entryId ? store.entries.find(x => x.id === entryId) : null;
    editingEntryId = e ? e.id : null;
    const pf = prefill || {};

    document.getElementById('dyEmTitle').textContent = e ? '✏️ แก้ไขบันทึกไดอารี' : '📖 บันทึกไดอารีใหม่';
    syncCatSelect(e ? e.catId : (pf.catId || store.cats[0].id));
    document.getElementById('dyEmName').value = e ? e.title : (pf.title || '');
    document.getElementById('dyEmDate').value = e ? e.date : (pf.date || activeDate || B.today());
    document.getElementById('dyEmTime').value = e ? (e.time || '') : (pf.time || '');
    document.getElementById('dyEmBody').value = e ? (e.body || '') : (pf.body || '');
    document.getElementById('dyEmTodo').checked = e ? !!e.isTodo : !!pf.isTodo;
    document.getElementById('dyEmPrio').value = e ? (e.priority || 'normal') : (pf.priority || 'normal');
    document.getElementById('dyEmRemindDate').value = e ? (e.remindDate || '') : (pf.remindDate || '');
    document.getElementById('dyEmRemindDays').value = String(e ? (e.remindDays || 0) : 0);

    document.getElementById('dyEntryModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('dyEmName').focus(); } catch (err) {} }, 50);
  }

  function closeEntryModal() {
    document.getElementById('dyEntryModal').classList.remove('show');
    editingEntryId = null;
  }

  function renderCatModalContent() {
    const store = getStore();
    document.getElementById('dyCmSwatches').innerHTML = COLORS.map(hex =>
      `<button type="button" class="dy-swatch${selectedCatColor === hex ? ' on' : ''}" data-dy-color="${hex}" style="background:${hex}" aria-label="${hex}"></button>`
    ).join('');
    document.getElementById('dyCmSubmit').textContent = editingCatId ? 'บันทึกการแก้ไขหมวด' : '+ เพิ่มหมวด';
    document.getElementById('dyCatList').innerHTML = store.cats.map(c => {
      const cnt = store.entries.filter(e => e.catId === c.id).length;
      const dk = 'dc:' + c.id;
      return `<div class="row">
        <div style="min-width:0;flex:1">
          <b>${B.esc(c.icon)} ${B.esc(c.name)}</b> <span class="mute">(${cnt})</span>
          ${c.keywords?.length ? `<div class="mute" style="font-size:.74rem">คำสำคัญ: ${B.esc(c.keywords.join(', '))}</div>` : ''}
        </div>
        <div style="display:flex;gap:4px">
          <button type="button" class="sm" data-dy-catedit="${B.esc(c.id)}">แก้</button>
          ${store.cats.length > 1 ? `<button type="button" class="sm ${armedDel === dk ? 'danger' : ''}" data-dy-catdel="${B.esc(c.id)}">${armedDel === dk ? 'ยืนยันลบ' : 'ลบ'}</button>` : ''}
        </div>
      </div>`;
    }).join('');
  }

  function openCatModal() {
    editingCatId = null;
    armedDel = null;
    selectedCatColor = COLORS[0];
    document.getElementById('dyCmName').value = '';
    document.getElementById('dyCmIcon').value = '📝';
    document.getElementById('dyCmKeywords').value = '';
    renderCatModalContent();
    document.getElementById('dyCatModal').classList.add('show');
  }

  function closeCatModal() {
    document.getElementById('dyCatModal').classList.remove('show');
    editingCatId = null;
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    if (bound) return;
    bound = true;

    document.addEventListener('input', e => {
      if (e.target.id === 'dyQuickInput') {
        quickDraft = e.target.value;
        const box = document.getElementById('dyQuickPreview');
        if (box) box.innerHTML = renderQuickPreviewHtml();
      }
    });

    document.addEventListener('submit', e => {
      if (e.target.id === 'dyEntryForm') {
        e.preventDefault();
        const title = document.getElementById('dyEmName').value.trim();
        const date = document.getElementById('dyEmDate').value;
        if (!title || !isIsoDate(date)) return;
        const store = getStore();
        const idx = editingEntryId ? store.entries.findIndex(x => x.id === editingEntryId) : -1;
        const prev = idx >= 0 ? store.entries[idx] : null;
        const rDate = document.getElementById('dyEmRemindDate').value;
        const entry = {
          id: prev ? prev.id : genId('dy'),
          date,
          time: isTime(document.getElementById('dyEmTime').value) ? document.getElementById('dyEmTime').value : '',
          catId: document.getElementById('dyEmCat').value,
          title,
          body: document.getElementById('dyEmBody').value.trim(),
          isTodo: document.getElementById('dyEmTodo').checked,
          done: prev ? !!prev.done : false,
          remindDate: isIsoDate(rDate) ? rDate : '',
          remindDays: Math.max(0, Math.min(30, Math.floor(+document.getElementById('dyEmRemindDays').value || 0))),
          priority: document.getElementById('dyEmPrio').value === 'high' ? 'high' : 'normal'
        };
        if (idx >= 0) store.entries[idx] = entry;
        else store.entries.push(entry);
        activeDate = entry.date;
        commitCfg();
        closeEntryModal();
        B.render(1);
        B.status(idx >= 0 ? 'แก้ไขบันทึกไดอารีแล้ว' : 'บันทึกไดอารีแล้ว', 'good');
      } else if (e.target.id === 'dyCatForm') {
        e.preventDefault();
        const name = document.getElementById('dyCmName').value.trim();
        if (!name) return;
        const icon = document.getElementById('dyCmIcon').value.trim() || '📝';
        const keywords = document.getElementById('dyCmKeywords').value.split(',').map(x => x.trim()).filter(Boolean);
        const store = getStore();
        let newId = editingCatId;
        if (editingCatId) {
          const c = store.cats.find(x => x.id === editingCatId);
          if (c) { c.name = name; c.icon = icon; c.color = selectedCatColor; c.keywords = keywords; }
        } else {
          newId = genId('dc');
          store.cats.push({ id: newId, name, icon, color: selectedCatColor, keywords });
        }
        editingCatId = null;
        document.getElementById('dyCmName').value = '';
        document.getElementById('dyCmIcon').value = '📝';
        document.getElementById('dyCmKeywords').value = '';
        commitCfg();
        renderCatModalContent();
        syncCatSelect(newId);
        B.render(1);
        B.status('บันทึกหมวดชีวิตแล้ว', 'good');
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (document.getElementById('dyCatModal')?.classList.contains('show')) { closeCatModal(); return; }
        if (document.getElementById('dyEntryModal')?.classList.contains('show')) closeEntryModal();
      }
    });

    document.addEventListener('click', e => {
      if (e.target.id === 'dyEntryModal') { closeEntryModal(); return; }
      if (e.target.id === 'dyCatModal') { closeCatModal(); return; }

      const btn = e.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;

      if (d.dyMode) { subMode = d.dyMode; armedDel = null; B.render(1); return; }
      if (d.dyFcat) { filterCatId = d.dyFcat; B.render(1); return; }
      if (btn.id === 'dyPrevDay') { activeDate = addDaysIso(activeDate || B.today(), -1); armedDel = null; B.render(1); return; }
      if (btn.id === 'dyNextDay') { activeDate = addDaysIso(activeDate || B.today(), 1); armedDel = null; B.render(1); return; }
      if (btn.id === 'dyTodayBtn') { activeDate = B.today(); armedDel = null; B.render(1); return; }
      if (btn.id === 'dyBtnNewEntry') { openEntryModal(null); return; }
      if (btn.id === 'dyCloseEm' || btn.id === 'dyCancelEm') { closeEntryModal(); return; }
      if (btn.id === 'dyBtnManageCats' || btn.id === 'dyOpenCatFromEm') { openCatModal(); return; }
      if (btn.id === 'dyCloseCm') { closeCatModal(); return; }
      if (btn.id === 'dyBtnExportIcs') { exportDiaryIcs(B.getMonth()); return; }

      if (btn.id === 'dyQuickSave') {
        const parsed = parseQuickText(quickDraft);
        if (!parsed) return;
        const store = getStore();
        store.entries.push({
          id: genId('dy'),
          date: parsed.date,
          time: parsed.time,
          catId: parsed.cat.id,
          title: parsed.title,
          body: '',
          isTodo: parsed.isTodo,
          done: false,
          remindDate: parsed.remindDate,
          remindDays: 0,
          priority: 'normal'
        });
        quickDraft = '';
        activeDate = parsed.date;
        commitCfg();
        B.render(1);
        B.status(`บันทึกลงหมวด "${parsed.cat.icon} ${parsed.cat.name}" แล้ว`, 'good');
        return;
      }
      if (btn.id === 'dyQuickToTx') {
        const parsed = parseQuickText(quickDraft);
        if (parsed && B.openQuickAddWith) {
          quickDraft = '';
          B.openQuickAddWith({ kind: parsed.txKind, amt: parsed.amt, note: parsed.title });
        }
        return;
      }
      if (btn.id === 'dyQuickEdit') {
        const parsed = parseQuickText(quickDraft);
        if (parsed) {
          quickDraft = '';
          openEntryModal(null, {
            catId: parsed.cat.id, title: parsed.title, date: parsed.date,
            time: parsed.time, isTodo: parsed.isTodo, remindDate: parsed.remindDate
          });
        }
        return;
      }

      if (d.dyMood) {
        const store = getStore();
        if (store.moods[activeDate] === d.dyMood) delete store.moods[activeDate];
        else store.moods[activeDate] = d.dyMood;
        commitCfg();
        B.render(1);
        return;
      }
      if (d.dyDone) {
        const item = getStore().entries.find(x => x.id === d.dyDone);
        if (item) { item.done = !item.done; commitCfg(); B.render(1); }
        return;
      }
      if (d.dyEdit) { openEntryModal(d.dyEdit); return; }
      if (d.dyDel) {
        const dk = 'dy:' + d.dyDel;
        if (armedDel !== dk) { armedDel = dk; B.render(1); return; }
        const store = getStore();
        store.entries = store.entries.filter(x => x.id !== d.dyDel);
        armedDel = null;
        commitCfg();
        B.render(1);
        B.status('ลบบันทึกไดอารีแล้ว');
        return;
      }

      if (btn.id === 'dyCmReset') {
        editingCatId = null; selectedCatColor = COLORS[0];
        document.getElementById('dyCmName').value = '';
        document.getElementById('dyCmIcon').value = '📝';
        document.getElementById('dyCmKeywords').value = '';
        renderCatModalContent(); return;
      }
      if (d.dyColor) { selectedCatColor = d.dyColor; renderCatModalContent(); return; }
      if (d.dyCatedit) {
        const c = getStore().cats.find(x => x.id === d.dyCatedit);
        if (c) {
          editingCatId = c.id; selectedCatColor = c.color;
          document.getElementById('dyCmName').value = c.name;
          document.getElementById('dyCmIcon').value = c.icon;
          document.getElementById('dyCmKeywords').value = (c.keywords || []).join(', ');
          renderCatModalContent();
        }
        return;
      }
      if (d.dyCatdel) {
        const dk = 'dc:' + d.dyCatdel;
        if (armedDel !== dk) { armedDel = dk; renderCatModalContent(); return; }
        const store = getStore();
        if (store.cats.length <= 1) return;
        store.cats = store.cats.filter(x => x.id !== d.dyCatdel);
        const fbId = store.cats[0].id;
        store.entries.forEach(en => { if (en.catId === d.dyCatdel) en.catId = fbId; });
        armedDel = null; editingCatId = null;
        commitCfg(); renderCatModalContent(); syncCatSelect(fbId); B.render(1);
        B.status('ลบหมวดชีวิตแล้ว (ย้ายบันทึกเดิมไปหมวดเริ่มต้นให้แล้ว)');
      }
    });
  }

  function init(bridge) {
    B = bridge;
    activeDate = B.today();
    injectStyles();
    injectModals();
    bindEvents();
  }

  window.DiaryModule = {
    init,
    sanitize,
    renderView,
    getAlerts,
    checkBrowserNotify,
    openEntryModal
  };
})();
