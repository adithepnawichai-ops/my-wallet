/* routine.js — โมดูลตารางชีวิตประจำวัน (Daily Routine, Time-Block & Habits) (v1.0)
 * 1. ตารางเวลารายวัน (Time-Block) แบ่งช่วง เช้า / บ่าย / เย็น พร้อมติ๊กทำเสร็จแล้ว
 * 2. เทมเพลตตาราง (วันทำงาน / วันหยุด) กดโหลดใช้ได้ในคลิกเดียว และบันทึกวันปัจจุบันเป็นเทมเพลตได้
 * 3. Unified Today View: ดึงนัดพบลูกค้า (CRM), บันทึก/To-do และกำหนดจ่ายหนี้มารวมแสดงให้อัตโนมัติ
 * 4. เช็กลิสต์นิสัยประจำวัน (Daily Habits) พร้อมนับจำนวนวันต่อเนื่อง (Streak)
 * เก็บข้อมูลใน cfg.routine เพื่อซิงค์ Cloud & สำรอง JSON อัตโนมัติ
 * Zero external dependencies — ทำงานออฟไลน์ 100%
 */
(function () {
  'use strict';

  const STYLE_ID = 'rt-module-styles';
  const PERIODS = [
    { id: 'morning', label: '🌅 ช่วงเช้า', defTime: '08:00' },
    { id: 'afternoon', label: '☀️ ช่วงบ่าย', defTime: '13:00' },
    { id: 'evening', label: '🌙 ช่วงเย็น/ค่ำ', defTime: '19:00' }
  ];

  const DEFAULT_TEMPLATES = {
    work: [
      { id: 'wt1', time: '07:00', title: 'ตื่นนอน · ดื่มน้ำ · เตรียมตัว', period: 'morning' },
      { id: 'wt2', time: '09:00', title: 'เช็กตารางนัด & ติดตามลูกค้า', period: 'morning' },
      { id: 'wt3', time: '13:30', title: 'โฟกัสงานหลัก / พบลูกค้า', period: 'afternoon' },
      { id: 'wt4', time: '18:00', title: 'ออกกำลังกาย / พักผ่อน', period: 'evening' },
      { id: 'wt5', time: '21:00', title: 'จดรายรับ-รายจ่าย & สรุปวัน', period: 'evening' }
    ],
    off: [
      { id: 'ot1', time: '08:30', title: 'ตื่นนอนสบาย ๆ · ทานอาหารเช้า', period: 'morning' },
      { id: 'ot2', time: '10:30', title: 'จัดการธุระส่วนตัว / ครอบครัว', period: 'morning' },
      { id: 'ot3', time: '14:00', title: 'พักผ่อน / อ่านหนังสือ / งานอดิเรก', period: 'afternoon' },
      { id: 'ot4', time: '20:30', title: 'วางแผนสัปดาห์หน้า & ตรวจงบ', period: 'evening' }
    ]
  };

  const DEFAULT_HABITS = [
    { id: 'hb_ex', icon: '🏃', title: 'ออกกำลังกาย 20+ นาที' },
    { id: 'hb_rd', icon: '📚', title: 'อ่านหนังสือ/เรียนรู้' },
    { id: 'hb_cl', icon: '📞', title: 'ทักทาย/ติดตามลูกค้า' }
  ];

  let B = null;
  let bound = false;
  let activeDate = '';
  let editingBlockId = null;
  let armedDel = null;

  function isIsoDate(s) {
    return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(s || ''));
  }
  function isTime(s) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
  }
  function addDaysIso(iso, delta) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + delta));
    return (
      dt.getUTCFullYear() + '-' +
      String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getUTCDate()).padStart(2, '0')
    );
  }
  function inferPeriod(timeStr) {
    if (!isTime(timeStr)) return 'morning';
    const h = Number(timeStr.slice(0, 2));
    if (h < 12) return 'morning';
    if (h < 17) return 'afternoon';
    return 'evening';
  }

  // ---------- Data Structure & Sanitizer ----------
  function defaultData() {
    return {
      templates: {
        work: DEFAULT_TEMPLATES.work.map(x => ({ ...x })),
        off: DEFAULT_TEMPLATES.off.map(x => ({ ...x }))
      },
      days: {},
      habits: DEFAULT_HABITS.map(h => ({ ...h })),
      habitLog: {}
    };
  }

  function sanitizeBlockList(arr) {
    const out = [], seen = new Set();
    if (!Array.isArray(arr)) return out;
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const title = String(r.title || '').trim();
      if (!title) continue;
      const id = String(r.id || '').trim() || (B ? B.genId('rb') : 'rb' + Date.now() + Math.random().toString(36).slice(2, 5));
      if (seen.has(id)) continue;
      seen.add(id);
      const time = isTime(r.time) ? String(r.time) : '';
      const period = PERIODS.some(p => p.id === r.period) ? r.period : inferPeriod(time);
      out.push({ id, time, title, period, done: !!r.done, note: String(r.note ?? '').trim() });
    }
    return out;
  }

  function sanitize(raw) {
    const out = defaultData();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

    if (raw.templates && typeof raw.templates === 'object') {
      if (Array.isArray(raw.templates.work)) out.templates.work = sanitizeBlockList(raw.templates.work);
      if (Array.isArray(raw.templates.off)) out.templates.off = sanitizeBlockList(raw.templates.off);
    }
    if (raw.days && typeof raw.days === 'object' && !Array.isArray(raw.days)) {
      for (const [d, list] of Object.entries(raw.days)) {
        if (!isIsoDate(d)) continue;
        const clean = sanitizeBlockList(list);
        if (clean.length) out.days[d] = clean;
      }
    }
    if (Array.isArray(raw.habits) && raw.habits.length) {
      const hOut = [], seen = new Set();
      for (const h of raw.habits) {
        if (!h || typeof h !== 'object') continue;
        const title = String(h.title || '').trim();
        if (!title) continue;
        const id = String(h.id || '').trim() || (B ? B.genId('hb') : 'hb' + Date.now());
        if (seen.has(id)) continue;
        seen.add(id);
        hOut.push({ id, icon: String(h.icon || '✨').trim() || '✨', title });
      }
      if (hOut.length) out.habits = hOut;
    }
    if (raw.habitLog && typeof raw.habitLog === 'object' && !Array.isArray(raw.habitLog)) {
      for (const [d, arr] of Object.entries(raw.habitLog)) {
        if (!isIsoDate(d) || !Array.isArray(arr)) continue;
        const ids = [...new Set(arr.map(x => String(x || '').trim()).filter(Boolean))];
        if (ids.length) out.habitLog[d] = ids;
      }
    }
    return out;
  }

  function getStore() {
    const cfg = B.getCfg();
    if (!cfg.routine || typeof cfg.routine !== 'object') cfg.routine = defaultData();
    const s = cfg.routine;
    if (!s.templates || typeof s.templates !== 'object') s.templates = defaultData().templates;
    if (!s.days || typeof s.days !== 'object') s.days = {};
    if (!Array.isArray(s.habits)) s.habits = DEFAULT_HABITS.map(h => ({ ...h }));
    if (!s.habitLog || typeof s.habitLog !== 'object') s.habitLog = {};
    return s;
  }

  function commitCfg() {
    B.saveLocal();
    B.scheduleSync('cfg', { action: 'saveConfig', cfg: B.getCfg() });
  }

  function getHabitStreak(habitId, refDate) {
    const log = getStore().habitLog;
    let streak = 0;
    let cur = refDate;
    for (let i = 0; i < 365; i++) {
      if ((log[cur] || []).includes(habitId)) {
        streak++;
        cur = addDaysIso(cur, -1);
      } else {
        break;
      }
    }
    return streak;
  }

  // ---------- Styles & Modals ----------
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.rt-datebar{display:grid;grid-template-columns:44px 1fr 44px auto;gap:6px;align-items:center;margin-bottom:10px}
.rt-datebar button{min-height:40px;padding:4px 10px;font-weight:600}
.rt-datelbl{text-align:center;font-weight:700;font-size:.95rem;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px 6px}
.rt-habit-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:8px;margin-top:8px}
.rt-habit-btn{
  display:flex;flex-direction:column;align-items:flex-start;gap:2px;
  padding:9px 10px;border-radius:12px;border:1px solid var(--line);background:var(--bg);
  text-align:left;min-height:54px;color:var(--fg);
}
.rt-habit-btn.done{border-color:var(--good);background:#dcfce7;color:#14532d}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]) .rt-habit-btn.done{background:#052e16;color:#86efac}}
:root[data-theme=dark] .rt-habit-btn.done{background:#052e16;color:#86efac}
.rt-block{
  display:flex;align-items:flex-start;gap:8px;padding:9px 10px;
  border:1px solid var(--line);border-left:4px solid var(--ac);border-radius:12px;
  background:var(--bg);margin-bottom:6px;
}
.rt-block.done{opacity:.62;border-left-color:var(--good)}
.rt-block.done .rt-btitle{text-decoration:line-through}
.rt-time{
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  font-size:.78rem;font-weight:700;color:var(--ac);min-width:44px;padding-top:2px;
}
.rt-bmain{min-width:0;flex:1}
.rt-btitle{font-weight:600;font-size:.9rem}
.rt-bacts{display:flex;gap:4px;flex-shrink:0}
.rt-bacts button{min-height:32px;padding:2px 8px;font-size:.78rem;border-radius:8px}
.rt-agenda-item{
  display:flex;justify-content:space-between;align-items:center;gap:8px;
  padding:7px 10px;border-radius:10px;background:var(--bg);margin-bottom:5px;font-size:.86rem;
  border-left:3px solid #8b5cf6;
}
.rt-agenda-item.debt{border-left-color:var(--bad)}
.rt-agenda-item.note{border-left-color:var(--warn-bar)}
`;
    document.head.appendChild(style);
  }

  function injectModals() {
    if (document.getElementById('rtBlockModal')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
<!-- Add / Edit Time-Block Modal -->
<div id="rtBlockModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rtBmTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="rtBmTitle">🗓️ เพิ่มกิจกรรมในตารางวัน</h2>
      <button type="button" id="rtCloseBm" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="rtBlockForm">
      <div class="two">
        <label>เวลา (ไม่บังคับ)<input id="rtBmTime" type="time"></label>
        <label>ช่วงเวลา<select id="rtBmPeriod">${PERIODS.map(p => `<option value="${p.id}">${p.label}</option>`).join('')}</select></label>
      </div>
      <label>กิจกรรม / สิ่งที่ต้องทำ *<input id="rtBmName" type="text" placeholder="เช่น โทรหาลูกค้า 3 ราย, ออกกำลังกาย" required></label>
      <label>หมายเหตุ<input id="rtBmNote" type="text" placeholder="รายละเอียดเพิ่มเติม (ไม่บังคับ)"></label>
      <div class="two" style="margin-top:12px">
        <button type="button" id="rtCancelBm">ยกเลิก</button>
        <button type="submit" class="on">บันทึกกิจกรรม</button>
      </div>
    </form>
  </div>
</div>

<!-- Manage Daily Habits Modal -->
<div id="rtHabitModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rtHmTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="rtHmTitle">✨ จัดการนิสัยประจำวัน (Habits)</h2>
      <button type="button" id="rtCloseHm" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="rtHabitForm" style="margin-bottom:12px">
      <div class="two">
        <label>ชื่อกิจวัตร *<input id="rtHmName" type="text" placeholder="เช่น ดื่มน้ำ 2 ลิตร, นั่งสมาธิ" required></label>
        <label>ไอคอน (Emoji)<input id="rtHmIcon" type="text" value="✨" maxlength="4"></label>
      </div>
      <p style="margin:8px 0 0"><button type="submit" class="on" style="width:100%">+ เพิ่มนิสัยประจำวัน</button></p>
    </form>
    <div class="sec-title" style="margin-top:6px">รายการทั้งหมด</div>
    <div id="rtHabitList"></div>
  </div>
</div>`;
    document.body.appendChild(wrap);
  }

  // ---------- Main View Renderer (for 📒 หน้าหลัก -> 🗓️ ตารางชีวิต) ----------
  function renderView() {
    const td = B.today();
    if (!activeDate || !isIsoDate(activeDate)) activeDate = td;
    const store = getStore();
    const blocks = (store.days[activeDate] || []).slice().sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const doneBlocks = blocks.filter(b => b.done).length;
    const pct = blocks.length ? Math.round((doneBlocks / blocks.length) * 100) : 0;

    // Unified Agenda: Appointments + Notes + Debt Alerts (if viewing today)
    const fl = B.getCfg().freelance || {};
    const dayAppts = (fl.appointments || []).filter(a => a.date === activeDate && a.status !== 'cancelled')
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const dayNotes = (fl.notes || []).filter(n => n.date === activeDate)
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const dayDebts = (activeDate === td && typeof B.getDebtSchedule === 'function')
      ? B.getDebtSchedule(td).filter(d => ['late', 'overdue', 'today'].includes(d.statusCode))
      : [];

    const agendaHtml = (dayAppts.length || dayNotes.length || dayDebts.length)
      ? `<div class="card span-all">
          <h2 style="margin:0 0 8px">📌 ดึงอัตโนมัติจากงาน & การเงิน (${dayAppts.length + dayNotes.length + dayDebts.length})</h2>
          ${dayDebts.map(d => `<div class="rt-agenda-item debt"><span>🚨 <b>${B.esc(d.name)}</b> · ${B.esc(d.statusText)}</span><button type="button" class="sm" data-goto="debt">ไปจ่าย</button></div>`).join('')}
          ${dayAppts.map(a => `<div class="rt-agenda-item"><span style="min-width:0;flex:1">🤝 ${a.time ? `<b>${B.esc(a.time)}</b> ` : ''}${B.esc(a.client || a.title)}${a.client ? ' · ' + B.esc(a.title) : ''} <span class="badge">${a.status === 'done' ? 'พบแล้ว' : 'รอนัด'}</span></span><button type="button" class="sm" data-fl-apedit="${B.esc(a.id)}">เปิด</button></div>`).join('')}
          ${dayNotes.map(n => `<div class="rt-agenda-item note"><span style="min-width:0;flex:1">📝 ${n.time ? `<b>${B.esc(n.time)}</b> ` : ''}${B.esc(n.title)} <span class="badge">${n.isTodo ? (n.done ? '☑️ เสร็จ' : '⬜ To-do') : 'บันทึก'}</span></span><button type="button" class="sm" data-fl-ntedit="${B.esc(n.id)}">เปิด</button></div>`).join('')}
        </div>`
      : '';

    // Daily Habits Card
    const doneHabits = store.habitLog[activeDate] || [];
    const habitsHtml = `<div class="card span-all">
      <div class="row" style="border:0;padding:0;margin-bottom:4px">
        <h2 style="margin:0">✨ นิสัยประจำวัน (${doneHabits.length}/${store.habits.length})</h2>
        <button type="button" id="rtBtnManageHabits" class="sm">⚙️ จัดการ</button>
      </div>
      <div class="rt-habit-grid">
        ${store.habits.map(h => {
          const isDone = doneHabits.includes(h.id);
          const streak = getHabitStreak(h.id, activeDate);
          return `<button type="button" class="rt-habit-btn${isDone ? ' done' : ''}" data-rt-habit="${B.esc(h.id)}">
            <span style="font-weight:700;font-size:.86rem">${isDone ? '☑️' : '⬜'} ${B.esc(h.icon)} ${B.esc(h.title)}</span>
            <span class="mute" style="font-size:.72rem">${streak > 0 ? `🔥 ต่อเนื่อง ${streak} วัน` : 'แตะเมื่อทำเสร็จ'}</span>
          </button>`;
        }).join('')}
      </div>
    </div>`;

    // Time-Blocks grouped by Morning / Afternoon / Evening
    const periodsHtml = PERIODS.map(p => {
      const pBlocks = blocks.filter(b => b.period === p.id);
      if (!pBlocks.length) return '';
      return `<div class="sec-title" style="margin:10px 0 6px">${p.label}</div>` +
        pBlocks.map(b => {
          const dk = 'rb:' + b.id;
          return `<div class="rt-block${b.done ? ' done' : ''}">
            <div class="rt-time">${b.time ? B.esc(b.time) : '—'}</div>
            <div class="rt-bmain">
              <div class="rt-btitle">${B.esc(b.title)}</div>
              ${b.note ? `<div class="mute" style="font-size:.78rem">${B.esc(b.note)}</div>` : ''}
            </div>
            <div class="rt-bacts">
              <button type="button" class="${b.done ? '' : 'on'}" data-rt-done="${B.esc(b.id)}">${b.done ? '↩️' : '✓'}</button>
              <button type="button" data-rt-edit="${B.esc(b.id)}">แก้</button>
              <button type="button" class="${armedDel === dk ? 'danger' : ''}" data-rt-del="${B.esc(b.id)}">${armedDel === dk ? 'ยืนยัน' : 'ลบ'}</button>
            </div>
          </div>`;
        }).join('');
    }).join('');

    return `
      <div class="rt-datebar">
        <button type="button" id="rtPrevDay" aria-label="วันก่อนหน้า">◀</button>
        <div class="rt-datelbl">${B.esc(B.fmtThaiDate(activeDate))}${activeDate === td ? ' (วันนี้)' : ''}</div>
        <button type="button" id="rtNextDay" aria-label="วันถัดไป">▶</button>
        <button type="button" id="rtTodayBtn">วันนี้</button>
      </div>
      <div class="grid-cards">
        ${habitsHtml}
        ${agendaHtml}
        <div class="card span-all">
          <div class="row" style="border:0;padding:0;margin-bottom:6px;flex-wrap:wrap">
            <div>
              <h2 style="margin:0">🗓️ ตารางเวลาประจำวัน ${blocks.length ? `(${doneBlocks}/${blocks.length} · ${pct}%)` : ''}</h2>
              <div class="mute">จัดตารางเวลาส่วนตัว หรือโหลดจากเทมเพลตได้ใน 1 คลิก</div>
            </div>
            <button type="button" id="rtBtnAddBlock" class="sm on">+ เพิ่มกิจกรรม</button>
          </div>
          ${blocks.length ? `<div class="bar" style="margin-bottom:8px"><i style="width:${pct}%"></i></div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
            <button type="button" class="sm" data-rt-loadtpl="work">💼 โหลดตารางวันทำงาน</button>
            <button type="button" class="sm" data-rt-loadtpl="off">🌿 โหลดตารางวันหยุด</button>
            ${blocks.length ? `<button type="button" class="sm" data-rt-savetpl="work">💾 บันทึกเป็นวันทำงาน</button><button type="button" class="sm" data-rt-savetpl="off">💾 บันทึกเป็นวันหยุด</button>` : ''}
          </div>
          ${blocks.length ? periodsHtml : '<div class="mute" style="padding:10px 0;text-align:center">ยังไม่มีกิจกรรมในวันนี้ — แตะ <b>+ เพิ่มกิจกรรม</b> หรือกดโหลดเทมเพลตด้านบนได้เลยครับ</div>'}
        </div>
      </div>`;
  }

  // ---------- Modal Helpers ----------
  function openBlockModal(blockId = null) {
    armedDel = null;
    const store = getStore();
    const list = store.days[activeDate] || [];
    const b = blockId ? list.find(x => x.id === blockId) : null;
    editingBlockId = b ? b.id : null;

    document.getElementById('rtBmTitle').textContent = b ? '✏️ แก้ไขกิจกรรม' : '🗓️ เพิ่มกิจกรรมในตารางวัน';
    document.getElementById('rtBmTime').value = b ? (b.time || '') : '';
    document.getElementById('rtBmPeriod').value = b ? b.period : 'morning';
    document.getElementById('rtBmName').value = b ? b.title : '';
    document.getElementById('rtBmNote').value = b ? (b.note || '') : '';
    document.getElementById('rtBlockModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('rtBmName').focus(); } catch (e) {} }, 50);
  }

  function closeBlockModal() {
    document.getElementById('rtBlockModal').classList.remove('show');
    editingBlockId = null;
  }

  function renderHabitModalList() {
    const store = getStore();
    document.getElementById('rtHabitList').innerHTML = store.habits.length
      ? store.habits.map(h => {
          const dk = 'hb:' + h.id;
          return `<div class="row">
            <span><b>${B.esc(h.icon)} ${B.esc(h.title)}</b></span>
            <button type="button" class="sm ${armedDel === dk ? 'danger' : ''}" data-rt-delhabit="${B.esc(h.id)}">${armedDel === dk ? 'ยืนยันลบ' : 'ลบ'}</button>
          </div>`;
        }).join('')
      : '<div class="mute">ยังไม่มีรายการนิสัยประจำวัน</div>';
  }

  function openHabitModal() {
    armedDel = null;
    document.getElementById('rtHmName').value = '';
    document.getElementById('rtHmIcon').value = '✨';
    renderHabitModalList();
    document.getElementById('rtHabitModal').classList.add('show');
  }

  function closeHabitModal() {
    document.getElementById('rtHabitModal').classList.remove('show');
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    if (bound) return;
    bound = true;

    document.addEventListener('change', e => {
      if (e.target.id === 'rtBmTime' && isTime(e.target.value)) {
        document.getElementById('rtBmPeriod').value = inferPeriod(e.target.value);
      }
    });

    document.addEventListener('submit', e => {
      if (e.target.id === 'rtBlockForm') {
        e.preventDefault();
        const title = document.getElementById('rtBmName').value.trim();
        if (!title) return;
        const time = document.getElementById('rtBmTime').value;
        const period = document.getElementById('rtBmPeriod').value;
        const note = document.getElementById('rtBmNote').value.trim();
        const store = getStore();
        store.days[activeDate] = store.days[activeDate] || [];
        const list = store.days[activeDate];
        const idx = editingBlockId ? list.findIndex(x => x.id === editingBlockId) : -1;
        const entry = {
          id: idx >= 0 ? list[idx].id : B.genId('rb'),
          time: isTime(time) ? time : '',
          title,
          period,
          done: idx >= 0 ? !!list[idx].done : false,
          note
        };
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        commitCfg();
        closeBlockModal();
        B.render(1);
        B.status(idx >= 0 ? 'แก้ไขกิจกรรมแล้ว' : 'เพิ่มกิจกรรมในตารางวันแล้ว', 'good');
      } else if (e.target.id === 'rtHabitForm') {
        e.preventDefault();
        const title = document.getElementById('rtHmName').value.trim();
        const icon = document.getElementById('rtHmIcon').value.trim() || '✨';
        if (!title) return;
        getStore().habits.push({ id: B.genId('hb'), icon, title });
        commitCfg();
        document.getElementById('rtHmName').value = '';
        renderHabitModalList();
        B.render(1);
        B.status(`เพิ่มนิสัย "${title}" แล้ว`, 'good');
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (document.getElementById('rtBlockModal')?.classList.contains('show')) closeBlockModal();
        if (document.getElementById('rtHabitModal')?.classList.contains('show')) closeHabitModal();
      }
    });

    document.addEventListener('click', e => {
      if (e.target.id === 'rtBlockModal') { closeBlockModal(); return; }
      if (e.target.id === 'rtHabitModal') { closeHabitModal(); return; }

      const btn = e.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;

      if (btn.id === 'rtPrevDay') { activeDate = addDaysIso(activeDate || B.today(), -1); armedDel = null; B.render(1); return; }
      if (btn.id === 'rtNextDay') { activeDate = addDaysIso(activeDate || B.today(), 1); armedDel = null; B.render(1); return; }
      if (btn.id === 'rtTodayBtn') { activeDate = B.today(); armedDel = null; B.render(1); return; }
      if (btn.id === 'rtBtnAddBlock') { openBlockModal(null); return; }
      if (btn.id === 'rtCloseBm' || btn.id === 'rtCancelBm') { closeBlockModal(); return; }
      if (btn.id === 'rtBtnManageHabits') { openHabitModal(); return; }
      if (btn.id === 'rtCloseHm') { closeHabitModal(); return; }

      if (d.rtHabit) {
        const store = getStore();
        const arr = store.habitLog[activeDate] || [];
        const i = arr.indexOf(d.rtHabit);
        if (i >= 0) arr.splice(i, 1);
        else arr.push(d.rtHabit);
        if (arr.length) store.habitLog[activeDate] = arr;
        else delete store.habitLog[activeDate];
        commitCfg();
        B.render(1);
        return;
      }

      if (d.rtDelhabit) {
        const dk = 'hb:' + d.rtDelhabit;
        if (armedDel !== dk) { armedDel = dk; renderHabitModalList(); return; }
        const store = getStore();
        store.habits = store.habits.filter(h => h.id !== d.rtDelhabit);
        armedDel = null;
        commitCfg();
        renderHabitModalList();
        B.render(1);
        return;
      }

      if (d.rtDone) {
        const list = getStore().days[activeDate] || [];
        const b = list.find(x => x.id === d.rtDone);
        if (b) { b.done = !b.done; commitCfg(); B.render(1); }
        return;
      }

      if (d.rtEdit) { openBlockModal(d.rtEdit); return; }

      if (d.rtDel) {
        const dk = 'rb:' + d.rtDel;
        if (armedDel !== dk) { armedDel = dk; B.render(1); return; }
        const store = getStore();
        store.days[activeDate] = (store.days[activeDate] || []).filter(x => x.id !== d.rtDel);
        if (!store.days[activeDate].length) delete store.days[activeDate];
        armedDel = null;
        commitCfg();
        B.render(1);
        return;
      }

      if (d.rtLoadtpl) {
        const store = getStore();
        const tpl = store.templates?.[d.rtLoadtpl] || [];
        if (!tpl.length) return;
        const existing = store.days[activeDate] || [];
        if (existing.length && !confirm('วันนี้มีกิจกรรมอยู่แล้ว ต้องการเพิ่มรายการจากเทมเพลตลงไปหรือไม่?')) return;
        store.days[activeDate] = [
          ...existing,
          ...tpl.map(x => ({ id: B.genId('rb'), time: x.time || '', title: x.title, period: x.period, done: false, note: x.note || '' }))
        ];
        commitCfg();
        B.render(1);
        B.status(d.rtLoadtpl === 'work' ? 'โหลดตารางวันทำงานแล้ว' : 'โหลดตารางวันหยุดแล้ว', 'good');
        return;
      }

      if (d.rtSavetpl) {
        const store = getStore();
        const cur = store.days[activeDate] || [];
        if (!cur.length) return;
        store.templates[d.rtSavetpl] = cur.map(x => ({ id: B.genId('tp'), time: x.time || '', title: x.title, period: x.period, note: x.note || '' }));
        commitCfg();
        B.status(d.rtSavetpl === 'work' ? 'บันทึกเป็นเทมเพลต “วันทำงาน” แล้ว' : 'บันทึกเป็นเทมเพลต “วันหยุด” แล้ว', 'good');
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

  window.RoutineModule = {
    init,
    sanitize,
    renderView
  };
})();
