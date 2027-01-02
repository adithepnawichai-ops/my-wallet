/* search-crm.js — โมดูลแฟ้มลูกค้าแบบเวชระเบียน รพ. (EMR Chart CRM) & ค้นหารวมทั้งแอป (v2.0)
 * 1. Master Client Chart (cfg.crm.clients): รหัสลูกค้า CL-001 (เหมือนเลข HN), ชื่อ-ชื่อเล่น, วันเกิด/อายุ,
 *    เบอร์โทร, อาชีพ, ครอบครัว, ข้อมูลสำคัญ/ประวัติสุขภาพ (Medical Alert), สถานะลูกค้า
 * 2. Auto-Migration: แปลงชื่อลูกค้าเดิมจาก freelance.js เป็นแฟ้ม CL-XXX และผูก clientId ให้อัตโนมัติ
 * 3. Client Chart Modal: แยกแท็บ ประวัติรวม (Timeline) | กรมธรรม์ (Policies) | เข้าพบ (Visits) + ปุ่มโทร/สร้างรายการทันที
 * 4. Global Search (🔍 / Ctrl+K): ค้นหาพร้อมกันทั้งแฟ้มลูกค้า, รายการเงิน, เคสประกัน, นัดพบ และบันทึกส่วนตัว
 * Zero external dependencies — ทำงานออฟไลน์ 100%
 */
(function () {
  'use strict';

  const STYLE_ID = 'sc-module-styles';
  const DEFAULT_CLIENT_TAGS = [
    { id: 'active', label: 'ลูกค้าปัจจุบัน', cls: 'badge-good' },
    { id: 'vip', label: 'VIP', cls: 'badge-warn' },
    { id: 'prospect', label: 'ผู้มุ่งหวัง', cls: 'badge-ac' },
    { id: 'referral', label: 'แนะนำต่อ', cls: '' }
  ];
  function isGenMode() {
    return !!(B && typeof B.getWorkMode === 'function' && B.getWorkMode() === 'general');
  }
  function getTags() {
    const s = getStore();
    return (Array.isArray(s.tags) && s.tags.length) ? s.tags : DEFAULT_CLIENT_TAGS;
  }
  function findTag(tagId) {
    const list = getTags();
    return list.find(t => t.id === tagId) || list[0] || DEFAULT_CLIENT_TAGS[0];
  }

  let B = null;
  let bound = false;
  let activeChartId = '';
  let chartTab = 'timeline'; // 'timeline' | 'policies' | 'visits'
  let editingClientId = null;
  let armedDelClient = null;

  function safePhone(p) {
    return String(p || '').replace(/[^\d+]/g, '');
  }
  function isIsoDate(s) {
    return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(s || ''));
  }

  function calcAgeAndBday(dobIso) {
    if (!isIsoDate(dobIso)) return null;
    const [y, m, d] = dobIso.split('-').map(Number);
    const td = B.today();
    const [ty, tm, tdDay] = td.split('-').map(Number);
    let age = ty - y;
    if (tm < m || (tm === m && tdDay < d)) age--;
    // Next birthday countdown
    let nextYear = ty;
    if (tm > m || (tm === m && tdDay > d)) nextYear++;
    const dim = new Date(nextYear, m, 0).getDate();
    const nextBday = Date.UTC(nextYear, m - 1, Math.min(d, dim));
    const todayUtc = Date.UTC(ty, tm - 1, tdDay);
    const daysToBday = Math.round((nextBday - todayUtc) / 86400000);
    return { age: Math.max(0, age), daysToBday };
  }

  // ---------- Data Structure & Sanitizer ----------
  function defaultData() {
    return { nextSeq: 1, clients: [], tags: DEFAULT_CLIENT_TAGS.map(t => ({ ...t })) };
  }

  function formatHn(seq) {
    return 'CL-' + String(Math.max(1, Math.floor(+seq || 1))).padStart(3, '0');
  }

  function sanitize(raw) {
    const out = defaultData();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    if (Array.isArray(raw.tags) && raw.tags.length) {
      const tOut = [], tSeen = new Set();
      for (const t of raw.tags) {
        if (!t || typeof t !== 'object') continue;
        const lbl = String(t.label || '').trim();
        if (!lbl) continue;
        const id = String(t.id || '').trim() || (B ? B.genId('tg') : 'tg' + Date.now());
        if (tSeen.has(id)) continue;
        tSeen.add(id);
        const cls = ['badge-good', 'badge-warn', 'badge-ac', 'badge-bad', ''].includes(t.cls) ? t.cls : '';
        tOut.push({ id, label: lbl, cls });
      }
      if (tOut.length) out.tags = tOut;
    }
    const validTagIds = new Set(out.tags.map(t => t.id));
    const fbTagId = out.tags[0]?.id || 'active';
    let maxSeq = Math.max(1, Math.floor(+raw.nextSeq || 1));
    const seen = new Set();
    if (Array.isArray(raw.clients)) {
      for (const r of raw.clients) {
        if (!r || typeof r !== 'object') continue;
        const name = String(r.name || '').trim();
        if (!name) continue;
        const id = String(r.id || '').trim() || (B ? B.genId('cl') : 'cl' + Date.now() + Math.random().toString(36).slice(2, 5));
        if (seen.has(id)) continue;
        seen.add(id);
        let hn = String(r.hn || '').trim();
        const m = /^CL-(\d+)$/i.exec(hn);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num >= maxSeq) maxSeq = num + 1;
          hn = formatHn(num);
        } else {
          hn = formatHn(maxSeq++);
        }
        const tag = validTagIds.has(r.tag) ? r.tag : fbTagId;
        out.clients.push({
          id,
          hn,
          name,
          nickname: String(r.nickname || '').trim(),
          dob: isIsoDate(r.dob) ? r.dob : '',
          phone: String(r.phone || '').trim(),
          job: String(r.job || '').trim(),
          family: String(r.family || '').trim(),
          healthNote: String(r.healthNote || '').trim(),
          tag,
          note: String(r.note ?? '').trim()
        });
      }
    }
    out.nextSeq = maxSeq;
    return out;
  }

  function getStore() {
    const cfg = B.getCfg();
    if (!cfg.crm || typeof cfg.crm !== 'object') cfg.crm = defaultData();
    const s = cfg.crm;
    if (!Array.isArray(s.clients)) s.clients = [];
    if (!Array.isArray(s.tags) || !s.tags.length) s.tags = DEFAULT_CLIENT_TAGS.map(t => ({ ...t }));
    if (!Number.isFinite(+s.nextSeq) || +s.nextSeq < 1) s.nextSeq = s.clients.length + 1;
    return s;
  }

  function commitCfg() {
    B.saveLocal();
    B.scheduleSync('cfg', { action: 'saveConfig', cfg: B.getCfg() });
  }

  // Ensure a client exists in Master Chart by name (or id); creates CL-XXX if new
  function ensureClientByName(nameRaw, phoneRaw = '', silent = true) {
    const name = String(nameRaw || '').trim();
    if (!name) return null;
    const store = getStore();
    const key = name.toLowerCase();
    let found = store.clients.find(c => c.name.toLowerCase() === key);
    if (found) {
      if (phoneRaw && !found.phone) found.phone = String(phoneRaw).trim();
      return found;
    }
    const entry = {
      id: B.genId('cl'),
      hn: formatHn(store.nextSeq++),
      name,
      nickname: '',
      dob: '',
      phone: String(phoneRaw || '').trim(),
      job: '',
      family: '',
      healthNote: '',
      tag: 'active',
      note: ''
    };
    store.clients.push(entry);
    if (!silent) commitCfg();
    return entry;
  }

  // Auto-migrate existing freelance items & appointments into Master Client Chart
  function syncClientsFromFreelance(commitIfChanged = true) {
    const fl = B.getCfg().freelance || {};
    const items = Array.isArray(fl.items) ? fl.items : [];
    const appts = Array.isArray(fl.appointments) ? fl.appointments : [];
    const store = getStore();
    let changed = false;

    for (const it of items) {
      if (it.clientId && store.clients.some(c => c.id === it.clientId)) continue;
      if (it.client && it.client.trim()) {
        const beforeLen = store.clients.length;
        const c = ensureClientByName(it.client, it.phone, true);
        if (c) {
          it.clientId = c.id;
          if (store.clients.length !== beforeLen || !it.clientId) changed = true;
          changed = true;
        }
      }
    }
    for (const ap of appts) {
      if (ap.clientId && store.clients.some(c => c.id === ap.clientId)) continue;
      if (ap.client && ap.client.trim()) {
        const c = ensureClientByName(ap.client, ap.phone, true);
        if (c) {
          ap.clientId = c.id;
          changed = true;
        }
      }
    }
    if (changed && commitIfChanged) commitCfg();
  }

  function findClient(idOrName) {
    const store = getStore();
    if (!idOrName) return null;
    const byId = store.clients.find(c => c.id === idOrName);
    if (byId) return byId;
    const key = String(idOrName).trim().toLowerCase();
    return store.clients.find(c => c.name.toLowerCase() === key || c.hn.toLowerCase() === key) || null;
  }

  function getClientRecords(client) {
    const fl = B.getCfg().freelance || {};
    const key = client.name.toLowerCase();
    const items = (Array.isArray(fl.items) ? fl.items : []).filter(it =>
      (it.clientId && it.clientId === client.id) || String(it.client || '').trim().toLowerCase() === key
    );
    const appts = (Array.isArray(fl.appointments) ? fl.appointments : []).filter(ap =>
      (ap.clientId && ap.clientId === client.id) || String(ap.client || '').trim().toLowerCase() === key
    );
    const notes = (Array.isArray(fl.notes) ? fl.notes : []).filter(nt => {
      const hay = (String(nt.title || '') + ' ' + String(nt.body || '')).toLowerCase();
      return hay.includes(key) || hay.includes(client.hn.toLowerCase()) || (client.nickname && hay.includes(client.nickname.toLowerCase()));
    });
    return { items, appts, notes };
  }

  // ---------- Styles & Modals ----------
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.sc-sec{font-size:.82rem;font-weight:700;color:var(--mute);margin:12px 0 6px;display:flex;justify-content:space-between;align-items:center}
.sc-row{
  display:flex;justify-content:space-between;align-items:center;gap:8px;
  padding:8px 10px;border:1px solid var(--line);border-radius:12px;background:var(--bg);
  margin-bottom:6px;cursor:pointer;width:100%;text-align:left;min-height:44px;color:var(--fg);
}
.sc-row:hover{border-color:var(--ac);background:var(--ac-soft)}
.sc-row-main{min-width:0;flex:1}
.sc-row-main b{display:block;font-size:.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-row-main span{display:block;font-size:.76rem;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-hn{
  display:inline-block;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  font-size:.72rem;font-weight:700;padding:1px 6px;border-radius:6px;
  background:var(--ac-soft);color:var(--ac);margin-right:4px;vertical-align:middle;
}
.sc-alert-med{
  background:var(--bad-bg);color:var(--bad);border:1px solid var(--bad);
  border-radius:12px;padding:8px 10px;font-size:.84rem;margin-bottom:10px;font-weight:600;
}
.sc-tl-item{
  position:relative;padding:9px 10px 9px 14px;border:1px solid var(--line);
  border-left:4px solid var(--ac);border-radius:12px;background:var(--bg);margin-bottom:8px;
}
.sc-tl-item.appt{border-left-color:#8b5cf6}
.sc-tl-item.case{border-left-color:#2563eb}
.sc-tl-item.recv{border-left-color:var(--good)}
.sc-tl-item.note{border-left-color:var(--warn-bar)}
.fl-client-link{
  display:inline;padding:0;margin:0;border:0;background:none;min-height:0;
  color:var(--ac);font:inherit;font-weight:700;text-decoration:underline;
  text-underline-offset:2px;cursor:pointer;
}
.fl-client-link:hover{opacity:.8;background:none;border:0}
`;
    document.head.appendChild(style);
  }

  function injectModals() {
    if (document.getElementById('scSearchModal')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
<!-- Global Search & Client Directory Modal -->
<div id="scSearchModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="scSearchTitle">
  <div class="modal-box" style="max-width:560px">
    <div class="modal-head">
      <h2 id="scSearchTitle">🔍 ค้นหารวม & แฟ้มลูกค้า</h2>
      <div style="display:flex;gap:6px">
        <button type="button" id="scBtnNewClient" class="sm on">+ แฟ้มลูกค้า</button>
        <button type="button" id="scCloseSearch" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
    </div>
    <input id="scSearchInput" type="search" placeholder="พิมพ์รหัส CL-001, ชื่อลูกค้า, หมวดหมู่, เลขกรมธรรม์, โน้ต…" autocomplete="off" aria-label="ค้นหารวมทั้งแอป">
    <div id="scSearchResults" style="margin-top:8px"></div>
  </div>
</div>

<!-- Hospital-Style EMR Client Chart Modal -->
<div id="scClientModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="scClientTitle">
  <div class="modal-box" style="max-width:580px">
    <div class="modal-head">
      <h2 id="scClientTitle">🏥 แฟ้มลูกค้า</h2>
      <div style="display:flex;gap:6px">
        <button type="button" id="scBtnEditClient" class="sm">✏️ แก้ไขแฟ้ม</button>
        <button type="button" id="scCloseClient" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
    </div>
    <div id="scClientBody"></div>
  </div>
</div>

<!-- Create / Edit Client Master Form Modal -->
<div id="scClientFormModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="scCfTitle">
  <div class="modal-box" style="max-width:520px">
    <div class="modal-head">
      <h2 id="scCfTitle">🏥 สร้างแฟ้มลูกค้าใหม่</h2>
      <button type="button" id="scCloseCf" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="scClientForm">
      <div class="two">
        <label>ชื่อ-สกุล *<input id="scCfName" type="text" placeholder="เช่น คุณสมชาย ใจดี" required></label>
        <label>ชื่อเล่น<input id="scCfNick" type="text" placeholder="เช่น พี่ชาย"></label>
      </div>
      <div class="two">
        <label>เบอร์โทร<input id="scCfPhone" type="tel" placeholder="08x-xxx-xxxx"></label>
        <label>วันเกิด (คำนวณอายุ/เตือนวันเกิด)<input id="scCfDob" type="date"></label>
      </div>
      <div class="two">
        <label>สถานะลูกค้า <button type="button" id="scBtnManageTags" class="sm" style="min-height:24px;padding:1px 7px;font-size:.74rem;margin-left:4px">⚙️ แก้ป้าย</button><select id="scCfTag"></select></label>
        <label>อาชีพ / ธุรกิจ<input id="scCfJob" type="text" placeholder="เช่น เจ้าของกิจการ, พยาบาล"></label>
      </div>
      <label>ครอบครัว / ความสัมพันธ์<input id="scCfFamily" type="text" placeholder="เช่น สมรส บุตร 2 คน (อ้างอิงจากคุณ...)"></label>
      <label>⚠️ ข้อมูลสำคัญ / ประวัติสุขภาพ / สิทธิ์เดิม<input id="scCfHealth" type="text" placeholder="เช่น ความดัน, เคยผ่าตัด, มีประกันกลุ่มบริษัท"></label>
      <label>หมายเหตุทั่วไป<input id="scCfNote" type="text" placeholder="ช่วงเวลาที่สะดวกคุย, ความสนใจ"></label>
      <div id="scCfMsg" class="mute" style="margin-top:6px" role="status"></div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="scCancelCf">ยกเลิก</button>
        <button type="submit" class="on">บันทึกแฟ้มลูกค้า</button>
      </div>
      <div id="scCfDelWrap" style="margin-top:10px;display:none">
        <button type="button" id="scBtnDelClient" class="bad" style="width:100%">ลบแฟ้มลูกค้านี้ (ไม่ลบประวัติเงิน/เคสเดิม)</button>
      </div>
    </form>
  </div>
</div>`;
    wrap.innerHTML += `
<!-- Manage Client Tags Modal -->
<div id="scTagModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="scTagTitle">
  <div class="modal-box" style="max-width:440px">
    <div class="modal-head">
      <h2 id="scTagTitle">⚙️ จัดการป้ายสถานะลูกค้า</h2>
      <button type="button" id="scCloseTag" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="scTagForm" style="margin-bottom:10px">
      <div class="two">
        <label>ชื่อป้ายสถานะ *<input id="scTagName" type="text" placeholder="เช่น ลูกค้าองค์กร, รอต่อสัญญา" required></label>
        <label>สีป้าย<select id="scTagCls"><option value="badge-good">เขียว</option><option value="badge-warn">เหลือง</option><option value="badge-ac">สีธีม</option><option value="badge-bad">แดง</option><option value="">เทา</option></select></label>
      </div>
      <p style="margin:8px 0 0"><button type="submit" class="on" style="width:100%">+ เพิ่มป้ายสถานะ</button></p>
    </form>
    <div id="scTagList"></div>
  </div>
</div>`;
    document.body.appendChild(wrap);
  }

  // ---------- Global Search & Directory ----------
  function renderSearchResults(qRaw) {
    const box = document.getElementById('scSearchResults');
    if (!box) return;
    syncClientsFromFreelance(false);
    const store = getStore();
    const q = String(qRaw || '').trim().toLowerCase();

    const enrichedClients = store.clients.map(c => {
      const rec = getClientRecords(c);
      let fyp = 0, lastDate = '';
      for (const it of rec.items) {
        if (it.recordType === 'new' && it.policyStage !== 'lapsed') fyp += (+it.premium || 0);
        const d = it.receivedDate || it.payDate || it.dueDate || '';
        if (d > lastDate) lastDate = d;
      }
      for (const ap of rec.appts) {
        if (ap.date > lastDate) lastDate = ap.date;
      }
      const ab = calcAgeAndBday(c.dob);
      return { c, caseCount: rec.items.length, apptCount: rec.appts.length, fyp, lastDate, ab };
    }).sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.c.hn.localeCompare(b.c.hn));

    const renderClientRow = x => {
      const c = x.c;
      const bdayBadge = (x.ab && x.ab.daysToBday <= 30)
        ? ` · 🎂 ${x.ab.daysToBday === 0 ? 'วันเกิดวันนี้!' : `อีก ${x.ab.daysToBday} วัน`}` : '';
      return `<button type="button" class="sc-row" data-crm-id="${B.esc(c.id)}">
        <div class="sc-row-main">
          <b><span class="sc-hn">${B.esc(c.hn)}</span>${B.esc(c.name)}${c.nickname ? ` (${B.esc(c.nickname)})` : ''}</b>
          <span>${x.caseCount} เคส · ${x.apptCount} นัด${x.ab ? ` · ${x.ab.age} ปี` : ''}${bdayBadge}${c.phone ? ' · 📞 ' + B.esc(c.phone) : ''}</span>
        </div>
        ${x.fyp > 0 ? `<b class="good" style="white-space:nowrap">FYP ${B.fmt(x.fyp)}</b>` : '<span class="mute">เปิดแฟ้ม ›</span>'}
      </button>`;
    };

    if (!q) {
      if (!enrichedClients.length) {
        box.innerHTML = '<div class="mute" style="padding:12px 0;text-align:center">ยังไม่มีแฟ้มลูกค้า — กด <b>+ แฟ้มลูกค้า</b> ด้านบน หรือพิมพ์คำค้นหาเพื่อค้นหารายการเงินและบันทึก</div>';
        return;
      }
      box.innerHTML = `<div class="sc-sec"><span>🏥 แฟ้มลูกค้าทั้งหมด (${enrichedClients.length})</span><span class="mute">แตะเพื่อเปิดเวชระเบียน</span></div>` +
        enrichedClients.slice(0, 20).map(renderClientRow).join('');
      return;
    }

    const fl = B.getCfg().freelance || {};
    const txList = B.getTx ? B.getTx() : [];
    const items = Array.isArray(fl.items) ? fl.items : [];
    const appts = Array.isArray(fl.appointments) ? fl.appointments : [];
    const notes = Array.isArray(fl.notes) ? fl.notes : [];
    const dyEntries = Array.isArray(B.getCfg().diary?.entries) ? B.getCfg().diary.entries : [];

    const mClients = enrichedClients.filter(x => {
      const c = x.c;
      return [c.hn, c.name, c.nickname, c.phone, c.job, c.healthNote, c.note].join(' ').toLowerCase().includes(q);
    }).slice(0, 8);
    const mTx = txList.filter(t => [t.cat, t.note, t.way, t.date, String(t.amt)].join(' ').toLowerCase().includes(q))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 8);
    const mCases = items.filter(it => [it.title, it.client, it.policyNo, it.phone, it.note, String(it.amt), String(it.premium)].join(' ').toLowerCase().includes(q)).slice(0, 8);
    const mAppts = appts.filter(ap => [ap.title, ap.client, ap.phone, ap.location, ap.note, ap.date].join(' ').toLowerCase().includes(q)).slice(0, 8);
    const mNotes = notes.filter(nt => [nt.title, nt.body, nt.date].join(' ').toLowerCase().includes(q)).slice(0, 8);
    const mDiary = dyEntries.filter(en => [en.title, en.body, en.date].join(' ').toLowerCase().includes(q)).slice(0, 8);

    const total = mClients.length + mTx.length + mCases.length + mAppts.length + mNotes.length + mDiary.length;
    if (!total) {
      box.innerHTML = `<div class="mute" style="padding:14px 0;text-align:center">ไม่พบข้อมูลที่ตรงกับ “${B.esc(qRaw)}”</div>`;
      return;
    }

    let out = '';
    if (mClients.length) {
      out += `<div class="sc-sec"><span>🏥 แฟ้มลูกค้า (${mClients.length})</span></div>` + mClients.map(renderClientRow).join('');
    }
    if (mTx.length) {
      out += `<div class="sc-sec"><span>🧾 รายการเงิน (${mTx.length})</span></div>` +
        mTx.map(t => {
          const isInc = B.isIncCat ? B.isIncCat(t.cat) : false;
          return `<button type="button" class="sc-row" data-sc-tx="${B.esc(t.id)}">
            <div class="sc-row-main"><b>${B.esc(t.cat)}</b><span>${B.esc(B.fmtThaiDate(t.date))} · ${B.esc(t.way)}${t.note ? ' · ' + B.esc(t.note) : ''}</span></div>
            <b class="${isInc ? 'good' : 'bad'}" style="white-space:nowrap">${isInc ? '+' : '-'}${B.fmt(t.amt)}</b>
          </button>`;
        }).join('');
    }
    if (mCases.length) {
      out += `<div class="sc-sec"><span>🛡️ เคสประกัน/รายได้ (${mCases.length})</span></div>` +
        mCases.map(it => `<button type="button" class="sc-row" data-sc-case="${B.esc(it.id)}">
          <div class="sc-row-main"><b>${B.esc(it.title)}${it.client ? ' · ' + B.esc(it.client) : ''}</b><span>${B.esc(B.fmtThaiDate(it.dueDate))}${it.policyNo ? ' · #' + B.esc(it.policyNo) : ''}</span></div>
          <b class="${it.status === 'received' ? 'good' : 'warn'}" style="white-space:nowrap">${B.fmt(it.receivedAmt || it.amt)} ฿</b>
        </button>`).join('');
    }
    if (mAppts.length) {
      out += `<div class="sc-sec"><span>🤝 นัดพบลูกค้า (${mAppts.length})</span></div>` +
        mAppts.map(ap => `<button type="button" class="sc-row" data-sc-appt="${B.esc(ap.id)}">
          <div class="sc-row-main"><b>${B.esc(ap.client || ap.title)}</b><span>${B.esc(B.fmtThaiDate(ap.date))}${ap.time ? ' ' + B.esc(ap.time) + ' น.' : ''} · ${B.esc(ap.title)}</span></div>
          <span class="mute">แก้ไข ›</span>
        </button>`).join('');
    }
    if (mNotes.length) {
      out += `<div class="sc-sec"><span>📝 บันทึกส่วนตัว (${mNotes.length})</span></div>` +
        mNotes.map(nt => `<button type="button" class="sc-row" data-sc-note="${B.esc(nt.id)}">
          <div class="sc-row-main"><b>${B.esc(nt.title)}</b><span>${B.esc(B.fmtThaiDate(nt.date))}${nt.body ? ' · ' + B.esc(nt.body) : ''}</span></div>
          <span class="mute">เปิด ›</span>
        </button>`).join('');
    }
    if (mDiary.length) {
      out += `<div class="sc-sec"><span>📖 ไดอารีชีวิต (${mDiary.length})</span></div>` +
        mDiary.map(en => `<button type="button" class="sc-row" data-sc-diary="${B.esc(en.id)}">
          <div class="sc-row-main"><b>${B.esc(en.title)}</b><span>${B.esc(B.fmtThaiDate(en.date))}${en.body ? ' · ' + B.esc(en.body) : ''}</span></div>
          <span class="mute">เปิด ›</span>
        </button>`).join('');
    }
    box.innerHTML = out;
  }

  function openSearchModal() {
    const inp = document.getElementById('scSearchInput');
    if (inp) inp.value = '';
    renderSearchResults('');
    document.getElementById('scSearchModal').classList.add('show');
    setTimeout(() => { try { inp?.focus(); } catch (e) {} }, 50);
  }

  function closeSearchModal() {
    document.getElementById('scSearchModal').classList.remove('show');
  }

  // ---------- Hospital EMR Client Chart Modal ----------
  function renderClientChartBody(client) {
    const { items, appts, notes } = getClientRecords(client);
    const phone = client.phone || items.find(x => x.phone)?.phone || appts.find(x => x.phone)?.phone || '';
    const tel = safePhone(phone);
    const ab = calcAgeAndBday(client.dob);
    const tagInfo = findTag(client.tag);
    const gen = isGenMode();

    let fyp = 0, recv = 0, pend = 0;
    for (const it of items) {
      if (it.policyStage === 'lapsed') continue;
      if (it.recordType === 'new') fyp += (+it.premium || 0);
      if (it.status === 'received') recv += (+it.receivedAmt || +it.amt || 0);
      else pend += (+it.amt || 0);
    }

    const timeline = [];
    for (const ap of appts) {
      timeline.push({
        type: 'appt', date: ap.date, time: ap.time || '', icon: '🤝', cls: 'appt',
        title: ap.title,
        meta: `${B.fmtThaiDate(ap.date)}${ap.time ? ' · ' + ap.time + ' น.' : ''}${ap.location ? ' · 📍 ' + ap.location : ''}`,
        note: ap.note || '',
        badge: ap.status === 'done' ? 'เข้าพบแล้ว' : (ap.status === 'cancelled' ? 'ยกเลิก' : 'รอนัด'),
        id: ap.id
      });
    }
    for (const it of items) {
      const d = it.status === 'received' ? (it.receivedDate || it.payDate || it.dueDate) : it.dueDate;
      const lbl = it.recordType === 'new' ? 'FYP/FYC' : (it.recordType === 'renewal' ? 'RYC' : 'รายได้อื่น');
      timeline.push({
        type: 'case', date: d, time: '', icon: it.recordType === 'renewal' ? '🔁' : '🛡️',
        cls: it.status === 'received' ? 'recv' : 'case',
        title: `${it.title}${it.policyNo ? ' #' + it.policyNo : ''}`,
        meta: `${B.fmtThaiDate(d)} · ${lbl}${it.premium > 0 ? ' · เบี้ย ' + B.fmt(it.premium) : ''} · คอมฯ ${B.fmt(it.receivedAmt || it.amt)} ฿`,
        note: it.note || '',
        badge: it.status === 'received' ? '✅ เข้าบัญชีแล้ว' : (it.policyStage === 'lapsed' ? 'ยกเลิก' : '⏳ รอเข้า'),
        id: it.id
      });
    }
    for (const nt of notes) {
      timeline.push({
        type: 'note', date: nt.date, time: nt.time || '', icon: '📝', cls: 'note',
        title: nt.title,
        meta: `${B.fmtThaiDate(nt.date)}${nt.time ? ' · ' + nt.time + ' น.' : ''}`,
        note: nt.body || '',
        badge: nt.isTodo ? (nt.done ? '☑️ เสร็จแล้ว' : '⬜ รอทำ') : 'บันทึก',
        id: nt.id
      });
    }
    timeline.sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));

    const renderEv = ev => `
      <div class="sc-tl-item ${ev.cls}">
        <div class="row" style="border:0;padding:0;align-items:flex-start">
          <div style="min-width:0;flex:1">
            <div style="font-weight:700">${ev.icon} ${B.esc(ev.title)} <span class="badge">${B.esc(ev.badge)}</span></div>
            <div class="mute" style="font-size:.78rem;margin-top:2px">${B.esc(ev.meta)}</div>
            ${ev.note ? `<div class="mute" style="font-size:.8rem;margin-top:2px">${B.esc(ev.note)}</div>` : ''}
          </div>
          <button type="button" class="sm" data-sc-${ev.type}="${B.esc(ev.id)}" style="min-height:30px;padding:2px 8px;font-size:.78rem">เปิด</button>
        </div>
      </div>`;

    let tabBody = '';
    if (chartTab === 'policies') {
      const polEvs = timeline.filter(e => e.type === 'case');
      tabBody = polEvs.length ? polEvs.map(renderEv).join('') : '<div class="mute">ยังไม่มีกรมธรรม์หรือเคสรายได้สำหรับลูกค้ารายนี้</div>';
    } else if (chartTab === 'visits') {
      const visEvs = timeline.filter(e => e.type === 'appt');
      tabBody = visEvs.length ? visEvs.map(renderEv).join('') : '<div class="mute">ยังไม่มีประวัติการเข้าพบสำหรับลูกค้ารายนี้</div>';
    } else {
      tabBody = timeline.length ? timeline.map(renderEv).join('') : '<div class="mute">ยังไม่มีประวัติสำหรับลูกค้ารายนี้</div>';
    }

    const metaParts = [
      ab ? `อายุ ${ab.age} ปี (${B.fmtThaiDate(client.dob)})` : '',
      client.job ? `💼 ${client.job}` : '',
      client.family ? `👨‍👩‍👧 ${client.family}` : '',
      phone ? `📞 ${phone}` : ''
    ].filter(Boolean);

    document.getElementById('scClientTitle').innerHTML = `<span class="sc-hn">${B.esc(client.hn)}</span>${B.esc(client.name)}${client.nickname ? ` <span class="mute" style="font-weight:400">(${B.esc(client.nickname)})</span>` : ''}`;
    document.getElementById('scClientBody').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <div style="min-width:0;flex:1">
          <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:4px">
            <span class="badge ${tagInfo.cls}">${tagInfo.label}</span>
            ${(ab && ab.daysToBday <= 30) ? `<span class="badge badge-warn">🎂 ${ab.daysToBday === 0 ? 'วันเกิดวันนี้!' : `วันเกิดอีก ${ab.daysToBday} วัน`}</span>` : ''}
          </div>
          <div class="mute" style="font-size:.82rem">${metaParts.length ? B.esc(metaParts.join(' · ')) : 'แตะ “✏️ แก้ไขแฟ้ม” เพื่อเพิ่มวันเกิด อาชีพ หรือประวัติสุขภาพ'}</div>
          ${client.note ? `<div class="mute" style="font-size:.8rem;margin-top:2px">📌 ${B.esc(client.note)}</div>` : ''}
        </div>
        ${tel ? `<a class="fl-btn-link" href="tel:${tel}" style="min-height:34px;padding:4px 12px;border-radius:10px;border:1px solid var(--line);text-decoration:none;color:var(--fg)">📞 โทร</a>` : ''}
      </div>
      ${client.healthNote ? `<div class="sc-alert-med">⚠️ ข้อมูลสำคัญ/สุขภาพ: ${B.esc(client.healthNote)}</div>` : ''}
      <div class="four" style="margin-bottom:10px">
        <div class="mini-box"><span class="mute">${gen ? 'มูลค่างานรวม' : 'FYP รวม'}</span><b>${B.fmt(fyp)}</b></div>
        <div class="mini-box"><span class="mute">${gen ? 'รับเข้าบัญชีแล้ว' : 'คอมฯ เข้าบัญชี'}</span><b class="good">${B.fmt(recv)}</b></div>
        <div class="mini-box"><span class="mute">รอเข้า</span><b class="warn">${B.fmt(pend)}</b></div>
        <div class="mini-box"><span class="mute">${gen ? 'เข้าพบ/งาน' : 'เข้าพบ/กรมธรรม์'}</span><b>${appts.length} / ${items.length}</b></div>
      </div>
      <div class="three" style="margin-bottom:10px">
        <button type="button" class="sm" data-sc-add-appt="${B.esc(client.id)}">+ 🤝 นัดพบ</button>
        <button type="button" class="sm on" data-sc-add-case="${B.esc(client.id)}">${gen ? '+ 💼 งาน/รายได้' : '+ 🛡️ เคส/FYP'}</button>
        <button type="button" class="sm" data-sc-add-note="${B.esc(client.id)}">+ 📝 บันทึก</button>
      </div>
      <div class="subtabs three-col" style="margin-bottom:10px">
        <button type="button" data-sc-ctab="timeline" class="${chartTab === 'timeline' ? 'on' : ''}">🕒 ทั้งหมด (${timeline.length})</button>
        <button type="button" data-sc-ctab="policies" class="${chartTab === 'policies' ? 'on' : ''}">${gen ? '💼 งาน/ออเดอร์' : '🛡️ กรมธรรม์'} (${items.length})</button>
        <button type="button" data-sc-ctab="visits" class="${chartTab === 'visits' ? 'on' : ''}">🤝 เข้าพบ (${appts.length})</button>
      </div>
      ${tabBody}
    `;
  }

  function openClientTimeline(idOrName) {
    if (!idOrName) return;
    closeSearchModal();
    document.getElementById('flDaySheet')?.classList.remove('show');
    syncClientsFromFreelance(false);

    let client = findClient(idOrName);
    if (!client) {
      client = ensureClientByName(idOrName, '', false);
    }
    if (!client) return;
    activeChartId = client.id;
    chartTab = 'timeline';
    renderClientChartBody(client);
    document.getElementById('scClientModal').classList.add('show');
  }

  function closeClientModal() {
    document.getElementById('scClientModal').classList.remove('show');
  }

  // ---------- Create / Edit Client Form Modal ----------
  function openClientFormModal(clientId = null) {
    armedDelClient = null;
    const c = clientId ? findClient(clientId) : null;
    editingClientId = c ? c.id : null;

    document.getElementById('scCfTitle').textContent = c ? `✏️ แก้ไขแฟ้ม [${c.hn}]` : '🏥 สร้างแฟ้มลูกค้าใหม่';
    document.getElementById('scCfName').value = c ? c.name : '';
    document.getElementById('scCfNick').value = c ? (c.nickname || '') : '';
    document.getElementById('scCfPhone').value = c ? (c.phone || '') : '';
    document.getElementById('scCfDob').value = c ? (c.dob || '') : '';
    const tagSel = document.getElementById('scCfTag');
    const curTag = c ? (c.tag || getTags()[0].id) : getTags()[0].id;
    tagSel.innerHTML = getTags().map(t => `<option value="${B.esc(t.id)}" ${t.id === curTag ? 'selected' : ''}>${B.esc(t.label)}</option>`).join('');
    document.getElementById('scCfJob').value = c ? (c.job || '') : '';
    document.getElementById('scCfFamily').value = c ? (c.family || '') : '';
    document.getElementById('scCfHealth').value = c ? (c.healthNote || '') : '';
    document.getElementById('scCfNote').value = c ? (c.note || '') : '';
    document.getElementById('scCfMsg').textContent = '';

    const delWrap = document.getElementById('scCfDelWrap');
    const delBtn = document.getElementById('scBtnDelClient');
    if (delWrap) delWrap.style.display = c ? 'block' : 'none';
    if (delBtn) {
      delBtn.textContent = 'ลบแฟ้มลูกค้านี้ (ไม่ลบประวัติเงิน/เคสเดิม)';
      delBtn.className = 'bad';
    }

    document.getElementById('scClientFormModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('scCfName').focus(); } catch (e) {} }, 50);
  }

  function closeClientFormModal() {
    document.getElementById('scClientFormModal').classList.remove('show');
    editingClientId = null;
    armedDelClient = null;
  }

  function submitClientForm() {
    const name = document.getElementById('scCfName').value.trim();
    const dob = document.getElementById('scCfDob').value;
    const msg = document.getElementById('scCfMsg');
    if (!name) {
      msg.textContent = 'กรุณากรอกชื่อ-สกุลลูกค้า';
      msg.className = 'bad';
      return;
    }
    if (dob && !isIsoDate(dob)) {
      msg.textContent = 'รูปแบบวันเกิดไม่ถูกต้อง';
      msg.className = 'bad';
      return;
    }

    const store = getStore();
    const idx = editingClientId ? store.clients.findIndex(c => c.id === editingClientId) : -1;
    const prev = idx >= 0 ? store.clients[idx] : null;
    const entry = {
      id: prev ? prev.id : B.genId('cl'),
      hn: prev ? prev.hn : formatHn(store.nextSeq++),
      name,
      nickname: document.getElementById('scCfNick').value.trim(),
      dob: dob || '',
      phone: document.getElementById('scCfPhone').value.trim(),
      job: document.getElementById('scCfJob').value.trim(),
      family: document.getElementById('scCfFamily').value.trim(),
      healthNote: document.getElementById('scCfHealth').value.trim(),
      tag: document.getElementById('scCfTag').value,
      note: document.getElementById('scCfNote').value.trim()
    };

    if (idx >= 0) {
      store.clients[idx] = entry;
      // Sync updated name/phone to linked freelance items & appointments
      const fl = B.getCfg().freelance || {};
      (fl.items || []).forEach(it => {
        if (it.clientId === entry.id) {
          it.client = entry.name;
          if (entry.phone && !it.phone) it.phone = entry.phone;
        }
      });
      (fl.appointments || []).forEach(ap => {
        if (ap.clientId === entry.id) {
          ap.client = entry.name;
          if (entry.phone && !ap.phone) ap.phone = entry.phone;
        }
      });
    } else {
      store.clients.push(entry);
    }

    commitCfg();
    closeClientFormModal();
    B.render(1);
    B.status(idx >= 0 ? `อัปเดตแฟ้ม [${entry.hn}] ${entry.name} แล้ว` : `สร้างแฟ้ม [${entry.hn}] ${entry.name} แล้ว`, 'good');
    openClientTimeline(entry.id);
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    if (bound) return;
    bound = true;

    function renderTagModalList() {
      const list = getTags();
      document.getElementById('scTagList').innerHTML = list.map(t => `
        <div class="row">
          <span class="badge ${B.esc(t.cls)}">${B.esc(t.label)}</span>
          ${list.length > 1 ? `<button type="button" class="sm bad" data-sc-deltag="${B.esc(t.id)}">ลบ</button>` : ''}
        </div>
      `).join('');
    }

    document.addEventListener('submit', e => {
      if (e.target.id === 'scClientForm') {
        e.preventDefault();
        submitClientForm();
      } else if (e.target.id === 'scTagForm') {
        e.preventDefault();
        const lbl = document.getElementById('scTagName').value.trim();
        const cls = document.getElementById('scTagCls').value;
        if (!lbl) return;
        const store = getStore();
        const newId = B.genId('tg');
        store.tags.push({ id: newId, label: lbl, cls });
        commitCfg();
        document.getElementById('scTagName').value = '';
        renderTagModalList();
        const tagSel = document.getElementById('scCfTag');
        if (tagSel) tagSel.innerHTML = getTags().map(t => `<option value="${B.esc(t.id)}" ${t.id === newId ? 'selected' : ''}>${B.esc(t.label)}</option>`).join('');
        B.status(`เพิ่มป้ายสถานะ "${lbl}" แล้ว`, 'good');
      }
    });

    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (document.getElementById('wsPinOverlay')?.classList.contains('show')) return;
        e.preventDefault();
        openSearchModal();
        return;
      }
      if (e.key === 'Escape') {
        if (document.getElementById('scTagModal')?.classList.contains('show')) { document.getElementById('scTagModal').classList.remove('show'); return; }
        if (document.getElementById('scClientFormModal')?.classList.contains('show')) { closeClientFormModal(); return; }
        if (document.getElementById('scClientModal')?.classList.contains('show')) { closeClientModal(); return; }
        if (document.getElementById('scSearchModal')?.classList.contains('show')) closeSearchModal();
      }
    });

    document.addEventListener('input', e => {
      if (e.target.id === 'scSearchInput') {
        renderSearchResults(e.target.value);
      }
    });

    document.addEventListener('click', e => {
      if (e.target.id === 'scSearchModal') { closeSearchModal(); return; }
      if (e.target.id === 'scClientModal') { closeClientModal(); return; }
      if (e.target.id === 'scClientFormModal') { closeClientFormModal(); return; }
      if (e.target.id === 'scTagModal') { document.getElementById('scTagModal').classList.remove('show'); return; }

      const btn = e.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;

      if (btn.id === 'btnGlobalSearch' || btn.id === 'flOpenClients') { openSearchModal(); return; }
      if (btn.id === 'scCloseSearch') { closeSearchModal(); return; }
      if (btn.id === 'scCloseClient') { closeClientModal(); return; }
      if (btn.id === 'scBtnNewClient') { closeSearchModal(); openClientFormModal(null); return; }
      if (btn.id === 'scBtnEditClient') { openClientFormModal(activeChartId); return; }
      if (btn.id === 'scCloseCf' || btn.id === 'scCancelCf') { closeClientFormModal(); return; }
      if (btn.id === 'scBtnManageTags') {
        document.getElementById('scTagName').value = '';
        const list = getTags();
        document.getElementById('scTagList').innerHTML = list.map(t => `<div class="row"><span class="badge ${B.esc(t.cls)}">${B.esc(t.label)}</span>${list.length > 1 ? `<button type="button" class="sm bad" data-sc-deltag="${B.esc(t.id)}">ลบ</button>` : ''}</div>`).join('');
        document.getElementById('scTagModal').classList.add('show');
        return;
      }
      if (btn.id === 'scCloseTag') { document.getElementById('scTagModal').classList.remove('show'); return; }
      if (d.scDeltag) {
        const store = getStore();
        if (store.tags.length <= 1) return;
        store.tags = store.tags.filter(t => t.id !== d.scDeltag);
        const fbId = store.tags[0].id;
        store.clients.forEach(c => { if (c.tag === d.scDeltag) c.tag = fbId; });
        commitCfg();
        const list = getTags();
        document.getElementById('scTagList').innerHTML = list.map(t => `<div class="row"><span class="badge ${B.esc(t.cls)}">${B.esc(t.label)}</span>${list.length > 1 ? `<button type="button" class="sm bad" data-sc-deltag="${B.esc(t.id)}">ลบ</button>` : ''}</div>`).join('');
        const tagSel = document.getElementById('scCfTag');
        if (tagSel) tagSel.innerHTML = list.map(t => `<option value="${B.esc(t.id)}">${B.esc(t.label)}</option>`).join('');
        B.status('ลบป้ายสถานะแล้ว');
        return;
      }

      if (btn.id === 'scBtnDelClient' && editingClientId) {
        if (armedDelClient !== editingClientId) {
          armedDelClient = editingClientId;
          btn.textContent = 'ยืนยันลบแฟ้มลูกค้านี้?';
          btn.className = 'danger';
          return;
        }
        const store = getStore();
        store.clients = store.clients.filter(c => c.id !== editingClientId);
        commitCfg();
        closeClientFormModal();
        closeClientModal();
        B.render(1);
        B.status('ลบแฟ้มลูกค้าแล้ว');
        return;
      }

      if (d.crmId) { openClientTimeline(d.crmId); return; }
      if (d.crmClient) { openClientTimeline(d.crmClient); return; }

      if (d.scCtab) {
        chartTab = d.scCtab;
        const c = findClient(activeChartId);
        if (c) renderClientChartBody(c);
        return;
      }

      if (d.scTx) {
        closeSearchModal(); closeClientModal();
        B.openEditTxModal(d.scTx);
        return;
      }
      if (d.scCase) {
        closeSearchModal(); closeClientModal();
        if (window.FreelanceModule?.openEditModal) window.FreelanceModule.openEditModal(d.scCase, '');
        return;
      }
      if (d.scAppt) {
        closeSearchModal(); closeClientModal();
        if (window.FreelanceModule?.openApptModal) window.FreelanceModule.openApptModal(d.scAppt, '');
        return;
      }
      if (d.scNote) {
        closeSearchModal(); closeClientModal();
        if (window.FreelanceModule?.openNoteModal) window.FreelanceModule.openNoteModal(d.scNote, '');
        return;
      }
      if (d.scDiary) {
        closeSearchModal(); closeClientModal();
        if (window.DiaryModule?.openEntryModal) window.DiaryModule.openEntryModal(d.scDiary);
        return;
      }
      if (d.scAddAppt) {
        const c = findClient(d.scAddAppt);
        closeClientModal();
        if (c && window.FreelanceModule?.openApptModal) {
          window.FreelanceModule.openApptModal(null, B.today(), { clientId: c.id, client: c.name, phone: c.phone || '' });
        }
        return;
      }
      if (d.scAddCase) {
        const c = findClient(d.scAddCase);
        closeClientModal();
        if (c && window.FreelanceModule?.openEditModal) {
          window.FreelanceModule.openEditModal(null, B.today(), { clientId: c.id, client: c.name, phone: c.phone || '' });
        }
        return;
      }
      if (d.scAddNote) {
        const c = findClient(d.scAddNote);
        closeClientModal();
        if (c && window.FreelanceModule?.openNoteModal) {
          window.FreelanceModule.openNoteModal(null, B.today(), { title: `[${c.hn}] ${c.name}: ` });
        }
      }
    });
  }

  function init(bridge) {
    B = bridge;
    injectStyles();
    injectModals();
    bindEvents();
    const btn = document.getElementById('btnGlobalSearch');
    if (btn) btn.style.display = 'inline-block';
  }

  window.SearchCRM = {
    init,
    sanitize,
    syncClientsFromFreelance,
    ensureClientByName,
    openSearchModal,
    openClientTimeline,
    openClientFormModal
  };
})();
