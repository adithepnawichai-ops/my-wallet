/* freelance.js — โมดูลปฏิทินสมุดจดส่วนตัว + งานสายประกันชีวิต & ฟรีแลนซ์ (v3.0)
 * ครบทั้ง นัดพบลูกค้า (Daily Pipeline), FYP, FYC, RYC, รายได้อื่น, รายได้สะสม YTD, ปฏิทิน, แจ้งเตือน, CSV & .ics
 * ทำงานร่วมกับ index.html ผ่าน window.WalletBridge โดยไม่ต้องแก้โครงสร้างไฟล์หลัก
 * เก็บข้อมูลไว้ใน cfg.freelance เพื่อซิงค์ Cloud & สำรอง JSON อัตโนมัติ (Backward-compatible กับข้อมูลเดิม)
 * Zero external dependencies — รองรับออฟไลน์บน iPhone, iPad, Android, Windows, macOS
 */
(function () {
  'use strict';

  const STYLE_ID = 'fl-module-styles';
  const NOTIFY_STORE = 'money_fl_notified_v2';
  const NOTIFY_PREF = 'money_fl_notify_opt_v1';
  const REMIND_OPTS = [0, 1, 2, 3, 5, 7, 14, 30];
  const APPT_REMIND_OPTS = [0, 1, 2, 3, 5, 7];
  const DOW_TH = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const FYC_RATE_PRESETS = [10, 15, 20, 25, 30, 35, 40];
  const RYC_RATE_PRESETS = [2, 3, 5, 7, 10, 15];
  const PAY_MODES = ['รายปี', 'ราย 6 เดือน', 'ราย 3 เดือน', 'รายเดือน'];

  const RECORD_TYPES = {
    new: { label: 'FYP / FYC', full: 'กรมธรรม์ใหม่ (FYP/FYC)', icon: '🛡️' },
    renewal: { label: 'RYC', full: 'ต่ออายุกรมธรรม์ (RYC)', icon: '🔁' },
    other: { label: 'รายได้อื่น', full: 'โบนัส/บริหาร/อื่น ๆ', icon: '💼' }
  };

  const POLICY_STAGES = {
    quoted: { label: 'เสนอแบบ/รอตัดสินใจ', cls: '' },
    submitted: { label: 'ยื่นใบคำขอ/รออนุมัติ', cls: 'badge-warn' },
    issued: { label: 'อนุมัติ/ออกกรมธรรม์แล้ว', cls: 'badge-good' },
    lapsed: { label: 'ยกเลิก/ไม่ผ่าน/ขาดอายุ', cls: 'badge-bad' }
  };

  const APPT_STAGES = {
    prospect: { label: 'ค้นหา/ติดต่อใหม่', icon: '📇' },
    factfind: { label: 'สำรวจความต้องการ', icon: '📝' },
    present: { label: 'นำเสนอแบบประกัน', icon: '📊' },
    followup: { label: 'ติดตาม/ปิดการขาย', icon: '🤝' },
    service: { label: 'บริการ/เคลม/ปีต่อ', icon: '🛠️' }
  };

  const APPT_STATUS = {
    planned: { label: 'รอนัดหมาย', cls: 'badge-warn' },
    done: { label: 'เข้าพบแล้ว', cls: 'badge-good' },
    cancelled: { label: 'เลื่อน/ยกเลิก', cls: 'badge-bad' }
  };

  const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  const NOTE_COLORS = ['#0f766e', '#2563eb', '#8b5cf6', '#db2777', '#ea580c', '#16a34a', '#ca8a04', '#475569'];
  const WORKSPACE_PRESETS = {
    insurance: {
      label: '🛡️ สายประกัน / นายหน้า',
      features: { appointments: true, commission: true, renewal: true, policyFields: true },
      statuses: ['เสนอแบบ/รอตัดสินใจ', 'ยื่นใบคำขอ/รออนุมัติ', 'อนุมัติ/ออกกรมธรรม์แล้ว'],
      fields: []
    },
    sales: {
      label: '📦 ขายของ / ฟรีแลนซ์ / บริการ',
      features: { appointments: true, commission: false, renewal: false, policyFields: false },
      statuses: ['รับออเดอร์/เริ่มงาน', 'กำลังดำเนินการ', 'ส่งมอบแล้ว'],
      fields: [
        { id: 'f_ch', label: 'ช่องทางขาย/ที่มา', type: 'select', options: ['หน้าร้าน', 'LINE/FB', 'Shopee/Lazada', 'TikTok', 'แนะนำต่อ'] },
        { id: 'f_ref', label: 'เลขพัสดุ/อ้างอิง', type: 'text', options: [] }
      ]
    },
    regular: {
      label: '🏢 งานประจำ / เวร / รายได้ประจำ',
      features: { appointments: false, commission: false, renewal: false, policyFields: false },
      statuses: ['รอดำเนินการ', 'กำลังทำ', 'เสร็จแล้ว'],
      fields: [
        { id: 'f_shift', label: 'ประเภทกะ/งาน', type: 'select', options: ['งานปกติ', 'เวรเช้า', 'เวรบ่าย', 'เวรดึก', 'OT'] },
        { id: 'f_dept', label: 'แผนก/สถานที่', type: 'text', options: [] }
      ]
    }
  };

  const DEFAULT_WORKSPACES = [
    {
      id: 'ws_ins', name: 'งานประกัน', icon: '🛡️', color: '#0f766e', preset: 'insurance',
      features: { appointments: true, commission: true, renewal: true, policyFields: true },
      statuses: ['เสนอแบบ/รอตัดสินใจ', 'ยื่นใบคำขอ/รออนุมัติ', 'อนุมัติ/ออกกรมธรรม์แล้ว'],
      fields: []
    },
    {
      id: 'ws_job', name: 'งานประจำ', icon: '🏢', color: '#2563eb', preset: 'regular',
      features: { appointments: false, commission: false, renewal: false, policyFields: false },
      statuses: ['รอดำเนินการ', 'กำลังทำ', 'เสร็จแล้ว'],
      fields: [
        { id: 'f_shift', label: 'ประเภทกะ/งาน', type: 'select', options: ['งานปกติ', 'เวรเช้า', 'เวรบ่าย', 'เวรดึก', 'OT'] },
        { id: 'f_dept', label: 'แผนก/สถานที่', type: 'text', options: [] }
      ]
    },
    {
      id: 'ws_shop', name: 'ขายของ/ฟรีแลนซ์', icon: '📦', color: '#ea580c', preset: 'sales',
      features: { appointments: true, commission: false, renewal: false, policyFields: false },
      statuses: ['รับออเดอร์/เริ่มงาน', 'กำลังดำเนินการ', 'ส่งมอบแล้ว'],
      fields: [
        { id: 'f_ch', label: 'ช่องทางขาย/ที่มา', type: 'select', options: ['หน้าร้าน', 'LINE/FB', 'Shopee/Lazada', 'TikTok', 'แนะนำต่อ'] },
        { id: 'f_ref', label: 'เลขพัสดุ/อ้างอิง', type: 'text', options: [] }
      ]
    }
  ];

  const DEFAULT_WORK_CATS = [
    { id: 'wc_proj', name: 'งาน/โปรเจกต์', icon: '💼', color: '#2563eb', useComm: false },
    { id: 'wc_ret', name: 'รายได้ประจำ/สัญญา', icon: '🔁', color: '#16a34a', useComm: false },
    { id: 'wc_sale', name: 'ขายสินค้า/คอมมิชชัน', icon: '📦', color: '#0f766e', useComm: true },
    { id: 'wc_other', name: 'รายได้อื่น ๆ', icon: '✨', color: '#ca8a04', useComm: false }
  ];
  function isGeneralMode() {
    return !!(B && typeof B.getWorkMode === 'function' && B.getWorkMode() === 'general');
  }
  const DEFAULT_NOTE_CATS = [
    { id: 'nc_gen', name: 'บันทึกทั่วไป', icon: '📝', color: '#0f766e' },
    { id: 'nc_todo', name: 'สิ่งที่ต้องทำ', icon: '✅', color: '#2563eb' },
    { id: 'nc_idea', name: 'ไอเดีย/แรงบันดาลใจ', icon: '💡', color: '#ca8a04' },
    { id: 'nc_life', name: 'ครอบครัว/ส่วนตัว', icon: '🏠', color: '#db2777' }
  ];

  let B = null; // WalletBridge
  let bound = false;
  let injected = false;

  // UI states (module-scoped)
  let activeWsTab = 'cal';       // 'cal' | workspace.id
  let wsSubTab = 'cases';        // 'cases' | 'appt' | 'ytd'
  let viewMode = 'cal';          // legacy compat
  let calMode = 'all';           // 'all' | 'note' | workspace.id           // 'all' | 'appt' | 'new' | 'renewal' | 'pay'
  let caseTypeFilter = 'all';    // 'all' | 'new' | 'renewal' | 'other'
  let caseStatusFilter = 'all';  // 'all' | 'pending' | 'received' | 'overdue' | 'lapsed'
  let caseScope = 'month';       // 'month' | 'year' | 'all'
  let caseSearchQ = '';
  let apptStatusFilter = 'all';  // 'all' | 'planned' | 'done' | 'cancelled'
  let apptStageFilter = 'all';   // 'all' | stage key
  let apptScope = 'month';       // 'today' | 'week' | 'month' | 'all'
  let apptSearchQ = '';
  let selectedDay = '';          // 'YYYY-MM-DD'
  let armedDelKey = null;        // 'item:<id>' | 'appt:<id>'

  // Modal states
  let editingId = null;
  let editClientId = '';
  let editApptClientId = '';
  let editRecordType = 'new';
  let editFromApptId = null;
  let editingApptId = null;
  let editingApptWsId = 'ws_ins';
  let recvId = null;
  let revertId = null;
  let editingNoteId = null;
  let editingCatId = null;
  let selectedCatColor = NOTE_COLORS[0];
  let editingWorkCatId = null;
  let selectedWcColor = NOTE_COLORS[1];
  let editingWsId = null;
  let selectedWsColor = NOTE_COLORS[0];
  let wsDraftFields = [];

  // ---------- Pure Date & Format Helpers ----------
  function isIsoDate(s) {
    return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(s || ''));
  }
  function isYm(s) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
  }
  function isYear(s) {
    return /^\d{4}$/.test(String(s || ''));
  }
  function isTime(s) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
  }
  function utcMs(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }
  function daysBetween(fromIso, toIso) {
    return Math.round((utcMs(toIso) - utcMs(fromIso)) / 86400000);
  }
  function addDaysIso(iso, delta) {
    const dt = new Date(utcMs(iso) + delta * 86400000);
    return (
      dt.getUTCFullYear() + '-' +
      String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getUTCDate()).padStart(2, '0')
    );
  }
  function addYearsIso(iso, years) {
    if (!isIsoDate(iso)) return B.today();
    const [y, m, d] = iso.split('-').map(Number);
    const ny = y + years;
    const dim = new Date(ny, m, 0).getDate();
    const nd = Math.min(d, dim);
    return `${ny}-${String(m).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
  }
  function addMonthsClampedIso(iso, months) {
    if (!isIsoDate(iso)) return B.today();
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + months, 1));
    const ny = dt.getUTCFullYear();
    const nm = dt.getUTCMonth() + 1;
    const dim = new Date(ny, nm, 0).getDate();
    const nd = Math.min(d, dim);
    return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
  }
  function daysInYm(ym) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }
  function firstDowOfYm(ym) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m - 1, 1).getDay();
  }
  function defaultSelectedDayForMonth(ym) {
    const td = B.today();
    return td.startsWith(ym) ? td : ym + '-01';
  }
  function fmtCompactAmt(n) {
    const v = +n || 0;
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
    return String(Math.round(v));
  }
  function safePhone(p) {
    return String(p || '').replace(/[^\d+]/g, '');
  }
  function round2(n) {
    return B ? B.round2(n) : Math.round((+n || 0) * 100) / 100;
  }
  function genId(prefix) {
    return B ? B.genId(prefix) : prefix + Date.now() + Math.random().toString(36).slice(2, 6);
  }

  // ---------- Data Structure & Sanitizer (Backward-compatible with v1 cfg.freelance) ----------
  function defaultData() {
    return {
      monthlyTargets: {},     // 'YYYY-MM' -> number (เป้ารายได้รวม/คอมฯ รายเดือน)
      monthlyFypTargets: {},  // 'YYYY-MM' -> number (เป้า FYP รายเดือน)
      annualTargets: {},      // 'YYYY' -> { fyp, fyc, ryc, total }
      defaultRates: { fycRate: 20, rycRate: 5 },
      items: [],              // FYP/FYC, RYC, รายได้อื่น
      appointments: [],       // นัดพบลูกค้าแต่ละวัน
      workspaces: DEFAULT_WORKSPACES.map(w => ({ ...w, features: { ...w.features }, statuses: [...w.statuses], fields: w.fields.map(f => ({ ...f, options: [...(f.options || [])] })) })),
      workCats: DEFAULT_WORK_CATS.map(c => ({ ...c })),
      noteCats: DEFAULT_NOTE_CATS.map(c => ({ ...c })),
      notes: []               // บันทึกส่วนตัวประจำวัน
    };
  }

  function sanitizeWorkspaces(arr) {
    const cloneDef = () => DEFAULT_WORKSPACES.map(w => ({
      ...w,
      features: { ...w.features },
      statuses: [...w.statuses],
      fields: w.fields.map(f => ({ ...f, options: [...(f.options || [])] }))
    }));
    if (!Array.isArray(arr) || !arr.length) return cloneDef();
    const out = [], seen = new Set();
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const name = String(r.name || '').trim();
      if (!name) continue;
      const id = String(r.id || '').trim() || genId('ws');
      if (seen.has(id)) continue;
      seen.add(id);
      const icon = String(r.icon || '💼').trim() || '💼';
      const color = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? r.color : NOTE_COLORS[0];
      const preset = WORKSPACE_PRESETS[r.preset] ? r.preset : 'sales';
      const f = r.features && typeof r.features === 'object' ? r.features : WORKSPACE_PRESETS[preset].features;
      const features = {
        appointments: !!f.appointments,
        commission: !!f.commission,
        renewal: !!f.renewal,
        policyFields: !!f.policyFields
      };
      const statuses = Array.isArray(r.statuses)
        ? [...new Set(r.statuses.map(x => String(x || '').trim()).filter(Boolean))]
        : [...WORKSPACE_PRESETS[preset].statuses];
      const fields = [];
      const fSeen = new Set();
      if (Array.isArray(r.fields)) {
        for (const fld of r.fields) {
          if (!fld || typeof fld !== 'object') continue;
          const lbl = String(fld.label || '').trim();
          if (!lbl) continue;
          const fid = String(fld.id || '').trim() || genId('f');
          if (fSeen.has(fid)) continue;
          fSeen.add(fid);
          const type = ['text', 'number', 'date', 'select'].includes(fld.type) ? fld.type : 'text';
          const options = type === 'select' && Array.isArray(fld.options)
            ? [...new Set(fld.options.map(x => String(x || '').trim()).filter(Boolean))]
            : [];
          fields.push({ id: fid, label: lbl, type, options });
        }
      }
      out.push({ id, name, icon, color, preset, features, statuses: statuses.length ? statuses : ['รอดำเนินการ', 'เสร็จแล้ว'], fields });
    }
    return out.length ? out : cloneDef();
  }

  function sanitizeWorkCats(arr) {
    if (!Array.isArray(arr) || !arr.length) return DEFAULT_WORK_CATS.map(c => ({ ...c }));
    const out = [], seen = new Set();
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const name = String(r.name || '').trim();
      if (!name) continue;
      const id = String(r.id || '').trim() || genId('wc');
      if (seen.has(id)) continue;
      seen.add(id);
      const icon = String(r.icon || '💼').trim() || '💼';
      const color = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? r.color : NOTE_COLORS[1];
      out.push({ id, name, icon, color, useComm: !!r.useComm });
    }
    return out.length ? out : DEFAULT_WORK_CATS.map(c => ({ ...c }));
  }

  function sanitizeNoteCats(arr) {
    if (!Array.isArray(arr) || !arr.length) return DEFAULT_NOTE_CATS.map(c => ({ ...c }));
    const out = [], seen = new Set();
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const name = String(r.name || '').trim();
      if (!name) continue;
      const id = String(r.id || '').trim() || genId('nc');
      if (seen.has(id)) continue;
      seen.add(id);
      const icon = String(r.icon || '📝').trim() || '📝';
      const color = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? r.color : NOTE_COLORS[0];
      out.push({ id, name, icon, color });
    }
    return out.length ? out : DEFAULT_NOTE_CATS.map(c => ({ ...c }));
  }

  function sanitizeNotes(arr, cats) {
    const out = [], seen = new Set();
    if (!Array.isArray(arr)) return out;
    const validCatIds = new Set(cats.map(c => c.id));
    const fallbackCatId = cats[0]?.id || 'nc_gen';
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const date = String(r.date || '').trim();
      const title = String(r.title || '').trim();
      if (!isIsoDate(date) || !title) continue;
      const id = String(r.id || '').trim() || genId('nt');
      if (seen.has(id)) continue;
      seen.add(id);
      const timeRaw = String(r.time || '').trim();
      const catId = validCatIds.has(r.catId) ? r.catId : fallbackCatId;
      out.push({
        id,
        date,
        time: isTime(timeRaw) ? timeRaw : '',
        catId,
        title,
        body: String(r.body ?? '').trim(),
        isTodo: !!r.isTodo,
        done: !!r.done
      });
    }
    return out;
  }

  function sanitizeItems(arr) {
    const out = [];
    if (!Array.isArray(arr)) return out;
    const seen = new Set();
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const title = String(r.title || '').trim();
      const dueDateRaw = String(r.dueDate || '').trim();
      const payDateRaw = String(r.payDate || '').trim();
      const payDate = isIsoDate(payDateRaw) ? payDateRaw : '';
      const validDue = isIsoDate(dueDateRaw) ? dueDateRaw : (payDate || '');
      if (!title || !validDue) continue;

      // v1 items lack recordType -> default to 'other' so old data isn't misclassified as FYP/FYC
      const recordType = (r.recordType === 'new' || r.recordType === 'renewal' || r.recordType === 'other')
        ? r.recordType : 'other';

      const premiumNum = r.premium !== '' && r.premium != null ? Math.max(0, round2(+r.premium || 0)) : 0;
      const rateNum = r.commRate !== '' && r.commRate != null ? Math.max(0, Math.min(200, round2(+r.commRate || 0))) : null;
      const hasExplicitAmt = r.amt !== '' && r.amt != null && Number.isFinite(+r.amt) && +r.amt >= 0;
      let amt = hasExplicitAmt ? round2(+r.amt) : NaN;
      if (!hasExplicitAmt && premiumNum > 0 && rateNum != null && rateNum > 0) {
        amt = round2(premiumNum * rateNum / 100);
      }
      if (!Number.isFinite(amt) || amt < 0) amt = 0;
      if (amt <= 0 && !hasExplicitAmt && !(recordType === 'new' && premiumNum > 0)) continue;

      const id = String(r.id || '').trim() || genId('fl');
      if (seen.has(id)) continue;
      seen.add(id);

      const status = r.status === 'received' ? 'received' : 'pending';
      const recvDateRaw = String(r.receivedDate || '').trim();
      const receivedDate = status === 'received' && isIsoDate(recvDateRaw) ? recvDateRaw : '';
      const recvAmtNum = r.receivedAmt !== '' && r.receivedAmt != null ? round2(+r.receivedAmt) : NaN;
      const remindNum = Math.floor(+r.remindDays);
      const remindDays = Number.isFinite(remindNum) && remindNum >= 0 && remindNum <= 60
        ? remindNum : (recordType === 'renewal' ? 14 : 3);

      const policyStage = POLICY_STAGES[r.policyStage]
        ? r.policyStage
        : (status === 'received' ? 'issued' : (recordType === 'new' ? 'submitted' : 'issued'));

      const clean = {
        id,
        recordType,
        title,
        client: String(r.client || '').trim(),
        phone: String(r.phone || '').trim(),
        policyNo: String(r.policyNo || '').trim(),
        payMode: PAY_MODES.includes(r.payMode) ? r.payMode : 'รายปี',
        policyYear: Math.max(1, Math.min(99, Math.floor(+r.policyYear || (recordType === 'renewal' ? 2 : 1)))),
        sumAssured: Math.max(0, round2(+r.sumAssured || 0)),
        premium: premiumNum,
        amt,
        dueDate: validDue,
        payDate,
        status,
        policyStage,
        receivedDate,
        cat: String(r.cat || (recordType === 'renewal' ? 'รายรับอื่น ๆ' : 'งานเสริม/ฟรีแลนซ์')).trim() || 'งานเสริม/ฟรีแลนซ์',
        way: String(r.way || 'โอน/พร้อมเพย์').trim() || 'โอน/พร้อมเพย์',
        txId: status === 'received' ? String(r.txId || '').trim() : '',
        workDone: !!r.workDone,
        remindDays,
        note: String(r.note ?? '')
      };
      if (r.clientId) clean.clientId = String(r.clientId).trim();
      clean.wsId = String(r.wsId || '').trim() || 'ws_ins';
      if (r.customStatus) clean.customStatus = String(r.customStatus).trim();
      if (r.customValues && typeof r.customValues === 'object' && !Array.isArray(r.customValues)) {
        const cv = {};
        for (const [k, v] of Object.entries(r.customValues)) {
          const val = String(v ?? '').trim();
          if (k && val) cv[String(k)] = val;
        }
        if (Object.keys(cv).length) clean.customValues = cv;
      }
      if (r.workCatId) clean.workCatId = String(r.workCatId).trim();
      if (rateNum != null && Number.isFinite(rateNum)) clean.commRate = rateNum;
      if (status === 'received' && Number.isFinite(recvAmtNum) && recvAmtNum > 0) clean.receivedAmt = recvAmtNum;
      out.push(clean);
    }
    return out;
  }

  function sanitizeAppointments(arr) {
    const out = [];
    if (!Array.isArray(arr)) return out;
    const seen = new Set();
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const date = String(r.date || '').trim();
      const title = String(r.title || '').trim() || String(r.client || '').trim();
      if (!isIsoDate(date) || !title) continue;
      const id = String(r.id || '').trim() || genId('ap');
      if (seen.has(id)) continue;
      seen.add(id);

      const timeRaw = String(r.time || '').trim();
      const stage = APPT_STAGES[r.stage] ? r.stage : 'present';
      const status = APPT_STATUS[r.status] ? r.status : 'planned';
      const remindNum = Math.floor(+r.remindDays);
      const remindDays = Number.isFinite(remindNum) && remindNum >= 0 && remindNum <= 30 ? remindNum : 1;

      const clean = {
        id,
        title,
        client: String(r.client || '').trim(),
        phone: String(r.phone || '').trim(),
        date,
        time: isTime(timeRaw) ? timeRaw : '',
        location: String(r.location || '').trim(),
        stage,
        status,
        estFyp: Math.max(0, round2(+r.estFyp || 0)),
        remindDays,
        note: String(r.note ?? '')
      };
      if (r.clientId) clean.clientId = String(r.clientId).trim();
      clean.wsId = String(r.wsId || '').trim() || 'ws_ins';
      if (r.convertedItemId) clean.convertedItemId = String(r.convertedItemId).trim();
      out.push(clean);
    }
    return out;
  }

  function sanitize(raw) {
    const out = defaultData();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

    if (raw.monthlyTargets && typeof raw.monthlyTargets === 'object' && !Array.isArray(raw.monthlyTargets)) {
      for (const [k, v] of Object.entries(raw.monthlyTargets)) {
        if (!isYm(k)) continue;
        const n = Math.max(0, round2(+v || 0));
        if (Number.isFinite(n) && n > 0) out.monthlyTargets[k] = n;
      }
    }
    if (raw.monthlyFypTargets && typeof raw.monthlyFypTargets === 'object' && !Array.isArray(raw.monthlyFypTargets)) {
      for (const [k, v] of Object.entries(raw.monthlyFypTargets)) {
        if (!isYm(k)) continue;
        const n = Math.max(0, round2(+v || 0));
        if (Number.isFinite(n) && n > 0) out.monthlyFypTargets[k] = n;
      }
    }
    if (raw.annualTargets && typeof raw.annualTargets === 'object' && !Array.isArray(raw.annualTargets)) {
      for (const [yr, obj] of Object.entries(raw.annualTargets)) {
        if (!isYear(yr) || !obj || typeof obj !== 'object') continue;
        const fyp = Math.max(0, round2(+obj.fyp || 0));
        const fyc = Math.max(0, round2(+obj.fyc || 0));
        const ryc = Math.max(0, round2(+obj.ryc || 0));
        const total = Math.max(0, round2(+obj.total || 0));
        if (fyp || fyc || ryc || total) out.annualTargets[yr] = { fyp, fyc, ryc, total };
      }
    }
    if (raw.defaultRates && typeof raw.defaultRates === 'object') {
      const fRaw = raw.defaultRates.fycRate;
      const rRaw = raw.defaultRates.rycRate;
      const fycR = Math.max(0, Math.min(200, round2(+fRaw)));
      const rycR = Math.max(0, Math.min(200, round2(+rRaw)));
      out.defaultRates = {
        fycRate: (fRaw !== '' && fRaw != null && Number.isFinite(fycR)) ? fycR : 20,
        rycRate: (rRaw !== '' && rRaw != null && Number.isFinite(rycR)) ? rycR : 5
      };
    }

    out.items = sanitizeItems(raw.items);
    out.appointments = sanitizeAppointments(raw.appointments);
    out.workspaces = sanitizeWorkspaces(raw.workspaces);
    const validWsIds = new Set(out.workspaces.map(w => w.id));
    const fbWsId = out.workspaces[0]?.id || 'ws_ins';
    out.items.forEach(it => { if (!validWsIds.has(it.wsId)) it.wsId = fbWsId; });
    out.appointments.forEach(ap => { if (!validWsIds.has(ap.wsId)) ap.wsId = fbWsId; });
    out.workCats = sanitizeWorkCats(raw.workCats);
    out.noteCats = sanitizeNoteCats(raw.noteCats);
    out.notes = sanitizeNotes(raw.notes, out.noteCats);
    return out;
  }

  function getStore() {
    const cfg = B.getCfg();
    if (!cfg.freelance || typeof cfg.freelance !== 'object') cfg.freelance = defaultData();
    const s = cfg.freelance;
    if (!s.monthlyTargets || typeof s.monthlyTargets !== 'object') s.monthlyTargets = {};
    if (!s.monthlyFypTargets || typeof s.monthlyFypTargets !== 'object') s.monthlyFypTargets = {};
    if (!s.annualTargets || typeof s.annualTargets !== 'object') s.annualTargets = {};
    if (!s.defaultRates || typeof s.defaultRates !== 'object') s.defaultRates = { fycRate: 20, rycRate: 5 };
    if (!Array.isArray(s.items)) s.items = [];
    if (!Array.isArray(s.appointments)) s.appointments = [];
    if (!Array.isArray(s.workspaces) || !s.workspaces.length) s.workspaces = sanitizeWorkspaces(null);
    if (!Array.isArray(s.workCats) || !s.workCats.length) s.workCats = DEFAULT_WORK_CATS.map(c => ({ ...c }));
    if (!Array.isArray(s.noteCats) || !s.noteCats.length) s.noteCats = DEFAULT_NOTE_CATS.map(c => ({ ...c }));
    if (!Array.isArray(s.notes)) s.notes = [];
    return s;
  }

  function commitCfg() {
    B.saveLocal();
    B.scheduleSync('cfg', { action: 'saveConfig', cfg: B.getCfg() });
  }

  function itemMoneyDate(it) {
    if (it.status === 'received') return it.receivedDate || it.payDate || it.dueDate;
    return it.payDate || it.dueDate;
  }

  function itemActualAmt(it) {
    if (it.status === 'received' && Number.isFinite(+it.receivedAmt) && +it.receivedAmt > 0) {
      return +it.receivedAmt;
    }
    return +it.amt || 0;
  }

  function getWorkspaces() {
    return getStore().workspaces;
  }
  function findWorkspace(wsId) {
    const list = getWorkspaces();
    return list.find(w => w.id === wsId) || list[0] || DEFAULT_WORKSPACES[0];
  }
  function findLinkedTx(it) {
    if (!it || !it.txId) return null;
    return B.findTxById(it.txId);
  }

  // ---------- KPI Stats (Monthly, Annual YTD, All-Time Cumulative) ----------
  function calcPeriodStats(prefix) {
    const store = getStore();
    const match = d => !prefix || d.startsWith(prefix);

    let fypIssued = 0, fypPipeline = 0, newCaseIssued = 0, newCasePipeline = 0;
    let renewalPrem = 0, renewalCount = 0;
    let fycReceived = 0, fycPending = 0;
    let rycReceived = 0, rycPending = 0;
    let otherReceived = 0, otherPending = 0;
    let receivedCount = 0, pendingCount = 0;

    for (const it of store.items) {
      if (it.policyStage === 'lapsed') continue;
      const mDate = itemMoneyDate(it);
      if (!match(mDate)) continue;

      const isRecv = it.status === 'received';
      const amt = itemActualAmt(it);
      if (isRecv) receivedCount++;
      else pendingCount++;

      if (it.recordType === 'new') {
        const p = +it.premium || 0;
        if (isRecv || it.policyStage === 'issued') {
          fypIssued += p;
          newCaseIssued++;
        } else {
          fypPipeline += p;
          newCasePipeline++;
        }
        if (isRecv) fycReceived += amt;
        else fycPending += +it.amt || 0;
      } else if (it.recordType === 'renewal') {
        renewalPrem += +it.premium || 0;
        renewalCount++;
        if (isRecv) rycReceived += amt;
        else rycPending += +it.amt || 0;
      } else {
        if (isRecv) otherReceived += amt;
        else otherPending += +it.amt || 0;
      }
    }

    let apptTotal = 0, apptDone = 0, apptPlanned = 0, apptEstFyp = 0;
    for (const ap of store.appointments) {
      if (ap.status === 'cancelled') continue;
      if (!match(ap.date)) continue;
      apptTotal++;
      if (ap.status === 'done') apptDone++;
      else apptPlanned++;
      apptEstFyp += +ap.estFyp || 0;
    }

    const totalReceived = round2(fycReceived + rycReceived + otherReceived);
    const totalPending = round2(fycPending + rycPending + otherPending);
    const totalProj = round2(totalReceived + totalPending);
    const newCaseTotal = newCaseIssued + newCasePipeline;
    const closeRate = apptDone > 0 ? Math.min(100, Math.round((newCaseIssued / apptDone) * 100)) : null;

    return {
      fypIssued: round2(fypIssued),
      fypPipeline: round2(fypPipeline),
      fypTotal: round2(fypIssued + fypPipeline),
      newCaseIssued,
      newCasePipeline,
      newCaseTotal,
      renewalPrem: round2(renewalPrem),
      renewalCount,
      fycReceived: round2(fycReceived),
      fycPending: round2(fycPending),
      fycTotal: round2(fycReceived + fycPending),
      rycReceived: round2(rycReceived),
      rycPending: round2(rycPending),
      rycTotal: round2(rycReceived + rycPending),
      otherReceived: round2(otherReceived),
      otherPending: round2(otherPending),
      otherTotal: round2(otherReceived + otherPending),
      received: totalReceived,
      pending: totalPending,
      totalProj,
      receivedCount,
      pendingCount,
      apptTotal,
      apptDone,
      apptPlanned,
      apptEstFyp: round2(apptEstFyp),
      closeRate
    };
  }

  function stats(ym) {
    const curYm = ym || B.getMonth();
    const store = getStore();
    const p = calcPeriodStats(curYm);
    const manualTarget = Math.max(0, +(store.monthlyTargets[curYm] || 0));
    const fypTarget = Math.max(0, +(store.monthlyFypTargets[curYm] || 0));
    const goal = manualTarget > 0 ? manualTarget : p.totalProj;
    const goalSource = manualTarget > 0 ? 'manual' : 'items';
    const alerts = getAlerts(B.today());
    return {
      ...p,
      manualTarget,
      fypTarget,
      goal,
      goalSource,
      alertCount: alerts.length,
      overdueCount: alerts.filter(a => a.daysDiff < 0).length
    };
  }

  function annualStats(year) {
    const yr = isYear(year) ? year : B.getMonth().slice(0, 4);
    const store = getStore();
    const ytd = calcPeriodStats(yr);
    const target = store.annualTargets[yr] || { fyp: 0, fyc: 0, ryc: 0, total: 0 };
    let cumRecv = 0;
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const ym = `${yr}-${String(m).padStart(2, '0')}`;
      const ms = calcPeriodStats(ym);
      cumRecv = round2(cumRecv + ms.received);
      months.push({ m, ym, lbl: TH_MONTHS[m - 1], ...ms, cumRecv });
    }
    return { year: yr, target, ytd, months };
  }

  // ---------- Unified Alerts Engine (Appointments + FYP/FYC + RYC + Other) ----------
  function getAlerts(refToday) {
    const td = refToday || B.today();
    const store = getStore();
    const alerts = [];

    for (const ap of store.appointments) {
      if (ap.status !== 'planned') continue;
      const rDays = Number.isFinite(+ap.remindDays) ? Math.max(0, +ap.remindDays) : 1;
      const diff = daysBetween(td, ap.date);
      if (diff <= rDays) {
        const timeTxt = ap.time ? ` ${ap.time} น.` : '';
        const text = diff < 0
          ? `เลยวันนัด ${-diff} วัน`
          : (diff === 0 ? `นัดวันนี้${timeTxt}!` : `อีก ${diff} วัน${timeTxt}`);
        alerts.push({
          id: ap.id,
          source: 'appt',
          kind: 'appt',
          date: ap.date,
          time: ap.time || '99:99',
          daysDiff: diff,
          severity: diff <= 0 ? 'bad' : 'info',
          text,
          appt: ap
        });
      }
    }

    for (const it of store.items) {
      if (it.status !== 'pending' || it.policyStage === 'lapsed') continue;
      const rDays = Number.isFinite(+it.remindDays) ? Math.max(0, +it.remindDays) : (it.recordType === 'renewal' ? 14 : 3);
      const hasDistinctPay = !!(it.payDate && it.payDate !== it.dueDate);

      if (!it.workDone && isIsoDate(it.dueDate)) {
        const diff = daysBetween(td, it.dueDate);
        if (diff <= rDays) {
          let actionWord = 'ครบกำหนด';
          if (it.recordType === 'renewal') actionWord = 'ต่ออายุ/เก็บเบี้ย RYC';
          else if (it.recordType === 'new') actionWord = hasDistinctPay ? 'ติดตาม/ออกกรมธรรม์' : 'ติดตามเคส/รับ FYC';
          else actionWord = hasDistinctPay ? 'ส่งงาน' : 'ครบกำหนด';

          const text = diff < 0
            ? `เลยกำหนด${actionWord} ${-diff} วัน`
            : (diff === 0 ? `${actionWord}วันนี้!` : `อีก ${diff} วัน ${actionWord}`);
          alerts.push({
            id: it.id,
            source: 'item',
            kind: it.recordType === 'renewal' ? 'ryc' : 'due',
            date: it.dueDate,
            time: '99:99',
            daysDiff: diff,
            severity: diff <= 1 ? 'bad' : 'warn',
            text,
            item: it
          });
        }
      }

      if (hasDistinctPay && isIsoDate(it.payDate)) {
        const diff = daysBetween(td, it.payDate);
        if (diff <= rDays) {
          const comLbl = it.recordType === 'new' ? 'ค่าคอมฯ FYC' : (it.recordType === 'renewal' ? 'ค่าคอมฯ RYC' : 'เงิน');
          const text = diff < 0
            ? `เลยกำหนดรับ${comLbl} ${-diff} วัน`
            : (diff === 0 ? `รอรับ${comLbl}วันนี้!` : `อีก ${diff} วันรอ${comLbl}`);
          alerts.push({
            id: it.id,
            source: 'item',
            kind: 'pay',
            date: it.payDate,
            time: '99:99',
            daysDiff: diff,
            severity: diff < 0 ? 'bad' : 'warn',
            text,
            item: it
          });
        }
      }
    }

    return alerts.sort((a, b) => a.daysDiff - b.daysDiff || a.time.localeCompare(b.time) || a.date.localeCompare(b.date));
  }

  // ---------- Optional Browser Notification ----------
  function notifySupported() {
    return typeof window !== 'undefined' && 'Notification' in window;
  }
  function isNotifyEnabled() {
    return notifySupported() && Notification.permission === 'granted' && B.lsGet(NOTIFY_PREF, '1') === '1';
  }
  async function toggleBrowserNotify() {
    if (!notifySupported()) {
      B.status('เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน ใช้แถบแจ้งเตือนในแอปหรือส่งออก .ics แทนครับ', 'warn');
      return;
    }
    if (Notification.permission === 'denied') {
      B.status('การแจ้งเตือนถูกปิดกั้นไว้ในตั้งค่าเบราว์เซอร์/อุปกรณ์', 'bad');
      return;
    }
    if (Notification.permission !== 'granted') {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          B.status('ยังไม่ได้อนุญาตการแจ้งเตือน', 'warn');
          B.render(1);
          return;
        }
        B.lsSet(NOTIFY_PREF, '1');
        B.status('เปิดแจ้งเตือนเมื่อเปิดแอปแล้ว', 'good');
        B.lsSet(NOTIFY_STORE, '');
        checkBrowserNotify(true);
      } catch (e) {
        B.status('เปิดการแจ้งเตือนไม่สำเร็จ', 'warn');
      }
      B.render(1);
      return;
    }
    const next = B.lsGet(NOTIFY_PREF, '1') === '1' ? '0' : '1';
    B.lsSet(NOTIFY_PREF, next);
    if (next === '1') {
      B.status('เปิดแจ้งเตือนบนเบราว์เซอร์แล้ว', 'good');
      B.lsSet(NOTIFY_STORE, '');
      checkBrowserNotify(true);
    } else {
      B.status('ปิดแจ้งเตือนบนเบราว์เซอร์แล้ว (ยังแจ้งเตือนในแอปตามปกติ)');
    }
    B.render(1);
  }
  function checkBrowserNotify(force = false) {
    if (!isNotifyEnabled()) return;
    const td = B.today();
    if (!force && B.lsGet(NOTIFY_STORE, '') === td) return;
    const alerts = getAlerts(td);
    if (!alerts.length) return;
    B.lsSet(NOTIFY_STORE, td);

    const overdue = alerts.filter(a => a.daysDiff < 0).length;
    const top = alerts[0];
    const topName = top.source === 'appt' ? (top.appt.client || top.appt.title) : (top.item.client || top.item.title);
    const title = overdue > 0
      ? `🚨 มีนัดลูกค้า/งานประกันเลยกำหนด (${alerts.length})`
      : `🛡️ แจ้งเตือนงานประกัน & นัดลูกค้า (${alerts.length})`;
    const body = `${topName} — ${top.text}`;
    const swReg = B.getSwReg();
    const opts = { body, tag: 'fl-ins-' + td, icon: './icon-512.png' };

    try {
      if (swReg && typeof swReg.showNotification === 'function') {
        swReg.showNotification(title, opts).catch(() => {
          try { new Notification(title, opts); } catch (e) {}
        });
      } else {
        new Notification(title, opts);
      }
    } catch (e) {}
  }

  // ---------- Exports: .ics Calendar & Insurance CSV ----------
  function icsEsc(s) {
    return String(s ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }
  function addHourLocal(dateIso, timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    const dt = new Date(utcMs(dateIso) + (h * 60 + m + 60) * 60000);
    return (
      dt.getUTCFullYear() +
      String(dt.getUTCMonth() + 1).padStart(2, '0') +
      String(dt.getUTCDate()).padStart(2, '0') + 'T' +
      String(dt.getUTCHours()).padStart(2, '0') +
      String(dt.getUTCMinutes()).padStart(2, '0') + '00'
    );
  }
  function exportIcs(ym) {
    const store = getStore();
    const appts = store.appointments.filter(a => a.status === 'planned' && a.date.startsWith(ym));
    const items = store.items.filter(it => {
      if (it.policyStage === 'lapsed') return false;
      const mDate = itemMoneyDate(it);
      return mDate.startsWith(ym) || it.dueDate.startsWith(ym);
    });
    const notes = store.notes.filter(n => n.date.startsWith(ym));
    if (!appts.length && !items.length && !notes.length) {
      B.status('ยังไม่มีบันทึก นัดหมาย หรือรายการประกันในเดือนนี้ให้ส่งออก', 'warn');
      return;
    }

    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MyWallet PWA//Insurance Planner//TH',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:นัดลูกค้าและรายได้ประกันชีวิต'
    ];
    const pushAllDay = (uid, dateIso, summary, desc, remindDays) => {
      const ds = dateIso.replace(/-/g, '');
      const de = addDaysIso(dateIso, 1).replace(/-/g, '');
      const trigger = remindDays > 0 ? `-P${remindDays}D` : '-PT9H';
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}@mywallet-ins`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART;VALUE=DATE:${ds}`,
        `DTEND;VALUE=DATE:${de}`,
        `SUMMARY:${icsEsc(summary)}`,
        `DESCRIPTION:${icsEsc(desc)}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${icsEsc(summary)}`,
        `TRIGGER:${trigger}`,
        'END:VALARM',
        'END:VEVENT'
      );
    };

    for (const ap of appts) {
      const stInfo = APPT_STAGES[ap.stage] || APPT_STAGES.present;
      const summary = `🤝 ${ap.client || ap.title} (${stInfo.label})`;
      const desc = [
        `หัวข้อ: ${ap.title}`,
        ap.client ? `ลูกค้า: ${ap.client}` : '',
        ap.phone ? `โทร: ${ap.phone}` : '',
        ap.location ? `สถานที่: ${ap.location}` : '',
        ap.estFyp > 0 ? `คาดการณ์ FYP: ${B.fmt(ap.estFyp)} บาท` : '',
        ap.note || ''
      ].filter(Boolean).join('\n');

      if (ap.time) {
        const dtStart = ap.date.replace(/-/g, '') + 'T' + ap.time.replace(':', '') + '00';
        const dtEnd = addHourLocal(ap.date, ap.time);
        const trig = ap.remindDays > 0 ? `-P${ap.remindDays}D` : '-PT1H';
        lines.push(
          'BEGIN:VEVENT',
          `UID:ap-${ap.id}@mywallet-ins`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${dtStart}`,
          `DTEND:${dtEnd}`,
          `SUMMARY:${icsEsc(summary)}`,
          ap.location ? `LOCATION:${icsEsc(ap.location)}` : '',
          `DESCRIPTION:${icsEsc(desc)}`,
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:${icsEsc(summary)}`,
          `TRIGGER:${trig}`,
          'END:VALARM',
          'END:VEVENT'
        );
      } else {
        pushAllDay(`ap-${ap.id}`, ap.date, summary, desc, ap.remindDays);
      }
    }

    for (const it of items) {
      const rDays = Number.isFinite(+it.remindDays) ? Math.max(0, +it.remindDays) : 3;
      const rt = RECORD_TYPES[it.recordType] || RECORD_TYPES.other;
      const desc = [
        `ประเภท: ${rt.full}`,
        it.client ? `ลูกค้า: ${it.client}` : '',
        it.policyNo ? `เลขกรมธรรม์: ${it.policyNo}` : '',
        it.premium > 0 ? `${it.recordType === 'renewal' ? 'เบี้ยปีต่อ' : 'FYP'}: ${B.fmt(it.premium)} บาท` : '',
        `รายได้คาด/จริง: ${B.fmt(itemActualAmt(it))} บาท`,
        `สถานะ: ${it.status === 'received' ? 'เข้าเป็นรายได้แล้ว' : 'รอเข้า'}`,
        it.note || ''
      ].filter(Boolean).join('\n');

      if (it.status === 'pending') {
        if (!it.workDone && isIsoDate(it.dueDate)) {
          const prefix = it.recordType === 'renewal' ? '🔁 ต่ออายุ/RYC' : (it.recordType === 'new' ? '🛡️ FYP/FYC' : '💼 แผนรายได้');
          pushAllDay(`due-${it.id}`, it.dueDate, `${prefix}: ${it.client || it.title} (${B.fmt(it.amt)} ฿)`, desc, rDays);
        }
        if (it.payDate && it.payDate !== it.dueDate && isIsoDate(it.payDate)) {
          const comTxt = it.recordType === 'new' ? 'FYC' : (it.recordType === 'renewal' ? 'RYC' : 'รายได้');
          pushAllDay(`pay-${it.id}`, it.payDate, `⏳ รอ${comTxt}เข้า: ${it.client || it.title} (${B.fmt(it.amt)} ฿)`, desc, rDays);
        }
      } else {
        const mDate = itemMoneyDate(it);
        if (isIsoDate(mDate)) {
          pushAllDay(`recv-${it.id}`, mDate, `✅ เข้าแล้ว: ${it.client || it.title} (${B.fmt(itemActualAmt(it))} ฿)`, desc, 0);
        }
      }
    }

    for (const nt of notes) {
      const c = findNoteCat(nt.catId);
      const summary = `${nt.isTodo ? (nt.done ? '☑️' : '⬜') : c.icon} ${nt.title}`;
      const desc = [`หมวด: ${c.name}`, nt.body || ''].filter(Boolean).join('\n');
      if (nt.time) {
        const dtStart = nt.date.replace(/-/g, '') + 'T' + nt.time.replace(':', '') + '00';
        const dtEnd = addHourLocal(nt.date, nt.time);
        lines.push(
          'BEGIN:VEVENT',
          `UID:nt-${nt.id}@mywallet-ins`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${dtStart}`,
          `DTEND:${dtEnd}`,
          `SUMMARY:${icsEsc(summary)}`,
          `DESCRIPTION:${icsEsc(desc)}`,
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:${icsEsc(summary)}`,
          'TRIGGER:-PT30M',
          'END:VALARM',
          'END:VEVENT'
        );
      } else {
        pushAllDay(`nt-${nt.id}`, nt.date, summary, desc, 0);
      }
    }

    lines.push('END:VCALENDAR');
    B.downloadFile(`insurance-${ym}.ics`, lines.filter(l => l !== '').join('\r\n') + '\r\n', 'text/calendar;charset=utf-8');
    B.status('ส่งออกไฟล์ปฏิทิน .ics แล้ว (เปิดเพื่อเพิ่มลง Apple/Google Calendar)', 'good');
  }

  function csvCell(v) {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function exportCasesCsv() {
    const store = getStore();
    const header = ['ประเภท', 'สถานะเคส', 'สถานะรายได้', 'แบบประกัน/ชื่องาน', 'ลูกค้า', 'เบอร์โทร', 'เลขกรมธรรม์', 'ปีที่', 'งวดชำระ', 'ทุนประกัน', 'FYP/เบี้ยปีต่อ', '%คอมฯ', 'FYC', 'RYC', 'รายได้อื่น', 'ยอดรับจริงสุทธิ', 'วันออก/ครบกำหนด', 'คาดว่าคอมฯเข้า', 'วันรับจริง', 'ช่องทาง', 'หมายเหตุ'];
    const rows = store.items.map(it => {
      const rt = RECORD_TYPES[it.recordType] || RECORD_TYPES.other;
      const ps = POLICY_STAGES[it.policyStage]?.label || '';
      const st = it.status === 'received' ? 'เข้าแล้ว' : 'รอเข้า';
      return [
        rt.full, ps, st, it.title, it.client, it.phone, it.policyNo,
        it.policyYear, it.payMode, it.sumAssured || '', it.premium || '',
        it.commRate != null ? it.commRate : '',
        it.recordType === 'new' ? it.amt : 0,
        it.recordType === 'renewal' ? it.amt : 0,
        it.recordType === 'other' ? it.amt : 0,
        it.status === 'received' ? itemActualAmt(it) : '',
        it.dueDate, it.payDate || '', it.receivedDate || '', it.way, it.note
      ].map(csvCell).join(',');
    });
    B.downloadFile(`insurance-cases-${B.today()}.csv`, '\ufeff' + header.map(csvCell).join(',') + '\n' + rows.join('\n'), 'text/csv;charset=utf-8');
    B.status('ดาวน์โหลด CSV เคส/FYP/FYC/RYC แล้ว', 'good');
  }
  function exportApptsCsv() {
    const store = getStore();
    const header = ['วันที่นัด', 'เวลา', 'หัวข้อ', 'ชื่อลูกค้า', 'เบอร์โทร', 'สถานที่', 'ขั้นตอน', 'สถานะ', 'คาดการณ์ FYP', 'หมายเหตุ'];
    const rows = store.appointments.slice().sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)).map(ap => [
      ap.date, ap.time, ap.title, ap.client, ap.phone, ap.location,
      APPT_STAGES[ap.stage]?.label || '', APPT_STATUS[ap.status]?.label || '',
      ap.estFyp || '', ap.note
    ].map(csvCell).join(','));
    B.downloadFile(`insurance-appointments-${B.today()}.csv`, '\ufeff' + header.map(csvCell).join(',') + '\n' + rows.join('\n'), 'text/csv;charset=utf-8');
    B.status('ดาวน์โหลด CSV นัดพบลูกค้าแล้ว', 'good');
  }

  // ---------- Calendar Mapping ----------
  function buildEventsByDay(ym) {
    const store = getStore();
    const td = B.today();
    const map = {};
    const push = (d, ev) => {
      if (!d || !d.startsWith(ym)) return;
      (map[d] = map[d] || []).push(ev);
    };

    if (calMode === 'all' || calMode === 'note') {
      const catMap = Object.fromEntries(store.noteCats.map(c => [c.id, c]));
      for (const nt of store.notes) {
        const c = catMap[nt.catId] || store.noteCats[0] || { icon: '📝', color: '#0f766e' };
        push(nt.date, {
          source: 'note',
          sev: nt.isTodo && nt.done ? 'done' : 'note',
          color: c.color,
          icon: nt.isTodo ? (nt.done ? '☑️' : '⬜') : c.icon,
          amt: 0,
          label: `${nt.time ? nt.time + ' ' : ''}${nt.title}`,
          note: nt
        });
      }
    }

    if (calMode !== 'note') {
      for (const ap of store.appointments) {
        if (ap.status === 'cancelled') continue;
        const ws = findWorkspace(ap.wsId);
        if (calMode !== 'all' && calMode !== ws.id) continue;
        const over = ap.status === 'planned' && daysBetween(td, ap.date) < 0;
        push(ap.date, {
          source: 'appt',
          wsId: ws.id,
          color: ap.status === 'done' ? '' : (over ? '' : ws.color),
          sev: ap.status === 'done' ? 'done' : (over ? 'bad' : 'appt'),
          icon: ap.status === 'done' ? '☑️' : (over ? '🚨' : '🤝'),
          amt: 0,
          label: `${ap.time ? ap.time + ' ' : ''}${ap.client || ap.title}`,
          appt: ap
        });
      }
      for (const it of store.items) {
        if (it.policyStage === 'lapsed') continue;
        const ws = findWorkspace(it.wsId);
        if (calMode !== 'all' && calMode !== ws.id) continue;

        const mDate = itemMoneyDate(it);
        const isRecv = it.status === 'received';
        const hasDistinctPay = !!(it.payDate && it.payDate !== it.dueDate);

        if (calMode === 'pay') {
          const over = !isRecv && daysBetween(td, mDate) < 0;
          push(mDate, {
            source: 'item',
            sev: isRecv ? 'good' : (over ? 'bad' : 'warn'),
            icon: isRecv ? '✅' : (over ? '🚨' : '⏳'),
            amt: itemActualAmt(it),
            label: `${fmtCompactAmt(itemActualAmt(it))} ${it.client || it.title}`,
            item: it
          });
          continue;
        }

        if (isRecv) {
          push(mDate, {
            source: 'item',
            sev: 'good',
            icon: '✅',
            amt: itemActualAmt(it),
            label: `${it.recordType === 'new' ? 'FYC' : (it.recordType === 'renewal' ? 'RYC' : '')} ${fmtCompactAmt(itemActualAmt(it))}`.trim(),
            item: it
          });
        } else if (hasDistinctPay) {
          const overDue = !it.workDone && daysBetween(td, it.dueDate) < 0;
          push(it.dueDate, {
            source: 'item',
            sev: it.workDone ? 'done' : (overDue ? 'bad' : 'info'),
            icon: it.workDone ? '☑️' : (overDue ? '🚨' : (it.recordType === 'renewal' ? '🔁' : '🛡️')),
            amt: 0,
            label: it.client || it.title,
            item: it
          });
          const overPay = daysBetween(td, it.payDate) < 0;
          push(it.payDate, {
            source: 'item',
            sev: overPay ? 'bad' : 'warn',
            icon: overPay ? '🚨' : '⏳',
            amt: it.amt,
            label: `รอ ${fmtCompactAmt(it.amt)}`,
            item: it
          });
        } else {
          const over = daysBetween(td, it.dueDate) < 0;
          push(it.dueDate, {
            source: 'item',
            sev: over ? 'bad' : (it.recordType === 'new' ? 'info' : 'warn'),
            icon: over ? '🚨' : (it.recordType === 'renewal' ? '🔁' : (it.recordType === 'new' ? '🛡️' : '⏳')),
            amt: it.amt,
            label: `${it.recordType === 'new' ? 'FYP/C' : (it.recordType === 'renewal' ? 'RYC' : '')} ${fmtCompactAmt(it.amt)}`.trim(),
            item: it
          });
        }
      }
    }
    return map;
  }

  // ---------- Styles Injection ----------
  function injectStyles() {
    if (injected || document.getElementById(STYLE_ID)) return;
    injected = true;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.hero-fl{background:linear-gradient(135deg,#0f766e,#1d4ed8)}
.fl-kpi-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-top:8px}
@media(min-width:560px){.fl-kpi-grid{grid-template-columns:repeat(4,1fr)}}
.fl-kpi{background:#ffffff1f;border-radius:12px;padding:8px 10px}
.fl-kpi span{display:block;font-size:.76rem;opacity:.92}
.fl-kpi b{display:block;font-size:1.05rem;line-height:1.25;margin-top:1px}
.fl-kpi small{display:block;font-size:.7rem;opacity:.85}
.fl-bar{height:10px;border-radius:9px;background:#ffffff30;overflow:hidden;display:flex;margin-top:10px}
.fl-bar i{display:block;height:100%}
.fl-bar i.recv{background:#4ade80}
.fl-bar i.pend{background:#fbbf24}
.fl-toolbar{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.fl-ws-bar{display:flex;gap:6px;overflow-x:auto;padding-bottom:6px;margin-bottom:10px;-webkit-overflow-scrolling:touch}
.fl-ws-bar button{flex:0 0 auto;min-height:38px;padding:6px 12px;font-size:.84rem;border-radius:99px;white-space:nowrap}
.fl-tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-bottom:10px}
.fl-tabs button{min-height:40px;padding:6px 4px;font-size:.82rem;border-radius:11px;white-space:nowrap}
.fl-pills{display:flex;gap:6px;flex-wrap:wrap}
.fl-pills button{min-height:34px;padding:4px 10px;font-size:.8rem;border-radius:99px}
.fl-rate-pills{display:flex;gap:4px;flex-wrap:wrap;margin-top:6px}
.fl-rate-pills button{min-height:30px;padding:2px 8px;font-size:.78rem;border-radius:8px}
.fl-cal-dow{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;text-align:center;font-size:.74rem;font-weight:600;color:var(--mute);margin-bottom:4px}
.fl-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:3px}
.fl-day{
  min-height:60px;padding:4px 2px;border-radius:10px;border:1px solid var(--line);
  background:var(--bg);color:var(--fg);cursor:pointer;display:flex;flex-direction:column;
  align-items:stretch;justify-content:flex-start;gap:2px;text-align:left;min-width:0;
  font-size:.74rem;line-height:1.15;
}
.fl-day.empty{background:transparent;border-color:transparent;cursor:default;pointer-events:none}
.fl-day.today{border-color:var(--ac);box-shadow:inset 0 0 0 1px var(--ac)}
.fl-day.sel{background:var(--ac-soft);border-color:var(--ac);box-shadow:inset 0 0 0 1.5px var(--ac)}
.fl-day-num{font-weight:700;font-size:.76rem;padding:0 3px;display:flex;justify-content:space-between;align-items:center}
.fl-day.today .fl-day-num b{color:var(--ac)}
.fl-ev-dots{display:flex;flex-wrap:wrap;gap:2px;padding:0 2px}
.fl-dot{width:7px;height:7px;border-radius:50%;display:inline-block}
.fl-dot.good{background:#22a06b}.fl-dot.warn{background:#f59e0b}.fl-dot.bad{background:#ef4444}
.fl-dot.info{background:#3b82f6}.fl-dot.appt{background:#8b5cf6}.fl-dot.done{background:#94a3b8}
.fl-day-sum{font-size:.63rem;font-weight:600;padding:0 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fl-ev-pills{display:none;flex-direction:column;gap:2px;padding:0 2px}
.fl-ev-pill{
  font-size:.65rem;padding:1px 4px;border-radius:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;
}
.fl-ev-pill.good{background:#dcfce7;color:#166534}
.fl-ev-pill.warn{background:var(--warn-bg);color:var(--warn-fg)}
.fl-ev-pill.bad{background:var(--bad-bg);color:var(--bad)}
.fl-ev-pill.info{background:#dbeafe;color:#1e40af}
.fl-ev-pill.appt{background:#ede9fe;color:#5b21b6}
.fl-ev-pill.done{background:var(--line);color:var(--mute)}
@media(prefers-color-scheme:dark){
  :root:not([data-theme=light]) .fl-ev-pill.good{background:#052e16;color:#86efac}
  :root:not([data-theme=light]) .fl-ev-pill.info{background:#172554;color:#93c5fd}
  :root:not([data-theme=light]) .fl-ev-pill.appt{background:#2e1065;color:#c4b5fd}
}
:root[data-theme=dark] .fl-ev-pill.good{background:#052e16;color:#86efac}
:root[data-theme=dark] .fl-ev-pill.info{background:#172554;color:#93c5fd}
:root[data-theme=dark] .fl-ev-pill.appt{background:#2e1065;color:#c4b5fd}
@media(min-width:560px){
  .fl-day{min-height:80px;padding:4px}
  .fl-ev-dots,.fl-day-sum{display:none}
  .fl-ev-pills{display:flex}
}
.fl-legend{display:flex;gap:10px;flex-wrap:wrap;font-size:.75rem;color:var(--mute);margin-top:8px}
.fl-legend span{display:inline-flex;align-items:center;gap:4px}
.fl-item-card{padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--card);margin-bottom:8px}
.fl-item-card:last-child{margin-bottom:0}
.fl-item-card.pending{border-left:4px solid var(--warn-bar)}
.fl-item-card.new{border-left:4px solid #3b82f6}
.fl-item-card.appt{border-left:4px solid #8b5cf6}
.fl-item-card.overdue{border-left:4px solid var(--bad)}
.fl-item-card.received,.fl-item-card.done{border-left:4px solid var(--good)}
.fl-item-card.lapsed{border-left:4px solid #94a3b8;opacity:.72}
.fl-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.fl-actions button,.fl-actions a.fl-btn-link{
  min-height:34px;padding:4px 10px;font-size:.82rem;border-radius:10px;
  display:inline-flex;align-items:center;gap:4px;text-decoration:none;
  color:var(--fg);background:var(--card);border:1px solid var(--line);
}
.fl-type-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px}
.fl-type-tabs button{min-height:40px;padding:6px 4px;font-size:.84rem;border-radius:10px}
.fl-tbl-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;margin-top:8px}
.fl-tbl{width:100%;border-collapse:collapse;font-size:.78rem;min-width:560px}
.fl-tbl th,.fl-tbl td{padding:6px 7px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
.fl-tbl th:first-child,.fl-tbl td:first-child{text-align:left;position:sticky;left:0;background:var(--card);font-weight:600}
.fl-tbl tr.cur td{background:var(--ac-soft)}
.fl-tbl tr.tot td{font-weight:700;border-top:2px solid var(--line);border-bottom:0}
.fl-badge-appt{background:#ede9fe;color:#5b21b6;font-weight:600}
.fl-badge-blue{background:#dbeafe;color:#1e40af;font-weight:600}
.fl-day-sheet-actions{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:12px}
.fl-day-sheet-actions button{min-height:42px;padding:6px 4px;font-size:.8rem;border-radius:12px;font-weight:600}
.fl-note-card{padding:11px 12px;border:1px solid var(--line);border-left:4px solid var(--ac);border-radius:14px;background:var(--card);margin-bottom:8px}
.fl-note-card.done{opacity:.68}
.fl-note-card.done .fl-note-title{text-decoration:line-through}
.fl-note-body{font-size:.84rem;color:var(--mute);margin-top:4px;white-space:pre-line;word-break:break-word}
.fl-cat-swatches{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
.fl-cat-swatch{width:28px;height:28px;min-height:28px;padding:0;border-radius:50%;border:2px solid transparent}
.fl-cat-swatch.on{border-color:var(--fg);transform:scale(1.12)}
.fl-cat-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--line)}
.fl-cat-row:last-child{border:0}
@media(prefers-color-scheme:dark){
  :root:not([data-theme=light]) .fl-badge-appt{background:#2e1065;color:#c4b5fd}
  :root:not([data-theme=light]) .fl-badge-blue{background:#172554;color:#93c5fd}
}
:root[data-theme=dark] .fl-badge-appt{background:#2e1065;color:#c4b5fd}
:root[data-theme=dark] .fl-badge-blue{background:#172554;color:#93c5fd}
`;
    document.head.appendChild(style);
  }

  // ---------- Modals Injection ----------
  function injectModals() {
    if (document.getElementById('flEditModal')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
<!-- Insurance Case / FYP / FYC / RYC / Other Income Modal -->
<div id="flEditModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flEditTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="flEditTitle">บันทึกเคส / FYP / FYC / RYC</h2>
      <button type="button" id="flCloseEdit" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="flEditForm">
      <div id="flRtypeTabs" class="fl-type-tabs">
        <button type="button" data-fl-rtype="new" id="flRtypeNew">🛡️ FYP/FYC</button>
        <button type="button" data-fl-rtype="renewal" id="flRtypeRen">🔁 ต่ออายุ RYC</button>
        <button type="button" data-fl-rtype="other" id="flRtypeOth">💼 รายได้อื่น</button>
      </div>
      <div class="two" style="margin-bottom:6px">
        <label>สายงาน (Workspace)<select id="flItemWsSel"></select></label>
        <label id="flCustomStatusWrap" style="display:none">สถานะงาน<select id="flCustomStatusSel"></select></label>
      </div>
      <div id="flGenWorkCatRow" class="two" style="display:none;margin-bottom:6px">
        <label>กลุ่มงาน / ประเภทรายได้<select id="flWorkCatSel"></select></label>
        <div style="display:flex;align-items:flex-end"><button type="button" id="flOpenWcFromEdit" class="sm" style="width:100%;min-height:46px">⚙️ จัดการกลุ่มงาน</button></div>
      </div>
      <div id="flCustomFieldsWrap"></div>

      <label><span id="flTitleLbl">แบบประกัน / ชื่อแผน *</span><input id="flTitle" type="text" placeholder="เช่น ประกันสุขภาพเหมาจ่าย, สะสมทรัพย์ 20/10" required></label>
      <div class="two">
        <label>ชื่อลูกค้า / แหล่งงาน<input id="flClient" type="text" placeholder="เช่น คุณสมชาย"></label>
        <label>เบอร์โทรลูกค้า<input id="flPhone" type="tel" placeholder="ไม่บังคับ"></label>
      </div>

      <div id="flInsMeta">
        <div class="two">
          <label>เลขที่กรมธรรม์<input id="flPolicyNo" type="text" placeholder="ไม่บังคับ"></label>
          <label>งวดชำระเบี้ย<select id="flPayMode">${PAY_MODES.map(m => `<option value="${m}">${m}</option>`).join('')}</select></label>
        </div>
        <div class="two">
          <label id="flStageWrap">สถานะเคส<select id="flPolicyStage">${Object.entries(POLICY_STAGES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
          <label id="flYearWrap">ปีที่กรมธรรม์<input id="flPolicyYear" type="number" inputmode="numeric" min="1" max="99" value="1"></label>
        </div>
        <label id="flSumWrap">ทุนประกัน (บาท · ไม่บังคับ)<input id="flSumAssured" type="number" inputmode="decimal" min="0" step="1" placeholder="เช่น 1000000"></label>
        <label><span id="flPremLbl">FYP เบี้ยประกันปีแรก (บาท)</span><input id="flPremium" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"></label>
        <div class="two">
          <label><span id="flRateLbl">% คอมมิชชัน FYC</span><input id="flCommRate" type="number" inputmode="decimal" min="0" max="200" step="0.01" placeholder="เช่น 20"></label>
          <label><span id="flAmtLbl">FYC คาดว่าจะได้รับ (บาท) *</span><input id="flAmt" type="number" inputmode="decimal" min="0" step="0.01" placeholder="คำนวณอัตโนมัติหรือกรอกเอง"></label>
        </div>
        <div id="flRatePresets" class="fl-rate-pills"></div>
      </div>

      <div id="flOtherAmtWrap" style="display:none">
        <label>จำนวนเงิน / เป้าหมายรายได้ (บาท) *<input id="flOtherAmt" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"></label>
      </div>

      <div class="two">
        <label><span id="flDueLbl">วันออก/ยื่นใบคำขอ *</span><input id="flDueDate" type="date" required></label>
        <label><span id="flPayLbl">คาดว่าค่าคอมฯ เข้าวันที่</span><input id="flPayDate" type="date"></label>
      </div>
      <div class="mute" style="font-size:.76rem;margin-top:2px">* หากเว้นว่าง “คาดว่าค่าคอมฯ เข้าวันที่” จะใช้วันเดียวกับวันออก/ครบกำหนด</div>
      <div class="two">
        <label>เตือนล่วงหน้า (วัน)<select id="flRemind">${REMIND_OPTS.map(d => `<option value="${d}">${d === 0 ? 'เฉพาะวันครบกำหนด' : `ล่วงหน้า ${d} วัน`}</option>`).join('')}</select></label>
        <label>ช่องทางรับเงิน<select id="flWay"></select></label>
      </div>
      <label>หมวดรายรับ (เมื่อเข้าเป็นรายได้จริง)<select id="flCat"></select></label>
      <label class="check"><input type="checkbox" id="flWorkDone"><span id="flWorkDoneLbl">ดำเนินการ/ส่งมอบกรมธรรม์เสร็จแล้ว (เหลือเตือนเฉพาะวันรับคอมฯ)</span></label>
      <label>หมายเหตุ / เอกสารเพิ่มเติม<input id="flNote" type="text" placeholder="ไม่บังคับ"></label>
      <div id="flLinkedNote" class="callout" style="display:none"></div>
      <div id="flEditMsg" class="mute" style="margin-top:8px" role="status"></div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="flCancelEdit">ยกเลิก</button>
        <button type="submit" class="on">บันทึกข้อมูล</button>
      </div>
    </form>
  </div>
</div>

<!-- Client Appointment Modal -->
<div id="flApptModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flApptTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="flApptTitle">🤝 บันทึกนัดพบลูกค้า</h2>
      <button type="button" id="flCloseAppt" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="flApptForm">
      <label>หัวข้อการนัดพบ / วัตถุประสงค์ *<input id="flApTitle" type="text" placeholder="เช่น นำเสนอแบบประกันสุขภาพ, เก็บเบี้ยปีต่อ" required></label>
      <div class="two">
        <label>ชื่อลูกค้า<input id="flApClient" type="text" placeholder="เช่น คุณนิดา"></label>
        <label>เบอร์โทร<input id="flApPhone" type="tel" placeholder="ไม่บังคับ"></label>
      </div>
      <div class="two">
        <label>วันที่นัด *<input id="flApDate" type="date" required></label>
        <label>เวลา (ไม่บังคับ)<input id="flApTime" type="time"></label>
      </div>
      <label>สถานที่ / ช่องทางออนไลน์<input id="flApLoc" type="text" placeholder="เช่น ร้านกาแฟ, บ้านลูกค้า, Zoom, LINE"></label>
      <div class="two">
        <label>ขั้นตอนการขาย<select id="flApStage">${Object.entries(APPT_STAGES).map(([k, v]) => `<option value="${k}">${v.icon} ${v.label}</option>`).join('')}</select></label>
        <label>สถานะนัดหมาย<select id="flApStatus">${Object.entries(APPT_STATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
      </div>
      <div class="two">
        <label>คาดการณ์ FYP (บาท)<input id="flApEstFyp" type="number" inputmode="decimal" min="0" step="1" placeholder="ไม่บังคับ"></label>
        <label>เตือนล่วงหน้า (วัน)<select id="flApRemind">${APPT_REMIND_OPTS.map(d => `<option value="${d}">${d === 0 ? 'เฉพาะวันนัด' : `ล่วงหน้า ${d} วัน`}</option>`).join('')}</select></label>
      </div>
      <label>สรุปคุย / สิ่งที่ต้องเตรียม (Next Action)<input id="flApNote" type="text" placeholder="เช่น เตรียมใบเสนอราคาแผน 5M + แบบลดหย่อนภาษี"></label>
      <div id="flApMsg" class="mute" style="margin-top:8px" role="status"></div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="flCancelAppt">ยกเลิก</button>
        <button type="submit" class="on">บันทึกนัดหมาย</button>
      </div>
    </form>
  </div>
</div>

<!-- Mark Received Modal -->
<div id="flRecvModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flRecvTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="flRecvTitle">💰 บันทึกว่าเข้าเป็นรายได้แล้ว</h2>
      <button type="button" id="flCloseRecv" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="flRecvForm">
      <div id="flRecvInfo" class="mini-box" style="margin-bottom:8px"></div>
      <label>ยอดคอมฯ/รายได้ที่เข้าจริงสุทธิ (บาท)<input id="flRecvAmt" type="number" inputmode="decimal" min="0" step="0.01" required></label>
      <div class="fl-actions" style="margin-top:4px">
        <button type="button" id="flWhtFull">เต็มจำนวน</button>
        <button type="button" id="flWht3">หัก ณ ที่จ่าย 3%</button>
        <button type="button" id="flWht5">หัก ณ ที่จ่าย 5%</button>
      </div>
      <div class="two">
        <label>วันที่เงินเข้าจริง<input id="flRecvDate" type="date" required></label>
        <label>ช่องทางรับเงิน<select id="flRecvWay"></select></label>
      </div>
      <label>หมวดรายรับ<select id="flRecvCat"></select></label>
      <label class="check"><input type="checkbox" id="flRecvCreateTx" checked><span><b>สร้างรายการรายรับจริงในบัญชีด้วย (แนะนำ)</b><br><span class="mute">หากจดรายรับก้อนนี้ในแท็บ “บันทึก” ไปแล้ว ให้ติ๊กออกเพื่อไม่ให้นับซ้ำ</span></span></label>
      <div id="flRecvMsg" class="mute" style="margin-top:8px" role="status"></div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="flCancelRecv">ยกเลิก</button>
        <button type="submit" class="on">ยืนยัน: เข้าเป็นรายได้แล้ว</button>
      </div>
    </form>
  </div>
</div>

<!-- Day Bottom Sheet (Tap any date on calendar) -->
<div id="flDaySheet" class="modal-backdrop sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="flDaySheetTitle">
  <div class="modal-box sheet-box">
    <div class="modal-head">
      <h2 id="flDaySheetTitle">📌 วันที่</h2>
      <button type="button" id="flCloseDaySheet" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <div class="fl-day-sheet-actions">
      <button type="button" id="flDsAddNote" class="on">📝 บันทึกส่วนตัว</button>
      <button type="button" id="flDsAddAppt">🤝 นัดลูกค้า</button>
      <button type="button" id="flDsAddCase">💼 เพิ่มงาน</button>
    </div>
    <div id="flDaySheetBody"></div>
  </div>
</div>

<!-- Personal Note Modal -->
<div id="flNoteModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flNoteTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="flNoteTitle">📝 บันทึกส่วนตัว</h2>
      <button type="button" id="flCloseNote" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="flNoteForm">
      <div class="two">
        <label>หมวดหมู่<select id="flNtCat"></select></label>
        <div style="display:flex;align-items:flex-end"><button type="button" id="flOpenCatFromNote" class="sm" style="width:100%;min-height:46px">⚙️ จัดการหมวด</button></div>
      </div>
      <label>หัวข้อบันทึก *<input id="flNtTitle" type="text" placeholder="เช่น ประชุมทีม, ไอเดียคอนเทนต์, จ่ายค่าส่วนกลาง" required></label>
      <div class="two">
        <label>วันที่ *<input id="flNtDate" type="date" required></label>
        <label>เวลา (ไม่บังคับ)<input id="flNtTime" type="time"></label>
      </div>
      <label>รายละเอียดเพิ่มเติม<textarea id="flNtBody" rows="3" style="width:100%;font:inherit;font-size:16px;color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px" placeholder="จดรายละเอียดหรือเช็กลิสต์ที่ต้องการเก็บไว้…"></textarea></label>
      <label class="check"><input type="checkbox" id="flNtIsTodo"><span>ทำเป็นรายการ “สิ่งที่ต้องทำ” (มีช่องติ๊กเสร็จแล้ว)</span></label>
      <div id="flNtMsg" class="mute" style="margin-top:8px" role="status"></div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="flCancelNote">ยกเลิก</button>
        <button type="submit" class="on">บันทึก</button>
      </div>
    </form>
  </div>
</div>

<!-- Custom Note Categories Modal -->
<div id="flCatModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flCatTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="flCatTitle">⚙️ จัดการหมวดหมู่บันทึก</h2>
      <button type="button" id="flCloseCat" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="flCatForm" style="margin-bottom:12px">
      <div class="two">
        <label>ชื่อหมวดหมู่ *<input id="flCatName" type="text" placeholder="เช่น สุขภาพ, อ่านหนังสือ" required></label>
        <label>ไอคอน (Emoji)<input id="flCatIcon" type="text" value="📝" maxlength="4"></label>
      </div>
      <div style="margin-top:8px">
        <span class="mute" style="font-size:.82rem">สีประจำหมวด (แสดงบนปฏิทิน)</span>
        <div id="flCatSwatches" class="fl-cat-swatches"></div>
      </div>
      <div class="two" style="margin-top:10px">
        <button type="button" id="flCatReset">ล้างฟอร์ม</button>
        <button type="submit" id="flCatSubmitBtn" class="on">+ เพิ่มหมวดหมู่</button>
      </div>
    </form>
    <div class="sec-title" style="margin-top:8px">หมวดหมู่ทั้งหมด</div>
    <div id="flCatList"></div>
  </div>
</div>

<!-- Custom Work Categories Modal (for General / Multi-Profession Mode) -->
<div id="flWorkCatModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flWcTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="flWcTitle">⚙️ จัดการกลุ่มงาน / ประเภทรายได้</h2>
      <button type="button" id="flCloseWc" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="flWcForm" style="margin-bottom:12px">
      <div class="two">
        <label>ชื่อกลุ่มงาน *<input id="flWcName" type="text" placeholder="เช่น งานออกแบบ, ขายออนไลน์, เวรคลินิก" required></label>
        <label>ไอคอน (Emoji)<input id="flWcIcon" type="text" value="💼" maxlength="4"></label>
      </div>
      <div style="margin-top:8px">
        <span class="mute" style="font-size:.82rem">สีประจำกลุ่มงาน</span>
        <div id="flWcSwatches" class="fl-cat-swatches"></div>
      </div>
      <label class="check"><input type="checkbox" id="flWcUseComm"><span>คำนวณรายได้จาก % คอมมิชชัน (มียอดขายตั้งต้น × %)</span></label>
      <div class="two" style="margin-top:10px">
        <button type="button" id="flWcReset">ล้างฟอร์ม</button>
        <button type="submit" id="flWcSubmitBtn" class="on">+ เพิ่มกลุ่มงาน</button>
      </div>
    </form>
    <div class="sec-title" style="margin-top:8px">กลุ่มงานทั้งหมด</div>
    <div id="flWcList"></div>
  </div>
</div>

<!-- Workspace Manager Modal (Add/Edit/Delete Workspaces + Feature Toggles + Custom Fields) -->
<div id="flWsModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flWsTitle">
  <div class="modal-box" style="max-width:560px">
    <div class="modal-head">
      <h2 id="flWsTitle">⚙️ จัดการสายงาน (Workspaces)</h2>
      <button type="button" id="flCloseWs" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <div id="flWsList" style="margin-bottom:12px"></div>
    <form id="flWsForm" style="border-top:1px solid var(--line);padding-top:10px">
      <div class="sec-title" id="flWsFormTitle" style="margin-top:0">+ สร้างสายงานใหม่</div>
      <div class="two">
        <label>ชื่อสายงาน *<input id="flWsName" type="text" placeholder="เช่น ขายของ, คลินิก, ออกแบบ" required></label>
        <label>ไอคอน (Emoji)<input id="flWsIcon" type="text" value="💼" maxlength="4"></label>
      </div>
      <label>แม่แบบตั้งต้น (Preset)<select id="flWsPreset">${Object.entries(WORKSPACE_PRESETS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
      <div style="margin-top:8px">
        <span class="mute" style="font-size:.82rem">สีประจำสายงาน (แสดงบนปฏิทินรวม)</span>
        <div id="flWsSwatches" class="fl-cat-swatches"></div>
      </div>
      <div class="sec-title" style="margin:10px 0 4px">เปิด-ปิดฟีเจอร์ในสายงานนี้</div>
      <div class="two">
        <label class="check" style="margin-top:4px"><input type="checkbox" id="flWsFeatAppt"><span>🤝 นัดหมายลูกค้า</span></label>
        <label class="check" style="margin-top:4px"><input type="checkbox" id="flWsFeatComm"><span>📊 คำนวณ % คอมฯ</span></label>
        <label class="check" style="margin-top:4px"><input type="checkbox" id="flWsFeatRen"><span>🔁 แจ้งเตือนปีต่อ</span></label>
        <label class="check" style="margin-top:4px"><input type="checkbox" id="flWsFeatPol"><span>🛡️ ฟิลด์ประกัน (FYP)</span></label>
      </div>
      <label>สถานะงาน (คั่นด้วยลูกน้ำ ,)<input id="flWsStatuses" type="text" placeholder="เช่น รอดำเนินการ, กำลังทำ, เสร็จแล้ว"></label>
      <div class="sec-title" style="margin:10px 0 4px">ฟิลด์กำหนดเอง (Custom Fields)</div>
      <div id="flWsFieldsList"></div>
      <div class="two" style="margin-top:6px">
        <input id="flWsNewFldLbl" type="text" placeholder="ชื่อฟิลด์ใหม่ เช่น เลขพัสดุ, กะเวร">
        <select id="flWsNewFldType"><option value="text">ข้อความ</option><option value="number">ตัวเลข</option><option value="date">วันที่</option><option value="select">ตัวเลือก (Dropdown)</option></select>
      </div>
      <div id="flWsNewFldOptWrap" style="display:none;margin-top:6px">
        <input id="flWsNewFldOpts" type="text" placeholder="ตัวเลือกคั่นด้วยลูกน้ำ เช่น เช้า, บ่าย, ดึก, OT">
      </div>
      <p style="margin:6px 0"><button type="button" id="flWsAddFldBtn" class="sm" style="width:100%">+ เพิ่มฟิลด์ลงสายงานนี้</button></p>
      <div class="two" style="margin-top:12px">
        <button type="button" id="flWsResetBtn">ล้างฟอร์ม</button>
        <button type="submit" id="flWsSubmitBtn" class="on">บันทึกสายงาน</button>
      </div>
    </form>
  </div>
</div>

<!-- Revert Received Modal -->
<div id="flRevertModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="flRevTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="flRevTitle">ย้อนสถานะเป็น “รอเข้า”</h2>
      <button type="button" id="flCloseRev" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <div id="flRevInfo" class="mini-box" style="margin-bottom:10px"></div>
    <div id="flRevActions" style="display:flex;flex-direction:column;gap:8px"></div>
  </div>
</div>`;
    document.body.appendChild(wrap);
  }

  // ---------- Modal Sync & Handlers ----------
  function findWorkCat(wcId) {
    const store = getStore();
    return store.workCats.find(c => c.id === wcId) || store.workCats[0] || DEFAULT_WORK_CATS[0];
  }

  function syncWorkCatSelect(preferId) {
    const sel = document.getElementById('flWorkCatSel');
    if (!sel) return;
    const store = getStore();
    const cur = preferId || sel.value;
    const valid = store.workCats.some(c => c.id === cur) ? cur : (store.workCats[0]?.id || 'wc_proj');
    sel.innerHTML = store.workCats.map(c => `<option value="${B.esc(c.id)}" ${c.id === valid ? 'selected' : ''}>${B.esc(c.icon)} ${B.esc(c.name)}</option>`).join('');
  }

  function renderWorkCatModalContent() {
    const store = getStore();
    document.getElementById('flWcSwatches').innerHTML = NOTE_COLORS.map(hex =>
      `<button type="button" class="fl-cat-swatch${selectedWcColor === hex ? ' on' : ''}" data-fl-wccolor="${hex}" style="background:${hex}" aria-label="${hex}"></button>`
    ).join('');
    document.getElementById('flWcSubmitBtn').textContent = editingWorkCatId ? 'บันทึกการแก้ไขกลุ่มงาน' : '+ เพิ่มกลุ่มงาน';
    document.getElementById('flWcList').innerHTML = store.workCats.map(c => {
      const cnt = store.items.filter(i => i.workCatId === c.id).length;
      const delKey = 'wc:' + c.id;
      return `<div class="fl-cat-row">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1">
          <span class="fl-dot" style="background:${B.esc(c.color)};width:12px;height:12px;flex-shrink:0"></span>
          <div><b>${B.esc(c.icon)} ${B.esc(c.name)}</b> <span class="mute">(${cnt})</span>${c.useComm ? ' <span class="badge">% คอมฯ</span>' : ''}</div>
        </div>
        <div style="display:flex;gap:4px">
          <button type="button" class="sm" data-fl-wcedit="${B.esc(c.id)}">แก้</button>
          ${store.workCats.length > 1 ? `<button type="button" class="sm ${armedDelKey === delKey ? 'danger' : ''}" data-fl-wcdel="${B.esc(c.id)}">${armedDelKey === delKey ? 'ยืนยันลบ' : 'ลบ'}</button>` : ''}
        </div>
      </div>`;
    }).join('');
  }

  function openWorkCatModal() {
    editingWorkCatId = null;
    armedDelKey = null;
    selectedWcColor = NOTE_COLORS[1];
    document.getElementById('flWcName').value = '';
    document.getElementById('flWcIcon').value = '💼';
    document.getElementById('flWcUseComm').checked = false;
    renderWorkCatModalContent();
    document.getElementById('flWorkCatModal').classList.add('show');
  }

  function closeWorkCatModal() {
    document.getElementById('flWorkCatModal').classList.remove('show');
    editingWorkCatId = null;
  }

  function submitWorkCatForm() {
    const name = document.getElementById('flWcName').value.trim();
    const icon = document.getElementById('flWcIcon').value.trim() || '💼';
    const useComm = document.getElementById('flWcUseComm').checked;
    if (!name) return;
    const store = getStore();
    let newId = editingWorkCatId;
    if (editingWorkCatId) {
      const c = store.workCats.find(x => x.id === editingWorkCatId);
      if (c) { c.name = name; c.icon = icon; c.color = selectedWcColor; c.useComm = useComm; }
    } else {
      newId = genId('wc');
      store.workCats.push({ id: newId, name, icon, color: selectedWcColor, useComm });
    }
    editingWorkCatId = null;
    document.getElementById('flWcName').value = '';
    document.getElementById('flWcIcon').value = '💼';
    document.getElementById('flWcUseComm').checked = false;
    commitCfg();
    renderWorkCatModalContent();
    syncWorkCatSelect(newId);
    syncEditTypeUI();
    B.render(1);
    B.status('บันทึกกลุ่มงานแล้ว', 'good');
  }

  function syncItemWsSelect(preferId) {
    const sel = document.getElementById('flItemWsSel');
    if (!sel) return;
    const list = getWorkspaces();
    const cur = preferId || sel.value;
    const valid = list.some(w => w.id === cur) ? cur : (list[0]?.id || 'ws_ins');
    sel.innerHTML = list.map(w => `<option value="${B.esc(w.id)}" ${w.id === valid ? 'selected' : ''}>${B.esc(w.icon)} ${B.esc(w.name)}</option>`).join('');
  }

  function renderCustomFieldsInputs(ws, vals) {
    const box = document.getElementById('flCustomFieldsWrap');
    if (!box) return;
    const fields = ws?.fields || [];
    if (!fields.length) { box.innerHTML = ''; return; }
    const vMap = vals || {};
    box.innerHTML = `<div class="two">` + fields.map(f => {
      const cur = vMap[f.id] ?? '';
      if (f.type === 'select') {
        const optsHtml = `<option value="">— เลือก —</option>` + (f.options || []).map(o => `<option value="${B.esc(o)}" ${o === cur ? 'selected' : ''}>${B.esc(o)}</option>`).join('');
        return `<label>${B.esc(f.label)}<select data-fl-cf="${B.esc(f.id)}">${optsHtml}</select></label>`;
      }
      const tp = f.type === 'number' ? 'number' : (f.type === 'date' ? 'date' : 'text');
      return `<label>${B.esc(f.label)}<input type="${tp}" data-fl-cf="${B.esc(f.id)}" value="${B.esc(cur)}"${f.type === 'number' ? ' inputmode="decimal" step="any"' : ''}></label>`;
    }).join('') + `</div>`;
  }

  function collectCustomFieldsValues() {
    const out = {};
    document.querySelectorAll('#flCustomFieldsWrap [data-fl-cf]').forEach(el => {
      const k = el.getAttribute('data-fl-cf');
      const v = String(el.value || '').trim();
      if (k && v) out[k] = v;
    });
    return out;
  }

  function renderWsDraftFields() {
    const box = document.getElementById('flWsFieldsList');
    if (!box) return;
    if (!wsDraftFields.length) {
      box.innerHTML = '<div class="mute" style="font-size:.8rem">ยังไม่มีฟิลด์กำหนดเอง (ใช้ฟิลด์พื้นฐาน: ชื่องาน, วันที่, ยอดเงิน)</div>';
      return;
    }
    const tpLbl = { text: 'ข้อความ', number: 'ตัวเลข', date: 'วันที่', select: 'ตัวเลือก' };
    box.innerHTML = wsDraftFields.map((f, idx) => `<div class="fl-cat-row" style="padding:5px 0">
      <div style="min-width:0;flex:1;font-size:.84rem"><b>${B.esc(f.label)}</b> <span class="badge">${tpLbl[f.type] || f.type}</span>${f.type === 'select' && f.options?.length ? `<div class="mute" style="font-size:.74rem">${B.esc(f.options.join(', '))}</div>` : ''}</div>
      <button type="button" class="sm bad" data-fl-wsrmfld="${idx}">ลบ</button>
    </div>`).join('');
  }

  function renderWsModalContent() {
    const list = getWorkspaces();
    const store = getStore();
    document.getElementById('flWsList').innerHTML = list.map(w => {
      const cnt = store.items.filter(i => i.wsId === w.id).length;
      const dk = 'ws:' + w.id;
      return `<div class="fl-cat-row">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1">
          <span class="fl-dot" style="background:${B.esc(w.color)};width:12px;height:12px;flex-shrink:0"></span>
          <div><b>${B.esc(w.icon)} ${B.esc(w.name)}</b> <span class="mute">(${cnt} รายการ · ${w.fields.length} ฟิลด์)</span></div>
        </div>
        <div style="display:flex;gap:4px">
          <button type="button" class="sm" data-fl-wsedit="${B.esc(w.id)}">แก้</button>
          ${list.length > 1 ? `<button type="button" class="sm ${armedDelKey === dk ? 'danger' : ''}" data-fl-wsdel="${B.esc(w.id)}">${armedDelKey === dk ? 'ยืนยันลบ' : 'ลบ'}</button>` : ''}
        </div>
      </div>`;
    }).join('');
    document.getElementById('flWsSwatches').innerHTML = NOTE_COLORS.map(hex =>
      `<button type="button" class="fl-cat-swatch${selectedWsColor === hex ? ' on' : ''}" data-fl-wscolor="${hex}" style="background:${hex}" aria-label="${hex}"></button>`
    ).join('');
    document.getElementById('flWsFormTitle').textContent = editingWsId ? '✏️ แก้ไขสายงาน' : '+ สร้างสายงานใหม่';
    document.getElementById('flWsSubmitBtn').textContent = editingWsId ? 'บันทึกการแก้ไขสายงาน' : '+ เพิ่มสายงาน';
    renderWsDraftFields();
  }

  function applyPresetToWsForm(presetKey) {
    const p = WORKSPACE_PRESETS[presetKey] || WORKSPACE_PRESETS.sales;
    document.getElementById('flWsFeatAppt').checked = !!p.features.appointments;
    document.getElementById('flWsFeatComm').checked = !!p.features.commission;
    document.getElementById('flWsFeatRen').checked = !!p.features.renewal;
    document.getElementById('flWsFeatPol').checked = !!p.features.policyFields;
    document.getElementById('flWsStatuses').value = p.statuses.join(', ');
    wsDraftFields = p.fields.map(f => ({ ...f, options: [...(f.options || [])] }));
    renderWsDraftFields();
  }

  function openWsModal(editId = null) {
    armedDelKey = null;
    const w = editId ? findWorkspace(editId) : null;
    editingWsId = w ? w.id : null;
    selectedWsColor = w ? w.color : NOTE_COLORS[0];
    document.getElementById('flWsName').value = w ? w.name : '';
    document.getElementById('flWsIcon').value = w ? w.icon : '💼';
    document.getElementById('flWsPreset').value = w ? (w.preset || 'sales') : 'sales';
    if (w) {
      document.getElementById('flWsFeatAppt').checked = !!w.features.appointments;
      document.getElementById('flWsFeatComm').checked = !!w.features.commission;
      document.getElementById('flWsFeatRen').checked = !!w.features.renewal;
      document.getElementById('flWsFeatPol').checked = !!w.features.policyFields;
      document.getElementById('flWsStatuses').value = (w.statuses || []).join(', ');
      wsDraftFields = (w.fields || []).map(f => ({ ...f, options: [...(f.options || [])] }));
    } else {
      applyPresetToWsForm('sales');
    }
    renderWsModalContent();
    document.getElementById('flWsModal').classList.add('show');
  }

  function closeWsModal() {
    document.getElementById('flWsModal').classList.remove('show');
    editingWsId = null;
  }

  function submitWsForm() {
    const name = document.getElementById('flWsName').value.trim();
    if (!name) return;
    const icon = document.getElementById('flWsIcon').value.trim() || '💼';
    const preset = document.getElementById('flWsPreset').value;
    const features = {
      appointments: document.getElementById('flWsFeatAppt').checked,
      commission: document.getElementById('flWsFeatComm').checked,
      renewal: document.getElementById('flWsFeatRen').checked,
      policyFields: document.getElementById('flWsFeatPol').checked
    };
    const statuses = document.getElementById('flWsStatuses').value.split(',').map(s => s.trim()).filter(Boolean);
    const store = getStore();
    const entry = {
      id: editingWsId || genId('ws'),
      name, icon, color: selectedWsColor, preset, features,
      statuses: statuses.length ? statuses : ['รอดำเนินการ', 'เสร็จแล้ว'],
      fields: wsDraftFields.map(f => ({ ...f, options: [...(f.options || [])] }))
    };
    const idx = editingWsId ? store.workspaces.findIndex(x => x.id === editingWsId) : -1;
    if (idx >= 0) store.workspaces[idx] = entry;
    else store.workspaces.push(entry);
    commitCfg();
    closeWsModal();
    activeWsTab = entry.id;
    B.render(1);
    B.status(idx >= 0 ? `อัปเดตสายงาน "${entry.name}" แล้ว` : `สร้างสายงาน "${entry.name}" แล้ว`, 'good');
  }

  function syncEditTypeUI() {
    const genMode = isGeneralMode();
    const rTabs = document.getElementById('flRtypeTabs');
    const wcRow = document.getElementById('flGenWorkCatRow');
    if (rTabs) rTabs.style.display = genMode ? 'none' : 'grid';
    if (wcRow) wcRow.style.display = genMode ? 'grid' : 'none';

    document.getElementById('flRtypeNew').className = editRecordType === 'new' ? 'on' : '';
    document.getElementById('flRtypeRen').className = editRecordType === 'renewal' ? 'on' : '';
    document.getElementById('flRtypeOth').className = editRecordType === 'other' ? 'on' : '';

    const insMeta = document.getElementById('flInsMeta');
    const otherWrap = document.getElementById('flOtherAmtWrap');
    const stageWrap = document.getElementById('flStageWrap');
    const yearWrap = document.getElementById('flYearWrap');
    const sumWrap = document.getElementById('flSumWrap');

    const selWs = findWorkspace(document.getElementById('flItemWsSel')?.value);
    const isPolWs = !!selWs.features.policyFields;
    const useCommWs = !!selWs.features.commission;
    if (rTabs) rTabs.style.display = isPolWs ? 'grid' : 'none';
    if (wcRow) wcRow.style.display = 'none';
    const csWrap = document.getElementById('flCustomStatusWrap');
    if (csWrap) csWrap.style.display = (!isPolWs && selWs.statuses?.length) ? 'block' : 'none';

    if (!isPolWs) {
      editRecordType = useCommWs ? 'new' : 'other';
      insMeta.style.display = useCommWs ? 'block' : 'none';
      otherWrap.style.display = useCommWs ? 'none' : 'block';
      document.getElementById('flTitleLbl').textContent = 'ชื่องาน / รายการ *';
      document.getElementById('flDueLbl').textContent = 'วันที่ / ครบกำหนด *';
      document.getElementById('flPayLbl').textContent = 'คาดว่าเงินเข้าวันที่';
      document.getElementById('flWorkDoneLbl').textContent = 'ทำงาน/ส่งมอบเสร็จแล้ว';
      if (useCommWs) {
        stageWrap.style.display = 'none';
        yearWrap.style.display = 'none';
        sumWrap.style.display = 'none';
        document.getElementById('flPremLbl').textContent = 'ยอดขาย / มูลค่างานตั้งต้น (บาท)';
        document.getElementById('flRateLbl').textContent = '% คอมมิชชัน / ส่วนแบ่ง';
        document.getElementById('flAmtLbl').textContent = 'รายได้คาดว่าจะได้รับ (บาท)';
        document.getElementById('flRatePresets').innerHTML =
          `<span class="mute" style="font-size:.75rem;align-self:center;margin-right:2px">เลือก % เร็ว:</span>` +
          FYC_RATE_PRESETS.map(r => `<button type="button" data-fl-rate="${r}">${r}%</button>`).join('');
      }
      document.getElementById('flAmt').required = false;
      document.getElementById('flOtherAmt').required = !useCommWs;
      return;
    }

    if (editRecordType === 'other') {
      insMeta.style.display = 'none';
      otherWrap.style.display = 'block';
      document.getElementById('flTitleLbl').textContent = 'ชื่องาน / รายละเอียดรายได้ *';
      document.getElementById('flDueLbl').textContent = 'กำหนดส่งงาน/วันครบกำหนด *';
      document.getElementById('flPayLbl').textContent = 'คาดว่าเงินเข้าวันที่';
      document.getElementById('flWorkDoneLbl').textContent = 'ทำงานเสร็จแล้ว (เหลือเตือนเฉพาะวันรับเงิน)';
      document.getElementById('flAmt').required = false;
      document.getElementById('flOtherAmt').required = true;
    } else {
      insMeta.style.display = 'block';
      otherWrap.style.display = 'none';
      document.getElementById('flAmt').required = false;
      document.getElementById('flOtherAmt').required = false;

      const isNew = editRecordType === 'new';
      stageWrap.style.display = 'block';
      yearWrap.style.display = 'block';
      sumWrap.style.display = isNew ? 'block' : 'none';
      document.getElementById('flTitleLbl').textContent = isNew ? 'แบบประกัน / ชื่อแผน *' : 'แบบประกันที่ต่ออายุ *';
      document.getElementById('flPremLbl').textContent = isNew ? 'FYP เบี้ยประกันปีแรก (บาท)' : 'เบี้ยปีต่ออายุ (บาท)';
      document.getElementById('flRateLbl').textContent = isNew ? '% คอมมิชชัน FYC' : '% คอมมิชชัน RYC';
      document.getElementById('flAmtLbl').textContent = isNew ? 'FYC คาดว่าจะได้รับ (บาท)' : 'RYC คาดว่าจะได้รับ (บาท)';
      document.getElementById('flDueLbl').textContent = isNew ? 'วันออก/ยื่นใบคำขอ *' : 'วันครบกำหนดชำระเบี้ยปีต่อ *';
      document.getElementById('flPayLbl').textContent = isNew ? 'คาดว่า FYC เข้าวันที่' : 'คาดว่า RYC เข้าวันที่';
      document.getElementById('flWorkDoneLbl').textContent = isNew
        ? 'ส่งมอบกรมธรรม์/อนุมัติแล้ว (เหลือเตือนเฉพาะวัน FYC เข้า)'
        : 'แจ้งเตือนลูกค้า/เก็บเบี้ยแล้ว (เหลือเตือนเฉพาะวัน RYC เข้า)';

      const presets = isNew ? FYC_RATE_PRESETS : RYC_RATE_PRESETS;
      document.getElementById('flRatePresets').innerHTML =
        `<span class="mute" style="font-size:.75rem;align-self:center;margin-right:2px">เลือก % เร็ว:</span>` +
        presets.map(r => `<button type="button" data-fl-rate="${r}">${r}%</button>`).join('');
    }
  }

  function recalcCommissionFromRate() {
    if (editRecordType === 'other') return;
    const prem = Math.max(0, +document.getElementById('flPremium').value || 0);
    const rateRaw = document.getElementById('flCommRate').value;
    if (prem > 0 && rateRaw !== '' && +rateRaw >= 0) {
      document.getElementById('flAmt').value = round2(prem * (+rateRaw) / 100);
    }
  }

  function openEditModal(id, prefillDate, prefillObj) {
    armedDelKey = null;
    const store = getStore();
    const it = id ? store.items.find(x => x.id === id) : null;
    const pf = prefillObj || null;
    editingId = it ? it.id : null;
    editClientId = it ? (it.clientId || '') : (pf?.clientId || '');
    editFromApptId = pf?.fromApptId || null;

    editRecordType = it ? it.recordType : (pf?.recordType || 'new');
    const titleWs = findWorkspace(it ? it.wsId : (pf?.wsId || (activeWsTab !== 'cal' ? activeWsTab : getWorkspaces()[0]?.id || 'ws_ins')));
    document.getElementById('flEditTitle').textContent = it
      ? `แก้ไขรายการ (${titleWs.icon} ${titleWs.name})`
      : (pf?.mode === 'renewalNext' ? '🔁 สร้างกำหนดต่ออายุ RYC ปีถัดไป' : (pf?.fromApptId ? '🔄 เปิดงานจากนัดหมาย' : `${titleWs.icon} เพิ่มรายการ${titleWs.name}`));

    const td = B.today();
    const dDefault = pf?.dueDate || (prefillDate && isIsoDate(prefillDate) ? prefillDate : (selectedDay && selectedDay.startsWith(B.getMonth()) ? selectedDay : td));
    const dr = store.defaultRates || { fycRate: 20, rycRate: 5 };

    document.getElementById('flTitle').value = it ? it.title : (pf?.title || '');
    document.getElementById('flClient').value = it ? it.client : (pf?.client || '');
    document.getElementById('flPhone').value = it ? (it.phone || '') : (pf?.phone || '');
    document.getElementById('flPolicyNo').value = it ? (it.policyNo || '') : (pf?.policyNo || '');
    document.getElementById('flPayMode').value = it ? (it.payMode || 'รายปี') : (pf?.payMode || 'รายปี');
    document.getElementById('flPolicyStage').value = it ? (it.policyStage || 'submitted') : (pf?.policyStage || (editRecordType === 'renewal' ? 'issued' : 'submitted'));
    document.getElementById('flPolicyYear').value = it ? (it.policyYear || 1) : (pf?.policyYear || (editRecordType === 'renewal' ? 2 : 1));
    document.getElementById('flSumAssured').value = it ? (it.sumAssured || '') : (pf?.sumAssured || '');
    document.getElementById('flPremium').value = it ? (it.premium || '') : (pf?.premium || '');

    const defRate = editRecordType === 'new' ? dr.fycRate : (editRecordType === 'renewal' ? dr.rycRate : '');
    const rateVal = it ? (it.commRate != null ? it.commRate : '') : (pf?.commRate != null ? pf.commRate : defRate);
    document.getElementById('flCommRate').value = rateVal;

    const amtVal = it ? it.amt : (pf?.amt != null ? pf.amt : '');
    document.getElementById('flAmt').value = amtVal;
    document.getElementById('flOtherAmt').value = it ? it.amt : (pf?.amt != null ? pf.amt : '');

    if (!it && editRecordType !== 'other' && amtVal === '' && +document.getElementById('flPremium').value > 0 && rateVal !== '') {
      document.getElementById('flAmt').value = round2(+document.getElementById('flPremium').value * (+rateVal) / 100);
    }

    document.getElementById('flDueDate').value = it ? it.dueDate : dDefault;
    document.getElementById('flPayDate').value = it ? (it.payDate || '') : (pf?.payDate || '');
    document.getElementById('flRemind').value = String(it ? it.remindDays : (pf?.remindDays != null ? pf.remindDays : (editRecordType === 'renewal' ? 14 : 3)));
    document.getElementById('flWorkDone').checked = !!(it && it.workDone);
    document.getElementById('flNote').value = it ? (it.note || '') : (pf?.note || '');

    const ways = B.getWays();
    const curWay = it ? it.way : (pf?.way || ways[0]);
    const wayOpts = ways.includes(curWay) ? ways : [...ways, curWay];
    document.getElementById('flWay').innerHTML = wayOpts.map(w => `<option value="${B.esc(w)}" ${w === curWay ? 'selected' : ''}>${B.esc(w)}</option>`).join('');

    const incCats = B.getIncomeCats();
    const curCat = it ? it.cat : (incCats.includes('งานเสริม/ฟรีแลนซ์') ? 'งานเสริม/ฟรีแลนซ์' : incCats[0]);
    const catOpts = incCats.includes(curCat) ? incCats : [...incCats, curCat];
    document.getElementById('flCat').innerHTML = catOpts.map(c => `<option value="${B.esc(c)}" ${c === curCat ? 'selected' : ''}>${B.esc(c)}</option>`).join('');

    const linkedBox = document.getElementById('flLinkedNote');
    if (it && it.status === 'received' && it.txId) {
      const ltx = findLinkedTx(it);
      if (ltx) {
        linkedBox.style.display = 'block';
        linkedBox.innerHTML = `รายการนี้เข้าเป็นรายได้แล้ว (${B.fmt(ltx.amt)} ฿ · ${B.esc(ltx.date)}) — หากต้องการแก้ยอดรับจริงในบัญชี <button type="button" class="sm" data-fl-editlinked="${B.esc(ltx.id)}" style="min-height:28px;padding:2px 8px;margin-left:4px">แก้ไขรายการรายรับ</button>`;
      } else {
        linkedBox.style.display = 'none';
      }
    } else {
      linkedBox.style.display = 'none';
    }

    const initWsId = it ? it.wsId : (pf?.wsId || (activeWsTab !== 'cal' ? activeWsTab : getWorkspaces()[0]?.id || 'ws_ins'));
    syncItemWsSelect(initWsId);
    const curWsObj = findWorkspace(initWsId);
    const csSel = document.getElementById('flCustomStatusSel');
    if (csSel) {
      const curSt = it ? (it.customStatus || curWsObj.statuses[0] || '') : (curWsObj.statuses[0] || '');
      csSel.innerHTML = (curWsObj.statuses || []).map(s => `<option value="${B.esc(s)}" ${s === curSt ? 'selected' : ''}>${B.esc(s)}</option>`).join('');
    }
    renderCustomFieldsInputs(curWsObj, it?.customValues || {});
    syncEditTypeUI();
    document.getElementById('flEditMsg').textContent = '';
    document.getElementById('flEditModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('flTitle').focus(); } catch (e) {} }, 50);
  }

  function closeEditModal() {
    document.getElementById('flEditModal').classList.remove('show');
    editingId = null;
    editFromApptId = null;
  }

  function submitEditForm() {
    const title = document.getElementById('flTitle').value.trim();
    const dueDate = document.getElementById('flDueDate').value;
    const payDate = document.getElementById('flPayDate').value;
    const msgEl = document.getElementById('flEditMsg');

    const isOther = editRecordType === 'other';
    const premium = isOther ? 0 : Math.max(0, round2(+document.getElementById('flPremium').value || 0));
    const rateRaw = isOther ? '' : document.getElementById('flCommRate').value;
    const commRate = (!isOther && rateRaw !== '') ? Math.max(0, Math.min(200, round2(+rateRaw || 0))) : null;
    const rawAmtStr = document.getElementById('flAmt').value.trim();
    const amt = isOther
      ? round2(+document.getElementById('flOtherAmt').value)
      : round2(rawAmtStr !== '' ? +rawAmtStr : (premium > 0 && commRate != null ? premium * commRate / 100 : 0));

    if (!title || !isIsoDate(dueDate)) {
      msgEl.textContent = 'กรอกชื่อแผน/งาน และวันที่ให้ถูกต้อง';
      msgEl.className = 'bad';
      return;
    }
    if (isOther && !(Number.isFinite(amt) && amt > 0)) {
      msgEl.textContent = 'กรอกจำนวนเงินรายได้มากกว่า 0';
      msgEl.className = 'bad';
      return;
    }
    if (!isOther && amt <= 0 && !(editRecordType === 'new' && premium > 0)) {
      msgEl.textContent = 'กรอกเบี้ยประกัน (FYP/ปีต่อ) หรือจำนวนค่าคอมมิชชัน';
      msgEl.className = 'bad';
      return;
    }
    if (payDate && !isIsoDate(payDate)) {
      msgEl.textContent = 'รูปแบบวันที่คาดว่าค่าคอมฯ เข้าไม่ถูกต้อง';
      msgEl.className = 'bad';
      return;
    }

    const store = getStore();
    const idx = editingId ? store.items.findIndex(x => x.id === editingId) : -1;
    const prev = idx >= 0 ? { ...store.items[idx] } : null;

    const entry = {
      id: prev ? prev.id : genId('fl'),
      recordType: editRecordType,
      title,
      client: document.getElementById('flClient').value.trim(),
      phone: document.getElementById('flPhone').value.trim(),
      policyNo: isOther ? '' : document.getElementById('flPolicyNo').value.trim(),
      payMode: isOther ? 'รายปี' : document.getElementById('flPayMode').value,
      policyYear: isOther ? 1 : Math.max(1, Math.min(99, Math.floor(+document.getElementById('flPolicyYear').value || 1))),
      sumAssured: editRecordType === 'new' ? Math.max(0, round2(+document.getElementById('flSumAssured').value || 0)) : 0,
      premium,
      amt: Math.max(0, amt),
      dueDate,
      payDate: payDate || '',
      status: prev ? prev.status : 'pending',
      policyStage: isOther ? 'issued' : document.getElementById('flPolicyStage').value,
      receivedDate: prev ? (prev.receivedDate || '') : '',
      cat: document.getElementById('flCat').value,
      way: document.getElementById('flWay').value,
      txId: prev ? (prev.txId || '') : '',
      workDone: document.getElementById('flWorkDone').checked,
      remindDays: Math.max(0, Math.min(60, Math.floor(+document.getElementById('flRemind').value || 0))),
      note: document.getElementById('flNote').value.trim()
    };
    const linkedCl = (entry.client && window.SearchCRM?.ensureClientByName) ? window.SearchCRM.ensureClientByName(entry.client, entry.phone, true) : null;
    if (linkedCl) entry.clientId = linkedCl.id;
    else if (editClientId) entry.clientId = editClientId;
    entry.wsId = document.getElementById('flItemWsSel')?.value || (prev?.wsId) || getWorkspaces()[0]?.id || 'ws_ins';
    const csVal = document.getElementById('flCustomStatusSel')?.value;
    if (!findWorkspace(entry.wsId).features.policyFields && csVal) entry.customStatus = csVal;
    const cfVals = collectCustomFieldsValues();
    if (Object.keys(cfVals).length) entry.customValues = cfVals;
    if (commRate != null) entry.commRate = commRate;
    if (prev && prev.receivedAmt) entry.receivedAmt = prev.receivedAmt;

    if (idx >= 0) store.items[idx] = entry;
    else store.items.push(entry);

    if (editFromApptId) {
      const ap = store.appointments.find(a => a.id === editFromApptId);
      if (ap) {
        ap.status = 'done';
        ap.convertedItemId = entry.id;
      }
    }

    selectedDay = calMode === 'pay' ? (entry.payDate || entry.dueDate) : entry.dueDate;
    commitCfg();
    closeEditModal();
    B.render(1);
    const lapsedWarn = (prev && prev.status === 'received' && prev.txId && entry.policyStage === 'lapsed')
      ? ' · ⚠️ เคสนี้เคยลงรายรับในบัญชีแล้ว (ตรวจ/ลบในแท็บรายการหากต้องคืนค่าคอมฯ)' : '';
    B.status((idx >= 0 ? `แก้ไข "${entry.title}" แล้ว` : `บันทึก "${entry.title}" แล้ว`) + lapsedWarn, lapsedWarn ? 'warn' : 'good');
  }

  function openRenewalFromItem(id) {
    const it = getStore().items.find(x => x.id === id);
    if (!it) return;
    const dr = getStore().defaultRates || { fycRate: 20, rycRate: 5 };
    const stepMap = { 'รายปี': 12, 'ราย 6 เดือน': 6, 'ราย 3 เดือน': 3, 'รายเดือน': 1 };
    const stepM = stepMap[it.payMode] || 12;
    const nextDueDate = stepM === 12 ? addYearsIso(it.dueDate, 1) : addMonthsClampedIso(it.dueDate, stepM);
    const nextYear = stepM === 12 ? (it.policyYear || 1) + 1 : Math.max(2, it.policyYear || 2);
    const prem = it.premium || 0;
    openEditModal(null, nextDueDate, {
      mode: 'renewalNext',
      recordType: 'renewal',
      title: it.title,
      clientId: it.clientId || '',
      client: it.client,
      phone: it.phone || '',
      policyNo: it.policyNo || '',
      payMode: it.payMode || 'รายปี',
      policyYear: nextYear,
      premium: prem,
      commRate: dr.rycRate,
      amt: prem > 0 ? round2(prem * dr.rycRate / 100) : '',
      dueDate: nextDueDate,
      policyStage: 'issued',
      remindDays: 14,
      note: stepM === 12 ? `ต่ออายุปีที่ ${nextYear}` : `งวดถัดไป (${it.payMode})`
    });
  }

  function openApptModal(id, prefillDate, prefillObj) {
    armedDelKey = null;
    const store = getStore();
    const ap = id ? store.appointments.find(x => x.id === id) : null;
    const pf = prefillObj || null;
    editingApptId = ap ? ap.id : null;
    editApptClientId = ap ? (ap.clientId || '') : (pf?.clientId || '');
    editingApptWsId = ap ? (ap.wsId || 'ws_ins') : (pf?.wsId || (activeWsTab !== 'cal' ? activeWsTab : getWorkspaces()[0]?.id || 'ws_ins'));

    document.getElementById('flApptTitle').textContent = ap ? 'แก้ไขนัดพบลูกค้า' : '🤝 บันทึกนัดพบลูกค้า';
    const td = B.today();
    const dDefault = prefillDate && isIsoDate(prefillDate) ? prefillDate : (selectedDay && selectedDay.startsWith(B.getMonth()) ? selectedDay : td);

    document.getElementById('flApTitle').value = ap ? ap.title : (pf?.title || '');
    document.getElementById('flApClient').value = ap ? ap.client : (pf?.client || '');
    document.getElementById('flApPhone').value = ap ? (ap.phone || '') : (pf?.phone || '');
    document.getElementById('flApDate').value = ap ? ap.date : dDefault;
    document.getElementById('flApTime').value = ap ? (ap.time || '') : '';
    document.getElementById('flApLoc').value = ap ? (ap.location || '') : '';
    document.getElementById('flApStage').value = ap ? ap.stage : 'present';
    document.getElementById('flApStatus').value = ap ? ap.status : 'planned';
    document.getElementById('flApEstFyp').value = ap && ap.estFyp > 0 ? ap.estFyp : '';
    document.getElementById('flApRemind').value = String(ap ? ap.remindDays : 1);
    document.getElementById('flApNote').value = ap ? (ap.note || '') : '';
    document.getElementById('flApMsg').textContent = '';

    document.getElementById('flApptModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('flApTitle').focus(); } catch (e) {} }, 50);
  }

  function closeApptModal() {
    document.getElementById('flApptModal').classList.remove('show');
    editingApptId = null;
  }

  function submitApptForm() {
    const title = document.getElementById('flApTitle').value.trim();
    const date = document.getElementById('flApDate').value;
    const time = document.getElementById('flApTime').value;
    const msgEl = document.getElementById('flApMsg');
    if (!title || !isIsoDate(date)) {
      msgEl.textContent = 'กรอกหัวข้อการนัดพบและวันที่ให้ถูกต้อง';
      msgEl.className = 'bad';
      return;
    }
    if (time && !isTime(time)) {
      msgEl.textContent = 'รูปแบบเวลาไม่ถูกต้อง';
      msgEl.className = 'bad';
      return;
    }

    const store = getStore();
    const idx = editingApptId ? store.appointments.findIndex(x => x.id === editingApptId) : -1;
    const prev = idx >= 0 ? { ...store.appointments[idx] } : null;

    const entry = {
      id: prev ? prev.id : genId('ap'),
      title,
      client: document.getElementById('flApClient').value.trim(),
      phone: document.getElementById('flApPhone').value.trim(),
      date,
      time: time || '',
      location: document.getElementById('flApLoc').value.trim(),
      stage: document.getElementById('flApStage').value,
      status: document.getElementById('flApStatus').value,
      estFyp: Math.max(0, round2(+document.getElementById('flApEstFyp').value || 0)),
      remindDays: Math.max(0, Math.min(30, Math.floor(+document.getElementById('flApRemind').value || 0))),
      note: document.getElementById('flApNote').value.trim(),
      wsId: editingApptWsId || 'ws_ins'
    };
    const linkedApCl = (entry.client && window.SearchCRM?.ensureClientByName) ? window.SearchCRM.ensureClientByName(entry.client, entry.phone, true) : null;
    if (linkedApCl) entry.clientId = linkedApCl.id;
    else if (editApptClientId) entry.clientId = editApptClientId;
    if (prev?.convertedItemId) entry.convertedItemId = prev.convertedItemId;

    if (idx >= 0) store.appointments[idx] = entry;
    else store.appointments.push(entry);

    selectedDay = entry.date;
    commitCfg();
    closeApptModal();
    B.render(1);
    B.status(idx >= 0 ? `แก้ไขนัดพบ "${entry.client || entry.title}" แล้ว` : `บันทึกนัดพบ "${entry.client || entry.title}" แล้ว`, 'good');
  }

  function openConvertAppt(id) {
    const ap = getStore().appointments.find(x => x.id === id);
    if (!ap) return;
    const dr = getStore().defaultRates || { fycRate: 20, rycRate: 5 };
    const prem = ap.estFyp > 0 ? ap.estFyp : '';
    openEditModal(null, ap.date, {
      fromApptId: ap.id,
      recordType: 'new',
      title: ap.title,
      clientId: ap.clientId || '',
      client: ap.client,
      phone: ap.phone || '',
      premium: prem,
      commRate: dr.fycRate,
      amt: prem ? round2(prem * dr.fycRate / 100) : '',
      dueDate: B.today(),
      policyStage: 'submitted',
      note: ap.note || ''
    });
  }

  function openRecvModal(id) {
    const it = getStore().items.find(x => x.id === id);
    if (!it) return;
    recvId = it.id;
    const rt = RECORD_TYPES[it.recordType] || RECORD_TYPES.other;
    document.getElementById('flRecvInfo').innerHTML = `
      <b>${rt.icon} ${B.esc(it.title)}</b>${it.client ? ` <span class="mute">(${B.esc(it.client)})</span>` : ''}
      <div class="mute">${it.premium > 0 ? `${it.recordType === 'renewal' ? 'เบี้ยปีต่อ' : 'FYP'}: ${B.fmt(it.premium)} ฿ · ` : ''}ค่าคอมฯ/เป้า: <b>${B.fmt(it.amt)} ฿</b></div>`;
    document.getElementById('flRecvAmt').value = it.amt > 0 ? it.amt : '';
    document.getElementById('flRecvDate').value = B.today();
    document.getElementById('flRecvCreateTx').checked = true;

    const ways = B.getWays();
    const wayOpts = ways.includes(it.way) ? ways : [...ways, it.way];
    document.getElementById('flRecvWay').innerHTML = wayOpts.map(w => `<option value="${B.esc(w)}" ${w === it.way ? 'selected' : ''}>${B.esc(w)}</option>`).join('');

    const incCats = B.getIncomeCats();
    const curCat = incCats.includes(it.cat) ? it.cat : (incCats.includes('งานเสริม/ฟรีแลนซ์') ? 'งานเสริม/ฟรีแลนซ์' : incCats[0]);
    const catOpts = incCats.includes(curCat) ? incCats : [...incCats, curCat];
    document.getElementById('flRecvCat').innerHTML = catOpts.map(c => `<option value="${B.esc(c)}" ${c === curCat ? 'selected' : ''}>${B.esc(c)}</option>`).join('');

    document.getElementById('flRecvMsg').textContent = '';
    document.getElementById('flRecvModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('flRecvAmt').focus(); } catch (e) {} }, 50);
  }

  function closeRecvModal() {
    document.getElementById('flRecvModal').classList.remove('show');
    recvId = null;
  }

  function submitRecvForm() {
    const it = getStore().items.find(x => x.id === recvId);
    if (!it) { closeRecvModal(); return; }
    const amt = round2(+document.getElementById('flRecvAmt').value);
    const date = document.getElementById('flRecvDate').value;
    const msgEl = document.getElementById('flRecvMsg');

    if (!(Number.isFinite(amt) && amt > 0) || !isIsoDate(date)) {
      msgEl.textContent = 'กรอกยอดรับจริงมากกว่า 0 และเลือกวันที่ให้ถูกต้อง';
      msgEl.className = 'bad';
      return;
    }

    const prevItem = { ...it };
    const cat = document.getElementById('flRecvCat').value;
    const way = document.getElementById('flRecvWay').value;
    const createTx = document.getElementById('flRecvCreateTx').checked;

    let createdTxId = '';
    if (createTx) {
      const tag = it.recordType === 'new' ? '[FYC]' : (it.recordType === 'renewal' ? '[RYC]' : '');
      const note = [tag, it.title, it.client ? `(${it.client})` : '', it.policyNo ? `#${it.policyNo}` : '', (it.amt > 0 && amt !== it.amt) ? `[ก่อนหัก ${B.fmt(it.amt)}]` : ''].filter(Boolean).join(' ');
      const newTx = B.addIncomeTx({ date, cat, amt, way, note, flId: it.id });
      createdTxId = newTx.id;
    }

    it.status = 'received';
    it.policyStage = 'issued';
    it.receivedDate = date;
    it.receivedAmt = amt;
    it.workDone = true;
    it.cat = cat;
    it.way = way;
    it.txId = createdTxId;

    selectedDay = date;
    commitCfg();
    closeRecvModal();
    B.render(1);
    B.showUndo(
      { type: 'freelance', sub: 'revertRecv', prevItem, createdTxId },
      `รับรายได้ "${it.client || it.title}" ${B.fmt(amt)} ฿ แล้ว`
    );
  }

  function openRevertModal(id) {
    const it = getStore().items.find(x => x.id === id);
    if (!it) return;
    revertId = it.id;
    const ltx = findLinkedTx(it);
    document.getElementById('flRevInfo').innerHTML = `
      <b>${B.esc(it.title)}</b>${it.client ? ` · ${B.esc(it.client)}` : ''}
      <div class="mute">สถานะปัจจุบัน: เข้าแล้ว (${B.fmt(itemActualAmt(it))} ฿${it.receivedDate ? ' · ' + B.esc(B.fmtThaiDate(it.receivedDate)) : ''})</div>
      ${ltx ? `<div class="warn" style="margin-top:4px">พบรายการรายรับที่ผูกไว้ในบัญชี: ${B.fmt(ltx.amt)} ฿ (${B.esc(ltx.date)})</div>` : `<div class="mute" style="margin-top:4px">ไม่มีรายการรายรับที่ผูกค้างอยู่ในบัญชี</div>`}`;

    document.getElementById('flRevActions').innerHTML = ltx
      ? `<button type="button" id="flRevBoth" class="danger">ย้อนเป็น “รอเข้า” + ลบรายรับที่ผูกไว้ด้วย</button>
         <button type="button" id="flRevOnly">ย้อนสถานะอย่างเดียว (เก็บรายรับในบัญชีไว้)</button>
         <button type="button" id="flRevCancel">ยกเลิก</button>`
      : `<button type="button" id="flRevOnly" class="on">ยืนยันย้อนสถานะเป็น “รอเข้า”</button>
         <button type="button" id="flRevCancel">ยกเลิก</button>`;

    document.getElementById('flRevertModal').classList.add('show');
  }

  function closeRevertModal() {
    document.getElementById('flRevertModal').classList.remove('show');
    revertId = null;
  }

  function doRevert(deleteLinkedTx) {
    const it = getStore().items.find(x => x.id === revertId);
    if (!it) { closeRevertModal(); return; }
    const prevItem = { ...it };
    let removedTx = null;
    if (deleteLinkedTx && it.txId) removedTx = B.deleteTxById(it.txId);
    it.status = 'pending';
    it.receivedDate = '';
    delete it.receivedAmt;
    it.txId = '';

    commitCfg();
    closeRevertModal();
    B.render(1);
    B.showUndo(
      { type: 'freelance', sub: 'restoreRecv', prevItem, removedTx },
      `ย้อน "${it.title}" เป็น “รอเข้า” แล้ว`
    );
  }

  function applyUndo(item) {
    const store = getStore();
    if (item.sub === 'revertRecv') {
      const idx = store.items.findIndex(x => x.id === item.prevItem.id);
      if (idx >= 0) store.items[idx] = { ...item.prevItem };
      if (item.createdTxId) B.deleteTxById(item.createdTxId);
      commitCfg();
      B.render(1);
      B.status(`เลิกทำ: "${item.prevItem.title}" กลับเป็นรอเข้าแล้ว`, 'good');
    } else if (item.sub === 'restoreRecv') {
      const idx = store.items.findIndex(x => x.id === item.prevItem.id);
      if (idx >= 0) store.items[idx] = { ...item.prevItem };
      if (item.removedTx) B.restoreTxObj(item.removedTx);
      commitCfg();
      B.render(1);
      B.status(`เลิกทำ: คืนสถานะเข้าแล้วให้ "${item.prevItem.title}"`, 'good');
    } else if (item.sub === 'restoreItem') {
      if (!store.items.some(x => x.id === item.prevItem.id)) {
        store.items.splice(Math.min(item.index, store.items.length), 0, { ...item.prevItem });
      }
      commitCfg();
      B.render(1);
      B.status(`กู้คืนรายการ "${item.prevItem.title}" แล้ว`, 'good');
    } else if (item.sub === 'restoreAppt') {
      if (!store.appointments.some(x => x.id === item.prevAppt.id)) {
        store.appointments.splice(Math.min(item.index, store.appointments.length), 0, { ...item.prevAppt });
      }
      commitCfg();
      B.render(1);
      B.status(`กู้คืนนัดพบ "${item.prevAppt.client || item.prevAppt.title}" แล้ว`, 'good');
    } else if (item.sub === 'restoreNote') {
      if (!store.notes.some(x => x.id === item.prevNote.id)) {
        store.notes.splice(Math.min(item.index, store.notes.length), 0, { ...item.prevNote });
      }
      commitCfg();
      B.render(1);
      B.status(`กู้คืนบันทึก "${item.prevNote.title}" แล้ว`, 'good');
    }
  }


  // ---------- Personal Notes & Custom Categories Handlers ----------
  function findNoteCat(catId) {
    const store = getStore();
    return store.noteCats.find(c => c.id === catId) || store.noteCats[0] || DEFAULT_NOTE_CATS[0];
  }

  function renderNoteCard(nt) {
    const c = findNoteCat(nt.catId);
    const delKey = 'note:' + nt.id;
    return `<div class="fl-note-card${nt.isTodo && nt.done ? ' done' : ''}" style="border-left-color:${B.esc(c.color)}">
      <div class="row" style="border:0;padding:0;align-items:flex-start">
        <div style="min-width:0;flex:1">
          <div class="fl-note-title" style="font-weight:700">${nt.isTodo ? (nt.done ? '☑️ ' : '⬜ ') : `${B.esc(c.icon)} `}${B.esc(nt.title)}</div>
          <div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap">
            <span class="badge" style="background:${B.esc(c.color)}22;color:${B.esc(c.color)};font-weight:600">${B.esc(c.icon)} ${B.esc(c.name)}</span>
            ${nt.time ? `<span class="badge">🕒 ${B.esc(nt.time)} น.</span>` : ''}
          </div>
          ${nt.body ? `<div class="fl-note-body">${B.esc(nt.body)}</div>` : ''}
        </div>
      </div>
      <div class="fl-actions">
        ${nt.isTodo ? `<button type="button" class="${nt.done ? '' : 'on'}" data-fl-ntdone="${B.esc(nt.id)}">${nt.done ? '↩️ ยังไม่เสร็จ' : '☑️ ทำเสร็จแล้ว'}</button>` : ''}
        <button type="button" data-fl-ntedit="${B.esc(nt.id)}">แก้ไข</button>
        <button type="button" data-fl-ntdel="${B.esc(nt.id)}" class="${armedDelKey === delKey ? 'danger' : ''}">${armedDelKey === delKey ? 'ยืนยันลบ' : 'ลบ'}</button>
      </div>
    </div>`;
  }

  function openDaySheet(iso, keepArmed = false) {
    if (!isIsoDate(iso)) return;
    selectedDay = iso;
    if (!keepArmed) armedDelKey = null;
    const ym = iso.slice(0, 7);
    const evMap = buildEventsByDay(ym);
    const selEvs = evMap[iso] || [];
    const selNotesMap = new Map();
    const selApptsMap = new Map();
    const selItemsMap = new Map();
    for (const e of selEvs) {
      if (e.source === 'note') selNotesMap.set(e.note.id, e.note);
      else if (e.source === 'appt') selApptsMap.set(e.appt.id, e.appt);
      else selItemsMap.set(e.item.id, e.item);
    }
    const selNotes = [...selNotesMap.values()].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const selAppts = [...selApptsMap.values()].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const selItems = [...selItemsMap.values()];

    document.getElementById('flDaySheetTitle').textContent = `📌 ${B.fmtThaiDate(iso)}`;
    const wsGroupsHtml = getWorkspaces().map(w => {
      const wAppts = selAppts.filter(a => (a.wsId || 'ws_ins') === w.id);
      const wItems = selItems.filter(i => (i.wsId || 'ws_ins') === w.id);
      if (!wAppts.length && !wItems.length) return '';
      return `<div class="sec-title" style="margin-top:8px;color:${B.esc(w.color)}">${B.esc(w.icon)} ${B.esc(w.name)} (${wAppts.length + wItems.length})</div>` +
        wAppts.map(renderApptCard).join('') + wItems.map(renderItemCard).join('');
    }).join('');
    document.getElementById('flDaySheetBody').innerHTML =
      wsGroupsHtml +
      (selNotes.length ? `<div class="sec-title" style="margin-top:8px">📝 บันทึกส่วนตัว (${selNotes.length})</div>${selNotes.map(renderNoteCard).join('')}` : '') +
      (!wsGroupsHtml && !selNotes.length ? '<div class="mute" style="text-align:center;padding:12px 0">วันนี้ยังว่างอยู่ — แตะปุ่มด้านบนเพื่อจดบันทึกหรือเพิ่มงานได้เลยครับ</div>' : '');

    document.getElementById('flDaySheet').classList.add('show');
  }

  function closeDaySheet() {
    document.getElementById('flDaySheet').classList.remove('show');
  }

  function openNoteModal(id, prefillDate, prefillObj) {
    armedDelKey = null;
    const store = getStore();
    const nt = id ? store.notes.find(x => x.id === id) : null;
    const pf = prefillObj || null;
    editingNoteId = nt ? nt.id : null;
    document.getElementById('flNoteTitle').textContent = nt ? 'แก้ไขบันทึกส่วนตัว' : '📝 จดบันทึกส่วนตัว';
    const dDefault = prefillDate && isIsoDate(prefillDate) ? prefillDate : (selectedDay && isIsoDate(selectedDay) ? selectedDay : B.today());

    const catSel = document.getElementById('flNtCat');
    const curCatId = nt ? nt.catId : (store.noteCats[0]?.id || 'nc_gen');
    catSel.innerHTML = store.noteCats.map(c => `<option value="${B.esc(c.id)}" ${c.id === curCatId ? 'selected' : ''}>${B.esc(c.icon)} ${B.esc(c.name)}</option>`).join('');

    document.getElementById('flNtTitle').value = nt ? nt.title : (pf?.title || '');
    document.getElementById('flNtDate').value = nt ? nt.date : dDefault;
    document.getElementById('flNtTime').value = nt ? (nt.time || '') : '';
    document.getElementById('flNtBody').value = nt ? (nt.body || '') : '';
    document.getElementById('flNtIsTodo').checked = nt ? !!nt.isTodo : (curCatId === 'nc_todo');
    document.getElementById('flNtMsg').textContent = '';

    document.getElementById('flNoteModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('flNtTitle').focus(); } catch (e) {} }, 50);
  }

  function closeNoteModal() {
    document.getElementById('flNoteModal').classList.remove('show');
    editingNoteId = null;
  }

  function submitNoteForm() {
    const title = document.getElementById('flNtTitle').value.trim();
    const date = document.getElementById('flNtDate').value;
    const time = document.getElementById('flNtTime').value;
    const msgEl = document.getElementById('flNtMsg');
    if (!title || !isIsoDate(date)) {
      msgEl.textContent = 'กรอกหัวข้อบันทึกและเลือกวันที่ให้ถูกต้อง';
      msgEl.className = 'bad';
      return;
    }
    const store = getStore();
    const idx = editingNoteId ? store.notes.findIndex(x => x.id === editingNoteId) : -1;
    const prev = idx >= 0 ? { ...store.notes[idx] } : null;
    const entry = {
      id: prev ? prev.id : genId('nt'),
      date,
      time: time && isTime(time) ? time : '',
      catId: document.getElementById('flNtCat').value,
      title,
      body: document.getElementById('flNtBody').value.trim(),
      isTodo: document.getElementById('flNtIsTodo').checked,
      done: prev ? !!prev.done : false
    };
    if (idx >= 0) store.notes[idx] = entry;
    else store.notes.push(entry);

    selectedDay = entry.date;
    commitCfg();
    closeNoteModal();
    B.render(1);
    B.status(idx >= 0 ? `แก้ไขบันทึก "${entry.title}" แล้ว` : `จดบันทึก "${entry.title}" แล้ว`, 'good');
  }

  function renderCatModalContent() {
    const store = getStore();
    document.getElementById('flCatSwatches').innerHTML = NOTE_COLORS.map(hex =>
      `<button type="button" class="fl-cat-swatch${selectedCatColor === hex ? ' on' : ''}" data-fl-catcolor="${hex}" style="background:${hex}" aria-label="${hex}"></button>`
    ).join('');
    document.getElementById('flCatSubmitBtn').textContent = editingCatId ? 'บันทึกการแก้ไขหมวด' : '+ เพิ่มหมวดหมู่';
    document.getElementById('flCatList').innerHTML = store.noteCats.map(c => {
      const cnt = store.notes.filter(n => n.catId === c.id).length;
      const delKey = 'cat:' + c.id;
      return `<div class="fl-cat-row">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1">
          <span class="fl-dot" style="background:${B.esc(c.color)};width:12px;height:12px;flex-shrink:0"></span>
          <b>${B.esc(c.icon)} ${B.esc(c.name)}</b>
          <span class="mute">(${cnt})</span>
        </div>
        <div style="display:flex;gap:4px">
          <button type="button" class="sm" data-fl-catedit="${B.esc(c.id)}">แก้</button>
          ${store.noteCats.length > 1 ? `<button type="button" class="sm ${armedDelKey === delKey ? 'danger' : ''}" data-fl-catdel="${B.esc(c.id)}">${armedDelKey === delKey ? 'ยืนยันลบ' : 'ลบ'}</button>` : ''}
        </div>
      </div>`;
    }).join('');
  }

  function openCatModal() {
    editingCatId = null;
    armedDelKey = null;
    selectedCatColor = NOTE_COLORS[0];
    document.getElementById('flCatName').value = '';
    document.getElementById('flCatIcon').value = '📝';
    renderCatModalContent();
    document.getElementById('flCatModal').classList.add('show');
  }

  function closeCatModal() {
    document.getElementById('flCatModal').classList.remove('show');
    editingCatId = null;
  }

  function syncNoteCatSelect(preferId) {
    const catSel = document.getElementById('flNtCat');
    if (!catSel) return;
    const store = getStore();
    const cur = preferId || catSel.value;
    const valid = store.noteCats.some(c => c.id === cur) ? cur : (store.noteCats[0]?.id || 'nc_gen');
    catSel.innerHTML = store.noteCats.map(c => `<option value="${B.esc(c.id)}" ${c.id === valid ? 'selected' : ''}>${B.esc(c.icon)} ${B.esc(c.name)}</option>`).join('');
  }

  function submitCatForm() {
    const name = document.getElementById('flCatName').value.trim();
    const icon = document.getElementById('flCatIcon').value.trim() || '📝';
    if (!name) return;
    const store = getStore();
    let newId = editingCatId;
    if (editingCatId) {
      const c = store.noteCats.find(x => x.id === editingCatId);
      if (c) { c.name = name; c.icon = icon; c.color = selectedCatColor; }
    } else {
      newId = genId('nc');
      store.noteCats.push({ id: newId, name, icon, color: selectedCatColor });
    }
    editingCatId = null;
    document.getElementById('flCatName').value = '';
    document.getElementById('flCatIcon').value = '📝';
    commitCfg();
    renderCatModalContent();
    syncNoteCatSelect(newId);
    B.render(1);
    B.status('บันทึกหมวดหมู่แล้ว', 'good');
  }

  // ---------- Card & Section Renderers ----------
  function renderApptCard(ap) {
    const store = getStore();
    const td = B.today();
    const stInfo = APPT_STAGES[ap.stage] || APPT_STAGES.present;
    const statusInfo = APPT_STATUS[ap.status] || APPT_STATUS.planned;
    const over = ap.status === 'planned' && daysBetween(td, ap.date) < 0;
    const cardCls = ap.status === 'done' ? 'done' : (ap.status === 'cancelled' ? 'lapsed' : (over ? 'overdue' : 'appt'));
    const tel = safePhone(ap.phone);
    const delKey = 'appt:' + ap.id;
    const hasConverted = !!(ap.convertedItemId && store.items.some(x => x.id === ap.convertedItemId));

    return `<div class="fl-item-card ${cardCls}">
      <div class="row" style="border:0;padding:0;align-items:flex-start">
        <div style="min-width:0;flex:1">
          <div style="font-weight:700">${stInfo.icon} ${ap.client ? `<button type="button" class="fl-client-link" data-crm-client="${B.esc(ap.client)}">${B.esc(ap.client)}</button> <span class="mute" style="font-weight:400">· ${B.esc(ap.title)}</span>` : B.esc(ap.title)}</div>
          <div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap">
            <span class="badge ${over ? 'badge-bad' : statusInfo.cls}">${over ? '🚨 เลยวันนัด' : statusInfo.label}</span>
            <span class="badge fl-badge-appt">${stInfo.label}</span>
            ${hasConverted ? '<span class="badge badge-good">เปิดเคสแล้ว</span>' : ''}
          </div>
          <div class="mute" style="margin-top:3px">${B.esc(B.fmtThaiDate(ap.date))}${ap.time ? ` · ${B.esc(ap.time)} น.` : ''}${ap.location ? ` · 📍 ${B.esc(ap.location)}` : ''}${ap.note ? ` · ${B.esc(ap.note)}` : ''}</div>
        </div>
        ${ap.estFyp > 0 ? `<div style="text-align:right;white-space:nowrap"><div class="mute" style="font-size:.7rem">คาด FYP</div><b style="font-size:.95rem">${B.fmt(ap.estFyp)}</b></div>` : ''}
      </div>
      <div class="fl-actions">
        ${ap.status === 'planned'
          ? `<button type="button" class="on" data-fl-apdone="${B.esc(ap.id)}">☑️ เข้าพบแล้ว</button>`
          : (ap.status === 'done' ? `<button type="button" data-fl-apdone="${B.esc(ap.id)}">↩️ รอนัดหมาย</button>` : '')}
        ${ap.status !== 'cancelled' && !hasConverted ? `<button type="button" data-fl-apconv="${B.esc(ap.id)}">🔄 เปิดเคส FYP/FYC</button>` : ''}
        ${tel ? `<a class="fl-btn-link" href="tel:${tel}">📞 โทร</a>` : ''}
        <button type="button" data-fl-apedit="${B.esc(ap.id)}">แก้ไข</button>
        <button type="button" data-fl-apdel="${B.esc(ap.id)}" class="${armedDelKey === delKey ? 'danger' : ''}">${armedDelKey === delKey ? 'ยืนยันลบ' : 'ลบ'}</button>
      </div>
    </div>`;
  }

  function renderItemCard(it) {
    const td = B.today();
    const isRecv = it.status === 'received';
    const isLapsed = it.policyStage === 'lapsed';
    const mDate = itemMoneyDate(it);
    const hasDistinctPay = !!(it.payDate && it.payDate !== it.dueDate);
    const isOver = !isRecv && !isLapsed && ((!it.workDone && daysBetween(td, it.dueDate) < 0) || (hasDistinctPay && daysBetween(td, it.payDate) < 0));
    const ltx = isRecv && it.txId ? findLinkedTx(it) : null;
    const txMissing = isRecv && it.txId && !ltx;
    const rt = RECORD_TYPES[it.recordType] || RECORD_TYPES.other;
    const ps = POLICY_STAGES[it.policyStage];
    const tel = safePhone(it.phone);
    const delKey = 'item:' + it.id;

    const comLbl = it.recordType === 'new' ? 'FYC' : (it.recordType === 'renewal' ? 'RYC' : 'รายได้');
    const itemWs = findWorkspace(it.wsId);
    const typeBadge = `<span class="badge" style="background:${B.esc(itemWs.color)}22;color:${B.esc(itemWs.color)};font-weight:600">${B.esc(itemWs.icon)} ${B.esc(itemWs.name)}</span>${itemWs.features.policyFields ? ` <span class="badge ${it.recordType === 'new' ? 'fl-badge-blue' : ''}">${rt.label}${it.recordType === 'renewal' ? ` ปี ${it.policyYear}` : ''}</span>` : (it.customStatus ? ` <span class="badge">${B.esc(it.customStatus)}</span>` : '')}`;
    const cfSummary = (it.customValues && itemWs.fields?.length)
      ? itemWs.fields.map(f => it.customValues[f.id] ? `${f.label}: ${it.customValues[f.id]}` : '').filter(Boolean).join(' · ')
      : '';
    const statusBadge = isLapsed
      ? `<span class="badge badge-bad">ยกเลิก/ไม่ผ่าน</span>`
      : (isRecv
        ? `<span class="badge badge-good">✅ เข้าแล้ว</span>`
        : (isOver ? `<span class="badge badge-bad">🚨 รอเข้า · เลยกำหนด</span>` : `<span class="badge badge-warn">⏳ รอเข้า</span>`));
    const stageBadge = (it.recordType !== 'other' && !isLapsed && !isRecv && ps)
      ? ` <span class="badge ${ps.cls}">${ps.label}</span>` : '';
    const missBadge = txMissing ? ` <span class="badge badge-bad">รายรับที่ผูกไว้ถูกลบ</span>` : '';

    const premLine = it.premium > 0
      ? `<span>${it.recordType === 'renewal' ? 'เบี้ยปีต่อ' : 'FYP'} <b>${B.fmt(it.premium)}</b>${it.commRate != null ? ` (${it.commRate}%)` : ''}${it.sumAssured > 0 ? ` · ทุน ${B.fmt(it.sumAssured)}` : ''}${it.recordType !== 'other' ? ` · ${B.esc(it.payMode)}` : ''}</span><br>`
      : '';
    const dateLine = isRecv
      ? `เข้าจริง ${B.esc(B.fmtThaiDate(mDate))}${it.receivedAmt && it.receivedAmt !== it.amt ? ` (ก่อนหัก ${B.fmt(it.amt)})` : ''}`
      : (hasDistinctPay
        ? `${it.recordType === 'renewal' ? 'ครบกำหนด' : 'ออก/ยื่น'} ${B.esc(B.fmtThaiDate(it.dueDate))} · คาดว่า ${comLbl} เข้า ${B.esc(B.fmtThaiDate(it.payDate))}`
        : `${it.recordType === 'renewal' ? 'ครบกำหนดต่ออายุ' : (it.recordType === 'new' ? 'ออก/ยื่น' : 'กำหนด')} ${B.esc(B.fmtThaiDate(it.dueDate))}`);

    const cardCls = isLapsed ? 'lapsed' : (isRecv ? 'received' : (isOver ? 'overdue' : (it.recordType === 'new' ? 'new' : 'pending')));

    return `<div class="fl-item-card ${cardCls}">
      <div class="row" style="border:0;padding:0;align-items:flex-start">
        <div style="min-width:0;flex:1">
          <div style="font-weight:700">${B.esc(it.title)}${it.client ? ` · <button type="button" class="fl-client-link" data-crm-client="${B.esc(it.client)}">${B.esc(it.client)}</button>` : ''}${it.policyNo ? ` <span class="mute" style="font-weight:400">#${B.esc(it.policyNo)}</span>` : ''}</div>
          <div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap">${typeBadge}${statusBadge}${stageBadge}${missBadge}</div>
          <div class="mute" style="margin-top:4px">${premLine}${cfSummary ? `${B.esc(cfSummary)}<br>` : ''}${dateLine} · ${B.esc(it.way)}${it.note ? ` · ${B.esc(it.note)}` : ''}</div>
        </div>
        <div style="text-align:right;white-space:nowrap">
          <div class="mute" style="font-size:.7rem">${comLbl}</div>
          <b class="${isRecv ? 'good' : (isLapsed ? 'mute' : 'warn')}" style="font-size:1.05rem">${B.fmt(itemActualAmt(it))} ฿</b>
          ${!isRecv && !isLapsed ? `<div class="mute" style="font-size:.7rem">เตือน ${it.remindDays} วัน</div>` : ''}
        </div>
      </div>
      <div class="fl-actions">
        ${!isRecv && !isLapsed
          ? `<button type="button" class="on" data-fl-recv="${B.esc(it.id)}">💰 รับ ${comLbl} แล้ว</button>
             ${hasDistinctPay ? `<button type="button" data-fl-work="${B.esc(it.id)}">${it.workDone ? '↩️ ยังไม่เสร็จ' : '☑️ ส่งมอบ/แจ้งแล้ว'}</button>` : ''}`
          : (isRecv ? `<button type="button" data-fl-revert="${B.esc(it.id)}">↩️ ย้อนเป็นรอเข้า</button>` : '')}
        ${txMissing ? `<button type="button" class="on" data-fl-relink="${B.esc(it.id)}">+ ลงรายรับใหม่</button>` : ''}
        ${!isLapsed && it.recordType !== 'other' ? `<button type="button" data-fl-mkren="${B.esc(it.id)}">🔁 สร้าง RYC ปีหน้า</button>` : ''}
        ${tel ? `<a class="fl-btn-link" href="tel:${tel}">📞 โทร</a>` : ''}
        <button type="button" data-fl-edit="${B.esc(it.id)}">แก้ไข</button>
        <button type="button" data-fl-del="${B.esc(it.id)}" class="${armedDelKey === delKey ? 'danger' : ''}">${armedDelKey === delKey ? 'ยืนยันลบ' : 'ลบ'}</button>
      </div>
    </div>`;
  }

  function renderAlertsCard(alerts, compact = false) {
    if (!alerts.length) return '';
    const hasBad = alerts.some(a => a.severity === 'bad');
    const showList = compact ? alerts.slice(0, 5) : alerts;
    return `<div class="card ${compact ? 'span-all ' : ''}alert-card ${hasBad ? 'urgent' : ''}">
      <div class="row" style="border:0;padding:0;margin-bottom:6px">
        <h2 style="margin:0">${hasBad ? '🚨' : '⏰'} แจ้งเตือนนัดลูกค้า & งานประกัน (${alerts.length})</h2>
        ${compact ? `<button type="button" data-goto="freelance" class="sm" style="min-height:30px;padding:2px 9px;font-size:.78rem">เปิดปฏิทิน</button>` : ''}
      </div>
      ${showList.map(a => {
        if (a.source === 'appt') {
          const ap = a.appt;
          const bCls = a.severity === 'bad' ? 'badge-bad' : 'fl-badge-appt';
          return `<div class="row">
            <div style="min-width:0;flex:1">
              <b>🤝 ${B.esc(ap.client || ap.title)}</b> <span class="badge ${bCls}">${B.esc(a.text)}</span>
              <div class="mute">${B.esc(ap.title)}${ap.location ? ` · 📍 ${B.esc(ap.location)}` : ''}</div>
            </div>
            <button type="button" class="sm on" data-fl-apdone="${B.esc(ap.id)}">พบแล้ว</button>
          </div>`;
        }
        const it = a.item;
        const bCls = a.severity === 'bad' ? 'badge-bad' : 'badge-warn';
        const comLbl = it.recordType === 'new' ? 'FYC' : (it.recordType === 'renewal' ? 'RYC' : 'เงิน');
        return `<div class="row">
          <div style="min-width:0;flex:1">
            <b>${RECORD_TYPES[it.recordType]?.icon || '💼'} ${B.esc(it.client || it.title)}</b> <span class="badge ${bCls}">${B.esc(a.text)}</span>
            <div class="mute">${B.esc(it.title)} · ${B.esc(B.fmtThaiDate(a.date))} · ${comLbl} ${B.fmt(it.amt)} ฿</div>
          </div>
          <button type="button" class="sm on" data-fl-recv="${B.esc(it.id)}">รับแล้ว</button>
        </div>`;
      }).join('')}
      ${compact && alerts.length > 5 ? `<div class="mute" style="margin-top:4px">และอีก ${alerts.length - 5} รายการในแท็บ “งาน/เป้า”</div>` : ''}
    </div>`;
  }

  function renderHomeSummary() {
    const ym = B.getMonth();
    const st = stats(ym);
    const yr = ym.slice(0, 4);
    const ytd = calcPeriodStats(yr);
    const alerts = getAlerts(B.today());
    const hasData = st.fypTotal || st.received || st.pending || st.apptTotal || ytd.received || ytd.fypTotal || alerts.length;
    if (!hasData) return '';

    const alertsHtml = renderAlertsCard(alerts, true);
    const summaryCard = `<div class="card span-all">
      <div class="row" style="border:0;padding:0;margin-bottom:6px">
        <h2 style="margin:0">🛡️ สรุปงานประกันชีวิต ${B.esc(B.ymToThai(ym))}</h2>
        <button type="button" data-goto="freelance" class="sm" style="min-height:30px;padding:2px 9px;font-size:.78rem">ปฏิทิน/งาน</button>
      </div>
      <div class="four">
        <div class="mini-box"><span class="mute">FYP เดือนนี้</span><b>${B.fmt(st.fypIssued)}</b><span class="mute" style="font-size:.7rem">${st.fypPipeline > 0 ? `+คาด ${fmtCompactAmt(st.fypPipeline)}` : `${st.newCaseTotal} เคส`}</span></div>
        <div class="mini-box"><span class="mute">FYC เข้า/รอ</span><b class="good">${B.fmt(st.fycReceived)}</b><span class="mute" style="font-size:.7rem">รอ ${B.fmt(st.fycPending)}</span></div>
        <div class="mini-box"><span class="mute">RYC เข้า/รอ</span><b class="good">${B.fmt(st.rycReceived)}</b><span class="mute" style="font-size:.7rem">รอ ${B.fmt(st.rycPending)}</span></div>
        <div class="mini-box"><span class="mute">สะสมปี ${Number(yr) + 543}</span><b>${B.fmt(ytd.received)}</b><span class="mute" style="font-size:.7rem">นัด ${st.apptDone}/${st.apptTotal} ราย</span></div>
      </div>
      <div class="mute" style="margin-top:6px">* ยอด “รอเข้า” และ FYP นับตามเดือนที่คาดว่าเงิน/คอมฯ เข้า (อาจต่างจากวันยื่นข้ามเดือน) และยังไม่รวมในรายรับจริงด้านบน · แจ้งเตือนที่รอทำ: <b>${alerts.length}</b> รายการ</div>
    </div>`;

    return alertsHtml + summaryCard;
  }

  function renderCalendarHtml(ym) {
    const firstDow = firstDowOfYm(ym);
    const dim = daysInYm(ym);
    const td = B.today();
    if (!selectedDay || !selectedDay.startsWith(ym)) selectedDay = defaultSelectedDayForMonth(ym);

    const evMap = buildEventsByDay(ym);
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push('<div class="fl-day empty" aria-hidden="true"></div>');

    for (let d = 1; d <= dim; d++) {
      const iso = ym + '-' + String(d).padStart(2, '0');
      const evs = evMap[iso] || [];
      const isToday = iso === td;
      const isSel = iso === selectedDay;
      const dayAmt = evs.reduce((s, e) => s + (+e.amt || 0), 0);

      const dotsHtml = evs.slice(0, 5).map(e => `<i class="fl-dot ${e.sev}"${e.color ? ` style="background:${B.esc(e.color)}"` : ''}></i>`).join('');
      const pillsHtml = evs.slice(0, 2).map(e =>
        `<div class="fl-ev-pill ${e.sev}"${e.color ? ` style="background:${B.esc(e.color)}20;color:${B.esc(e.color)}"` : ''} title="${B.esc(e.label)}">${e.icon} ${B.esc(e.label)}</div>`
      ).join('') + (evs.length > 2 ? `<div class="mute" style="font-size:.62rem;padding-left:2px">+${evs.length - 2}</div>` : '');

      cells.push(`<button type="button" class="fl-day${isToday ? ' today' : ''}${isSel ? ' sel' : ''}" data-fl-day="${iso}" aria-label="${B.esc(B.fmtThaiDate(iso))}">
        <span class="fl-day-num"><b>${d}</b>${evs.length > 1 ? `<span class="mute" style="font-size:.64rem">${evs.length}</span>` : ''}</span>
        ${evs.length ? `<div class="fl-ev-dots">${dotsHtml}</div>` : ''}
        ${dayAmt > 0 ? `<div class="fl-day-sum ${evs.some(e => e.sev === 'bad') ? 'bad' : (evs.every(e => e.sev === 'good') ? 'good' : 'warn')}">${fmtCompactAmt(dayAmt)}</div>` : ''}
        <div class="fl-ev-pills">${pillsHtml}</div>
      </button>`);
    }

    const selEvs = evMap[selectedDay] || [];
    const selNotesMap = new Map();
    const selApptsMap = new Map();
    const selItemsMap = new Map();
    for (const e of selEvs) {
      if (e.source === 'note') selNotesMap.set(e.note.id, e.note);
      else if (e.source === 'appt') selApptsMap.set(e.appt.id, e.appt);
      else selItemsMap.set(e.item.id, e.item);
    }
    const selNotes = [...selNotesMap.values()].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const selAppts = [...selApptsMap.values()].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const selItems = [...selItemsMap.values()];

    const wsPills = getWorkspaces().map(w =>
      `<button type="button" data-fl-calmode="${B.esc(w.id)}" class="${calMode === w.id ? 'on' : ''}">${B.esc(w.icon)} ${B.esc(w.name)}</button>`
    ).join('');
    return `<div class="card">
      <div class="fl-toolbar">
        <div class="fl-pills">
          <button type="button" data-fl-calmode="all" class="${calMode === 'all' ? 'on' : ''}">ทั้งหมด</button>
          ${wsPills}
          <button type="button" data-fl-calmode="note" class="${calMode === 'note' ? 'on' : ''}">📝 บันทึก</button>
        </div>
        <button type="button" id="flManageCats" class="sm">⚙️ หมวดบันทึก</button>
      </div>
      <div class="mute" style="font-size:.76rem;margin-bottom:6px">💡 แตะวันที่ใดก็ได้บนปฏิทินเพื่อดูรายการแยกตามสายงานและอัปเดตสถานะได้ทันที</div>
      <div class="fl-cal-dow">${DOW_TH.map(x => `<div>${x}</div>`).join('')}</div>
      <div class="fl-cal-grid">${cells.join('')}</div>
      <div class="fl-legend">
        ${getWorkspaces().map(w => `<span><i class="fl-dot" style="background:${B.esc(w.color)}"></i>${B.esc(w.name)}</span>`).join('')}
        <span><i class="fl-dot good"></i>รับเงินแล้ว</span>
      </div>
    </div>`;
  }

  function renderApptListResults(ym) {
    const store = getStore();
    const td = B.today();
    const weekEnd = addDaysIso(td, 7);
    const q = apptSearchQ.trim().toLowerCase();

    const list = store.appointments.filter(ap => {
      if (apptScope === 'today' && ap.date !== td) return false;
      if (apptScope === 'week' && !(ap.date >= td && ap.date <= weekEnd)) return false;
      if (apptScope === 'month' && !ap.date.startsWith(ym)) return false;
      if (apptStatusFilter !== 'all' && ap.status !== apptStatusFilter) return false;
      if (apptStageFilter !== 'all' && ap.stage !== apptStageFilter) return false;
      if (q) {
        const hay = [ap.title, ap.client, ap.phone, ap.location, ap.note, APPT_STAGES[ap.stage]?.label || ''].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (a.status !== b.status) {
        const ord = { planned: 0, done: 1, cancelled: 2 };
        return (ord[a.status] ?? 9) - (ord[b.status] ?? 9);
      }
      return a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99');
    });

    if (!list.length) return '<div class="card mute">ไม่พบนัดพบลูกค้าที่ตรงกับเงื่อนไข</div>';
    return `<div class="mute" style="margin-bottom:6px">แสดง <b>${list.length}</b> นัดหมาย</div>` + list.map(renderApptCard).join('');
  }

  function renderApptView(ym) {
    return `<div class="card">
      <div class="search-row">
        <input id="flApSearch" type="search" placeholder="🔍 ค้นหาชื่อลูกค้า, หัวข้อ, สถานที่, โน้ต…" value="${B.esc(apptSearchQ)}" aria-label="ค้นหานัดพบลูกค้า">
        <select id="flApScope" style="width:auto;min-height:46px" aria-label="ช่วงเวลา">
          <option value="today" ${apptScope === 'today' ? 'selected' : ''}>วันนี้</option>
          <option value="week" ${apptScope === 'week' ? 'selected' : ''}>7 วันนี้</option>
          <option value="month" ${apptScope === 'month' ? 'selected' : ''}>เดือนนี้</option>
          <option value="all" ${apptScope === 'all' ? 'selected' : ''}>ทั้งหมด</option>
        </select>
      </div>
      <div class="fl-pills" style="margin-top:8px">
        <button type="button" data-fl-apstat="all" class="${apptStatusFilter === 'all' ? 'on' : ''}">ทั้งหมด</button>
        <button type="button" data-fl-apstat="planned" class="${apptStatusFilter === 'planned' ? 'on' : ''}">รอนัด</button>
        <button type="button" data-fl-apstat="done" class="${apptStatusFilter === 'done' ? 'on' : ''}">เข้าพบแล้ว</button>
        <button type="button" data-fl-apstat="cancelled" class="${apptStatusFilter === 'cancelled' ? 'on' : ''}">เลื่อน/ยกเลิก</button>
      </div>
      <div style="margin-top:8px">
        <select id="flApStageF" aria-label="กรองขั้นตอนการขาย">
          <option value="all" ${apptStageFilter === 'all' ? 'selected' : ''}>ทุกขั้นตอนการขาย</option>
          ${Object.entries(APPT_STAGES).map(([k, v]) => `<option value="${k}" ${apptStageFilter === k ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('')}
        </select>
      </div>
      <div class="fl-actions" style="margin-top:8px">
        <button type="button" class="on" data-fl-newappt="">+ เพิ่มนัดพบลูกค้า</button>
        <button type="button" id="flExportApptCsv">⬇️ ส่งออก CSV นัดพบ</button>
      </div>
    </div>
    <div id="flApListResults">${renderApptListResults(ym)}</div>`;
  }

  function renderCasesListResults(ym) {
    const store = getStore();
    const td = B.today();
    const yr = ym.slice(0, 4);
    const q = caseSearchQ.trim().toLowerCase();

    const filtered = store.items.filter(it => {
      const mDate = itemMoneyDate(it);
      if (caseScope === 'month' && !mDate.startsWith(ym) && !it.dueDate.startsWith(ym)) return false;
      if (caseScope === 'year' && !mDate.startsWith(yr) && !it.dueDate.startsWith(yr)) return false;
      if (caseTypeFilter !== 'all' && it.recordType !== caseTypeFilter) return false;
      if (caseStatusFilter === 'pending' && (it.status !== 'pending' || it.policyStage === 'lapsed')) return false;
      if (caseStatusFilter === 'received' && it.status !== 'received') return false;
      if (caseStatusFilter === 'lapsed' && it.policyStage !== 'lapsed') return false;
      if (caseStatusFilter === 'overdue') {
        if (it.status !== 'pending' || it.policyStage === 'lapsed') return false;
        const hasDistinctPay = !!(it.payDate && it.payDate !== it.dueDate);
        const overDue = !it.workDone && daysBetween(td, it.dueDate) < 0;
        const overPay = hasDistinctPay && daysBetween(td, it.payDate) < 0;
        if (!overDue && !overPay) return false;
      }
      if (q) {
        const hay = [it.title, it.client, it.policyNo, it.phone, it.note, it.way, it.cat, String(it.amt), String(it.premium)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (a.policyStage === 'lapsed' && b.policyStage !== 'lapsed') return 1;
      if (b.policyStage === 'lapsed' && a.policyStage !== 'lapsed') return -1;
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
      return itemMoneyDate(a).localeCompare(itemMoneyDate(b));
    });

    if (!filtered.length) return '<div class="card mute">ไม่พบรายการที่ตรงกับเงื่อนไข</div>';
    const sumAmt = filtered.filter(x => x.policyStage !== 'lapsed').reduce((s, x) => s + itemActualAmt(x), 0);
    const sumFyp = filtered.filter(x => x.recordType === 'new' && x.policyStage !== 'lapsed').reduce((s, x) => s + (+x.premium || 0), 0);
    return `<div class="mute" style="margin-bottom:6px">แสดง <b>${filtered.length}</b> รายการ · รายได้/คอมฯ รวม <b>${B.fmt(sumAmt)} ฿</b>${sumFyp > 0 ? ` · FYP <b>${B.fmt(sumFyp)} ฿</b>` : ''}</div>` + filtered.map(renderItemCard).join('');
  }

  function renderCasesView(ym) {
    return `<div class="card">
      <div class="search-row">
        <input id="flSearch" type="search" placeholder="🔍 ค้นหาชื่อลูกค้า, เลขกรมธรรม์, แบบประกัน…" value="${B.esc(caseSearchQ)}" aria-label="ค้นหาเคสประกัน">
        <select id="flCaseScope" style="width:auto;min-height:46px" aria-label="ขอบเขตเวลา">
          <option value="month" ${caseScope === 'month' ? 'selected' : ''}>เดือนนี้</option>
          <option value="year" ${caseScope === 'year' ? 'selected' : ''}>ปีนี้</option>
          <option value="all" ${caseScope === 'all' ? 'selected' : ''}>ทั้งหมด</option>
        </select>
      </div>
      <div class="fl-pills" style="margin-top:8px">
        <button type="button" data-fl-ctype="all" class="${caseTypeFilter === 'all' ? 'on' : ''}">ทุกประเภท</button>
        <button type="button" data-fl-ctype="new" class="${caseTypeFilter === 'new' ? 'on' : ''}">🛡️ FYP/FYC</button>
        <button type="button" data-fl-ctype="renewal" class="${caseTypeFilter === 'renewal' ? 'on' : ''}">🔁 RYC</button>
        <button type="button" data-fl-ctype="other" class="${caseTypeFilter === 'other' ? 'on' : ''}">💼 อื่น ๆ</button>
      </div>
      <div class="fl-pills" style="margin-top:6px">
        <button type="button" data-fl-cstat="all" class="${caseStatusFilter === 'all' ? 'on' : ''}">ทุกสถานะ</button>
        <button type="button" data-fl-cstat="pending" class="${caseStatusFilter === 'pending' ? 'on' : ''}">⏳ รอเข้า</button>
        <button type="button" data-fl-cstat="received" class="${caseStatusFilter === 'received' ? 'on' : ''}">✅ เข้าแล้ว</button>
        <button type="button" data-fl-cstat="overdue" class="${caseStatusFilter === 'overdue' ? 'on' : ''}">🚨 เลยกำหนด</button>
        <button type="button" data-fl-cstat="lapsed" class="${caseStatusFilter === 'lapsed' ? 'on' : ''}">ยกเลิก</button>
      </div>
      <div class="fl-actions" style="margin-top:8px">
        <button type="button" class="on" data-fl-new="">+ บันทึก FYP/FYC/RYC</button>
        <button type="button" id="flExportCaseCsv">⬇️ ส่งออก CSV รายการ</button>
      </div>
    </div>
    <div id="flListResults">${renderCasesListResults(ym)}</div>`;
  }

  function renderYtdChartSvg(ann) {
    const W = 400, H = 170, padL = 44, padR = 12, padT = 18, padB = 26;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const maxBar = Math.max(0, ...ann.months.map(m => m.totalProj));
    const maxV = maxBar || 1;
    const slotW = plotW / 12;
    const barW = Math.min(20, slotW * 0.62);

    const fmtAxis = v => {
      if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
      if (v >= 1e3) return (v / 1e3).toFixed(0) + 'k';
      return String(Math.round(v));
    };

    const grid = [0, maxV / 2, maxV].map(v => {
      const y = padT + plotH - (v / maxV) * plotH;
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-width="1"/>
        <text x="${padL - 5}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="var(--mute)">${maxBar > 0 ? fmtAxis(v) : '0'}</text>`;
    }).join('');

    const bars = ann.months.map((m, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const x = cx - barW / 2;
      const fycH = (m.fycReceived / maxV) * plotH;
      const rycH = (m.rycReceived / maxV) * plotH;
      const othH = (m.otherReceived / maxV) * plotH;
      const pndH = (m.pending / maxV) * plotH;
      let y = padT + plotH;
      const rects = [];
      if (fycH > 0) { y -= fycH; rects.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${fycH.toFixed(1)}" fill="#2563eb"/>`); }
      if (rycH > 0) { y -= rycH; rects.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${rycH.toFixed(1)}" fill="#16a34a"/>`); }
      if (othH > 0) { y -= othH; rects.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${othH.toFixed(1)}" fill="#0f766e"/>`); }
      if (pndH > 0) { y -= pndH; rects.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${pndH.toFixed(1)}" fill="#f59e0b" opacity="0.75"/>`); }
      const title = `${m.lbl}: FYC ${B.fmt(m.fycReceived)} | RYC ${B.fmt(m.rycReceived)} | อื่น ${B.fmt(m.otherReceived)} | รอ ${B.fmt(m.pending)} ฿`;
      return `<g><title>${B.esc(title)}</title>${rects.join('')}<text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="8.5" fill="var(--mute)">${m.lbl}</text></g>`;
    }).join('');

    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;max-height:230px" role="img" aria-label="กราฟรายได้รายเดือนปี ${Number(ann.year) + 543}">${grid}${bars}</svg>
      <div class="fl-legend">
        <span><i class="fl-dot" style="background:#2563eb"></i>FYC เข้าแล้ว</span>
        <span><i class="fl-dot" style="background:#16a34a"></i>RYC เข้าแล้ว</span>
        <span><i class="fl-dot" style="background:#0f766e"></i>รายได้อื่น</span>
        <span><i class="fl-dot" style="background:#f59e0b"></i>รอเข้า</span>
      </div>`;
  }

  function renderYtdView(ym) {
    const store = getStore();
    const yr = ym.slice(0, 4);
    const beYear = Number(yr) + 543;
    const ann = annualStats(yr);
    const allTime = calcPeriodStats('');
    const t = ann.target;
    const mFypTarget = +(store.monthlyFypTargets[ym] || 0);
    const mTotalTarget = +(store.monthlyTargets[ym] || 0);
    const dr = store.defaultRates || { fycRate: 20, rycRate: 5 };

    const barRow = (lbl, actual, pend, goal) => {
      const aPc = goal > 0 ? Math.min(100, actual / goal * 100) : 0;
      const pPc = goal > 0 ? Math.min(Math.max(0, 100 - aPc), pend / goal * 100) : 0;
      return `<div style="margin-bottom:9px">
        <div class="row" style="border:0;padding:0;font-size:.86rem"><span>${lbl}</span><b>${B.fmt(actual)}${pend > 0 ? ` <span class="warn">(+${B.fmt(pend)} รอ)</span>` : ''}${goal > 0 ? ` / ${B.fmt(goal)}` : ''} ฿</b></div>
        ${goal > 0 ? `<div class="bar" style="display:flex"><i style="width:${aPc}%;background:#22a06b"></i><i style="width:${pPc}%;background:#f59e0b"></i></div>` : ''}
      </div>`;
    };

    const jsonBytes = JSON.stringify(store).length;
    const sizeWarn = jsonBytes > 35000
      ? `<div class="callout" style="margin-top:10px">ขนาดข้อมูลงานประกันอยู่ที่ ~${Math.round(jsonBytes / 1024)} KB (Google Sheets ชีต Config รองรับได้ประมาณ 50,000 ตัวอักษร/เซลล์) แนะนำสำรอง JSON สม่ำเสมอหรือแยกชีตเฉพาะฝั่ง Apps Script เมื่อข้อมูลมากขึ้น</div>`
      : '';

    return `<div class="card">
      <h2>📊 สรุปผลงาน & รายได้สะสมปี ${beYear} (YTD)</h2>
      <div class="four" style="margin:8px 0 12px">
        <div class="mini-box"><span class="mute">FYP สะสมปีนี้</span><b>${B.fmt(ann.ytd.fypIssued)}</b><span class="mute" style="font-size:.7rem">${ann.ytd.newCaseIssued} เคสออก · +${fmtCompactAmt(ann.ytd.fypPipeline)} คาด</span></div>
        <div class="mini-box"><span class="mute">FYC สะสมปีนี้</span><b class="good">${B.fmt(ann.ytd.fycReceived)}</b><span class="mute" style="font-size:.7rem">รอ ${B.fmt(ann.ytd.fycPending)}</span></div>
        <div class="mini-box"><span class="mute">RYC สะสมปีนี้</span><b class="good">${B.fmt(ann.ytd.rycReceived)}</b><span class="mute" style="font-size:.7rem">รอ ${B.fmt(ann.ytd.rycPending)}</span></div>
        <div class="mini-box"><span class="mute">รวมเข้าแล้วปีนี้</span><b class="good">${B.fmt(ann.ytd.received)}</b><span class="mute" style="font-size:.7rem">รวมรอ ${B.fmt(ann.ytd.pending)}</span></div>
      </div>
      ${barRow('FYP ปีนี้', ann.ytd.fypIssued, ann.ytd.fypPipeline, t.fyp)}
      ${barRow('FYC ปีนี้', ann.ytd.fycReceived, ann.ytd.fycPending, t.fyc)}
      ${barRow('RYC ปีนี้', ann.ytd.rycReceived, ann.ytd.rycPending, t.ryc)}
      ${barRow('รายได้รวมปีนี้ (FYC+RYC+อื่น ๆ)', ann.ytd.received, ann.ytd.pending, t.total)}
      <div class="mini-box" style="margin-top:8px">
        <span class="mute">สะสมตั้งแต่เริ่มบันทึกทั้งหมด (All-Time)</span>
        <b>เข้าจริง ${B.fmt(allTime.received)} ฿ · FYP ${B.fmt(allTime.fypIssued)} ฿ · ${allTime.apptDone} นัดพบที่เข้าพบแล้ว${allTime.closeRate != null ? ` · อัตราปิดเคส ~${allTime.closeRate}%` : ''}</b>
      </div>
    </div>

    <div class="card">
      <h2>📈 รายได้รายเดือนปี ${beYear}</h2>
      ${renderYtdChartSvg(ann)}
      <div class="fl-tbl-wrap">
        <table class="fl-tbl">
          <thead><tr><th>เดือน</th><th>นัด</th><th>เคส</th><th>FYP</th><th>FYC</th><th>RYC</th><th>รวมจริง</th><th>รอเข้า</th><th>สะสม YTD</th></tr></thead>
          <tbody>
            ${ann.months.map(m => `<tr class="${m.ym === ym ? 'cur' : ''}">
              <td>${m.lbl}</td>
              <td>${m.apptDone}/${m.apptTotal}</td>
              <td>${m.newCaseIssued}</td>
              <td>${fmtCompactAmt(m.fypIssued)}</td>
              <td>${B.fmt(m.fycReceived)}</td>
              <td>${B.fmt(m.rycReceived)}</td>
              <td class="good"><b>${B.fmt(m.received)}</b></td>
              <td class="${m.pending > 0 ? 'warn' : 'mute'}">${m.pending > 0 ? B.fmt(m.pending) : '-'}</td>
              <td><b>${B.fmt(m.cumRecv)}</b></td>
            </tr>`).join('')}
            <tr class="tot">
              <td>รวมปี</td>
              <td>${ann.ytd.apptDone}/${ann.ytd.apptTotal}</td>
              <td>${ann.ytd.newCaseIssued}</td>
              <td>${B.fmt(ann.ytd.fypIssued)}</td>
              <td>${B.fmt(ann.ytd.fycReceived)}</td>
              <td>${B.fmt(ann.ytd.rycReceived)}</td>
              <td class="good">${B.fmt(ann.ytd.received)}</td>
              <td class="warn">${B.fmt(ann.ytd.pending)}</td>
              <td>${B.fmt(ann.ytd.received)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h2>🎯 ตั้งเป้าหมาย & ค่าเริ่มต้น % คอมฯ</h2>
      <div class="mute">ระบุเป้าหมายของคุณเอง (เกณฑ์คุณวุฒิประจำปีมักต่างกันไปตามปีและบริษัท)</div>
      <div class="sec-title">เป้าหมายเดือน ${B.esc(B.ymToThai(ym))}</div>
      <div class="two">
        <label>เป้า FYP เดือนนี้<input id="flSetMFyp" type="number" inputmode="decimal" min="0" value="${mFypTarget > 0 ? mFypTarget : ''}"></label>
        <label>เป้ารายได้รวมเดือนนี้<input id="flSetMTotal" type="number" inputmode="decimal" min="0" value="${mTotalTarget > 0 ? mTotalTarget : ''}"></label>
      </div>
      <div class="sec-title">เป้าหมายประจำปี ${beYear}</div>
      <div class="two">
        <label>เป้า FYP ทั้งปี<input id="flSetYFyp" type="number" inputmode="decimal" min="0" value="${t.fyp > 0 ? t.fyp : ''}"></label>
        <label>เป้า FYC ทั้งปี<input id="flSetYFyc" type="number" inputmode="decimal" min="0" value="${t.fyc > 0 ? t.fyc : ''}"></label>
        <label>เป้า RYC ทั้งปี<input id="flSetYRyc" type="number" inputmode="decimal" min="0" value="${t.ryc > 0 ? t.ryc : ''}"></label>
        <label>เป้ารายได้รวมทั้งปี<input id="flSetYTotal" type="number" inputmode="decimal" min="0" value="${t.total > 0 ? t.total : ''}"></label>
      </div>
      <div class="sec-title">อัตรา % คอมฯ ค่าเริ่มต้น (ใช้ตอนเพิ่มเคส/สร้าง RYC)</div>
      <div class="two">
        <label>% FYC เริ่มต้น<input id="flDefFycRate" type="number" inputmode="decimal" min="0" max="200" step="0.01" value="${dr.fycRate}"></label>
        <label>% RYC เริ่มต้น<input id="flDefRycRate" type="number" inputmode="decimal" min="0" max="200" step="0.01" value="${dr.rycRate}"></label>
      </div>
      <p style="margin:12px 0 0"><button type="button" id="flSaveGoals" class="on" style="width:100%">บันทึกเป้าหมายและค่าเริ่มต้น</button></p>
      ${sizeWarn}
    </div>`;
  }

  function renderWorkspaceScopedView(ws, ym) {
    const store = getStore();
    const yr = ym.slice(0, 4);
    const items = store.items.filter(it => (it.wsId || 'ws_ins') === ws.id);
    const appts = store.appointments.filter(ap => (ap.wsId || 'ws_ins') === ws.id);
    const inM = d => String(d || '').startsWith(ym);
    let mRecv = 0, mPend = 0, mFyp = 0, yRecv = 0;
    for (const it of items) {
      if (it.policyStage === 'lapsed') continue;
      const md = itemMoneyDate(it);
      const amt = itemActualAmt(it);
      if (md.startsWith(yr) && it.status === 'received') yRecv += amt;
      if (inM(md)) {
        if (it.status === 'received') mRecv += amt;
        else mPend += +it.amt || 0;
        if (it.recordType === 'new') mFyp += +it.premium || 0;
      }
    }
    const mAppts = appts.filter(a => a.status !== 'cancelled' && inM(a.date));
    const mApptDone = mAppts.filter(a => a.status === 'done').length;

    const wsHero = `<div class="card hero" style="background:linear-gradient(135deg,${B.esc(ws.color)},#1e293b)">
      ${B.esc(ws.icon)} ${B.esc(ws.name)} · ${B.esc(B.ymToThai(ym))}
      <big>${B.fmt(round2(mRecv))} ฿</big>
      <div class="fl-kpi-grid">
        <div class="fl-kpi"><span>รอรับเดือนนี้</span><b>${B.fmt(round2(mPend))}</b></div>
        <div class="fl-kpi"><span>สะสมปี ${Number(yr) + 543}</span><b>${B.fmt(round2(yRecv))}</b></div>
        ${ws.features.policyFields ? `<div class="fl-kpi"><span>FYP เดือนนี้</span><b>${B.fmt(round2(mFyp))}</b></div>` : `<div class="fl-kpi"><span>งานทั้งหมด</span><b>${items.length} รายการ</b></div>`}
        ${ws.features.appointments ? `<div class="fl-kpi"><span>นัดหมายเดือนนี้</span><b>${mApptDone}/${mAppts.length}</b></div>` : `<div class="fl-kpi"><span>ฟิลด์กำหนดเอง</span><b>${ws.fields.length} ฟิลด์</b></div>`}
      </div>
    </div>`;

    const hasAppt = !!ws.features.appointments;
    if (!hasAppt && wsSubTab === 'appt') wsSubTab = 'cases';
    const subBar = `<div class="card" style="padding:12px">
      <div class="subtabs ${hasAppt ? 'three-col' : ''}" style="margin-bottom:8px">
        <button type="button" data-fl-wssub="cases" class="${wsSubTab === 'cases' ? 'on' : ''}">💼 รายการ (${items.length})</button>
        ${hasAppt ? `<button type="button" data-fl-wssub="appt" class="${wsSubTab === 'appt' ? 'on' : ''}">🤝 นัดหมาย (${appts.length})</button>` : ''}
        <button type="button" data-fl-wssub="ytd" class="${wsSubTab === 'ytd' ? 'on' : ''}">🎯 เป้า/สะสม</button>
      </div>
      <div class="fl-actions" style="margin-top:0">
        <button type="button" class="on" data-fl-new-ws="${B.esc(ws.id)}">+ เพิ่มรายการ${B.esc(ws.name)}</button>
        ${hasAppt ? `<button type="button" data-fl-newappt-ws="${B.esc(ws.id)}">+ นัดหมาย</button>` : ''}
        <button type="button" data-fl-wsedit="${B.esc(ws.id)}">⚙️ ปรับแต่งฟิลด์/ฟีเจอร์</button>
      </div>
    </div>`;

    let body = '';
    if (wsSubTab === 'appt' && hasAppt) {
      const sortedAp = appts.slice().sort((a, b) => b.date.localeCompare(a.date));
      body = sortedAp.length ? sortedAp.map(renderApptCard).join('') : '<div class="card mute">ยังไม่มีนัดหมายในสายงานนี้</div>';
    } else if (wsSubTab === 'ytd') {
      body = renderYtdView(ym);
    } else {
      const sortedIt = items.slice().sort((a, b) => itemMoneyDate(b).localeCompare(itemMoneyDate(a)));
      body = sortedIt.length ? sortedIt.map(renderItemCard).join('') : `<div class="card mute">ยังไม่มีรายการในสายงาน “${B.esc(ws.name)}” — กดปุ่ม <b>+ เพิ่มรายการ</b> ด้านบนเพื่อเริ่มได้เลยครับ</div>`;
    }
    return wsHero + subBar + body;
  }

  function renderView() {
    const ym = B.getMonth();
    const workspaces = getWorkspaces();
    if (activeWsTab !== 'cal' && !workspaces.some(w => w.id === activeWsTab)) activeWsTab = 'cal';

    const wsBar = `<div class="fl-ws-bar" role="tablist" aria-label="เลือกสายงาน">
      <button type="button" data-fl-wstab="cal" class="${activeWsTab === 'cal' ? 'on' : ''}">📅 ปฏิทินรวม</button>
      ${workspaces.map(w => `<button type="button" data-fl-wstab="${B.esc(w.id)}" class="${activeWsTab === w.id ? 'on' : ''}">${B.esc(w.icon)} ${B.esc(w.name)}</button>`).join('')}
      <button type="button" id="flOpenWsMgr">⚙️ จัดการสายงาน</button>
    </div>`;

    if (activeWsTab !== 'cal') {
      return wsBar + renderWorkspaceScopedView(findWorkspace(activeWsTab), ym);
    }

    const st = stats(ym);
    const alerts = getAlerts(B.today());
    const notifyLabel = !notifySupported()
      ? '🔕 ไม่รองรับ'
      : (Notification.permission === 'denied'
        ? '🔕 ถูกบล็อก'
        : (isNotifyEnabled() ? '🔔 แจ้งเตือน: เปิด' : '🔕 แจ้งเตือน'));

    const unifiedBar = `<div class="card" style="padding:12px">
      <div class="row" style="border:0;padding:0;margin-bottom:8px;flex-wrap:wrap">
        <div>
          <div class="mute" style="font-size:.78rem">รายได้รวมทุกสายงาน · ${B.esc(B.ymToThai(ym))}</div>
          <b class="good" style="font-size:1.15rem">${B.fmt(st.received)} ฿</b> <span class="mute">· รอเข้า ${B.fmt(st.pending)} ฿</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="sm on" data-fl-new="">+ เพิ่มงาน</button>
          <button type="button" class="sm" data-fl-newnote="${B.today()}">+ บันทึก</button>
        </div>
      </div>
      <div class="fl-actions" style="margin-top:0">
        <button type="button" id="flOpenClients">🏥 แฟ้มลูกค้า</button>
        <button type="button" id="flToggleNotify">${notifyLabel}</button>
        <button type="button" id="flExportIcs">📆 ส่งออก .ics</button>
        <button type="button" id="flExportCaseCsv">⬇️ CSV</button>
      </div>
    </div>`;

    return wsBar + unifiedBar + renderAlertsCard(alerts, false) + renderCalendarHtml(ym);
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    if (bound) return;
    bound = true;

    document.addEventListener('submit', e => {
      if (e.target.id === 'flEditForm') { e.preventDefault(); submitEditForm(); }
      else if (e.target.id === 'flApptForm') { e.preventDefault(); submitApptForm(); }
      else if (e.target.id === 'flRecvForm') { e.preventDefault(); submitRecvForm(); }
      else if (e.target.id === 'flNoteForm') { e.preventDefault(); submitNoteForm(); }
      else if (e.target.id === 'flCatForm') { e.preventDefault(); submitCatForm(); }
      else if (e.target.id === 'flWcForm') { e.preventDefault(); submitWorkCatForm(); }
      else if (e.target.id === 'flWsForm') { e.preventDefault(); submitWsForm(); }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (document.getElementById('flEditModal')?.classList.contains('show')) closeEditModal();
        if (document.getElementById('flApptModal')?.classList.contains('show')) closeApptModal();
        if (document.getElementById('flRecvModal')?.classList.contains('show')) closeRecvModal();
        if (document.getElementById('flRevertModal')?.classList.contains('show')) closeRevertModal();
        if (document.getElementById('flDaySheet')?.classList.contains('show')) closeDaySheet();
        if (document.getElementById('flNoteModal')?.classList.contains('show')) closeNoteModal();
        if (document.getElementById('flCatModal')?.classList.contains('show')) closeCatModal();
        if (document.getElementById('flWorkCatModal')?.classList.contains('show')) closeWorkCatModal();
        if (document.getElementById('flWsModal')?.classList.contains('show')) closeWsModal();
      }
    });

    document.addEventListener('input', e => {
      if (e.target.id === 'flPremium' || e.target.id === 'flCommRate') {
        recalcCommissionFromRate();
      } else if (e.target.id === 'flSearch') {
        caseSearchQ = e.target.value;
        const box = document.getElementById('flListResults');
        if (box) box.innerHTML = renderCasesListResults(B.getMonth());
      } else if (e.target.id === 'flApSearch') {
        apptSearchQ = e.target.value;
        const box = document.getElementById('flApListResults');
        if (box) box.innerHTML = renderApptListResults(B.getMonth());
      }
    });

    document.addEventListener('change', e => {
      if (e.target.id === 'flCaseScope') {
        caseScope = e.target.value;
        const box = document.getElementById('flListResults');
        if (box) box.innerHTML = renderCasesListResults(B.getMonth());
      } else if (e.target.id === 'flApScope') {
        apptScope = e.target.value;
        const box = document.getElementById('flApListResults');
        if (box) box.innerHTML = renderApptListResults(B.getMonth());
      } else if (e.target.id === 'flApStageF') {
        apptStageFilter = e.target.value;
        const box = document.getElementById('flApListResults');
        if (box) box.innerHTML = renderApptListResults(B.getMonth());
      } else if (e.target.id === 'flItemWsSel') {
        const w = findWorkspace(e.target.value);
        const csSel = document.getElementById('flCustomStatusSel');
        if (csSel) csSel.innerHTML = (w.statuses || []).map(s => `<option value="${B.esc(s)}">${B.esc(s)}</option>`).join('');
        renderCustomFieldsInputs(w, {});
        syncEditTypeUI();
      } else if (e.target.id === 'flWsPreset') {
        applyPresetToWsForm(e.target.value);
      } else if (e.target.id === 'flWsNewFldType') {
        const wrap = document.getElementById('flWsNewFldOptWrap');
        if (wrap) wrap.style.display = e.target.value === 'select' ? 'block' : 'none';
      } else if (e.target.id === 'flWorkCatSel') {
        syncEditTypeUI();
      } else if (e.target.id === 'flNtCat' && !editingNoteId) {
        const todoChk = document.getElementById('flNtIsTodo');
        if (todoChk) todoChk.checked = (e.target.value === 'nc_todo');
      }
    });

    document.addEventListener('click', e => {
      if (e.target.id === 'flEditModal') { closeEditModal(); return; }
      if (e.target.id === 'flApptModal') { closeApptModal(); return; }
      if (e.target.id === 'flRecvModal') { closeRecvModal(); return; }
      if (e.target.id === 'flRevertModal') { closeRevertModal(); return; }
      if (e.target.id === 'flDaySheet') { closeDaySheet(); return; }
      if (e.target.id === 'flNoteModal') { closeNoteModal(); return; }
      if (e.target.id === 'flCatModal') { closeCatModal(); return; }
      if (e.target.id === 'flWorkCatModal') { closeWorkCatModal(); return; }
      if (e.target.id === 'flWsModal') { closeWsModal(); return; }

      const btn = e.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;

      if (btn.id === 'flCloseEdit' || btn.id === 'flCancelEdit') { closeEditModal(); return; }
      if (btn.id === 'flCloseAppt' || btn.id === 'flCancelAppt') { closeApptModal(); return; }
      if (btn.id === 'flCloseRecv' || btn.id === 'flCancelRecv') { closeRecvModal(); return; }
      if (btn.id === 'flRevCancel' || btn.id === 'flCloseRev') { closeRevertModal(); return; }
      if (btn.id === 'flRevBoth') { doRevert(true); return; }
      if (btn.id === 'flRevOnly') { doRevert(false); return; }

      if (d.flRtype) {
        editRecordType = d.flRtype;
        const dr = getStore().defaultRates || { fycRate: 20, rycRate: 5 };
        if (!editingId && editRecordType !== 'other') {
          document.getElementById('flCommRate').value = editRecordType === 'new' ? dr.fycRate : dr.rycRate;
          if (editRecordType === 'renewal') {
            document.getElementById('flPolicyYear').value = Math.max(2, +document.getElementById('flPolicyYear').value || 2);
            document.getElementById('flPolicyStage').value = 'issued';
            document.getElementById('flRemind').value = '14';
          } else {
            document.getElementById('flPolicyYear').value = 1;
            document.getElementById('flPolicyStage').value = 'submitted';
            document.getElementById('flRemind').value = '3';
          }
          recalcCommissionFromRate();
        }
        syncEditTypeUI();
        return;
      }

      if (d.flRate !== undefined) {
        document.getElementById('flCommRate').value = d.flRate;
        recalcCommissionFromRate();
        return;
      }

      if (recvId && (btn.id === 'flWhtFull' || btn.id === 'flWht3' || btn.id === 'flWht5')) {
        const it = getStore().items.find(x => x.id === recvId);
        if (it) {
          const inp = document.getElementById('flRecvAmt');
          const base = it.amt > 0 ? it.amt : Math.max(0, +inp.value || 0);
          const factor = btn.id === 'flWht3' ? 0.97 : (btn.id === 'flWht5' ? 0.95 : 1);
          inp.value = round2(base * factor);
        }
        return;
      }

      if (btn.id === 'flSaveGoals') {
        const store = getStore();
        const ym = B.getMonth();
        const yr = ym.slice(0, 4);
        const numVal = id => Math.max(0, round2(+document.getElementById(id).value || 0));

        const mFyp = numVal('flSetMFyp'), mTot = numVal('flSetMTotal');
        if (mFyp > 0) store.monthlyFypTargets[ym] = mFyp; else delete store.monthlyFypTargets[ym];
        if (mTot > 0) store.monthlyTargets[ym] = mTot; else delete store.monthlyTargets[ym];

        const yFyp = numVal('flSetYFyp'), yFyc = numVal('flSetYFyc'), yRyc = numVal('flSetYRyc'), yTot = numVal('flSetYTotal');
        if (yFyp || yFyc || yRyc || yTot) store.annualTargets[yr] = { fyp: yFyp, fyc: yFyc, ryc: yRyc, total: yTot };
        else delete store.annualTargets[yr];

        const curDr = store.defaultRates || { fycRate: 20, rycRate: 5 };
        const rawFycR = document.getElementById('flDefFycRate').value.trim();
        const rawRycR = document.getElementById('flDefRycRate').value.trim();
        store.defaultRates = {
          fycRate: rawFycR === '' ? curDr.fycRate : Math.max(0, Math.min(200, round2(+rawFycR || 0))),
          rycRate: rawRycR === '' ? curDr.rycRate : Math.max(0, Math.min(200, round2(+rawRycR || 0)))
        };

        commitCfg();
        B.render(1);
        B.status('บันทึกเป้าหมายและอัตรา % ค่าเริ่มต้นแล้ว', 'good');
        return;
      }

      if (btn.id === 'flToggleNotify') { toggleBrowserNotify(); return; }
      if (btn.id === 'flExportIcs') { exportIcs(B.getMonth()); return; }
      if (btn.id === 'flExportCaseCsv') { exportCasesCsv(); return; }
      if (btn.id === 'flExportApptCsv') { exportApptsCsv(); return; }

      if (d.flVmode) { viewMode = d.flVmode; armedDelKey = null; B.render(1); return; }
      if (d.flCalmode) { calMode = d.flCalmode; armedDelKey = null; B.render(1); return; }
      if (btn.id === 'flCloseDaySheet') { closeDaySheet(); return; }
      if (btn.id === 'flDsAddNote') { closeDaySheet(); openNoteModal(null, selectedDay); return; }
      if (btn.id === 'flDsAddAppt') { closeDaySheet(); openApptModal(null, selectedDay); return; }
      if (btn.id === 'flDsAddCase') { closeDaySheet(); openEditModal(null, selectedDay); return; }
      if (btn.id === 'flCloseNote' || btn.id === 'flCancelNote') { closeNoteModal(); return; }
      if (btn.id === 'flOpenCatFromNote' || btn.id === 'flManageCats') { openCatModal(); return; }
      if (btn.id === 'flCloseCat') { closeCatModal(); return; }
      if (btn.id === 'flToggleWorkMode') {
        if (B.setWorkMode) B.setWorkMode(isGeneralMode() ? 'insurance' : 'general');
        return;
      }
      if (btn.id === 'flManageWorkCats' || btn.id === 'flOpenWcFromEdit') { openWorkCatModal(); return; }
      if (btn.id === 'flCloseWc') { closeWorkCatModal(); return; }
      if (btn.id === 'flOpenWsMgr') { openWsModal(null); return; }
      if (btn.id === 'flCloseWs') { closeWsModal(); return; }
      if (btn.id === 'flWsResetBtn') { openWsModal(null); return; }
      if (d.flWstab) { activeWsTab = d.flWstab; armedDelKey = null; B.render(1); return; }
      if (d.flWssub) { wsSubTab = d.flWssub; armedDelKey = null; B.render(1); return; }
      if (d.flNewWs) { openEditModal(null, B.today(), { wsId: d.flNewWs }); return; }
      if (d.flNewapptWs) { openApptModal(null, B.today(), { wsId: d.flNewapptWs }); return; }
      if (d.flWsedit) { openWsModal(d.flWsedit); return; }
      if (d.flWscolor) { selectedWsColor = d.flWscolor; renderWsModalContent(); return; }
      if (btn.id === 'flWsAddFldBtn') {
        const lbl = document.getElementById('flWsNewFldLbl').value.trim();
        const type = document.getElementById('flWsNewFldType').value;
        const opts = type === 'select' ? document.getElementById('flWsNewFldOpts').value.split(',').map(x => x.trim()).filter(Boolean) : [];
        if (!lbl) return;
        wsDraftFields.push({ id: genId('f'), label: lbl, type, options: opts });
        document.getElementById('flWsNewFldLbl').value = '';
        document.getElementById('flWsNewFldOpts').value = '';
        renderWsDraftFields();
        return;
      }
      if (d.flWsrmfld !== undefined) {
        wsDraftFields.splice(Number(d.flWsrmfld), 1);
        renderWsDraftFields();
        return;
      }
      if (d.flWsdel) {
        const dk = 'ws:' + d.flWsdel;
        if (armedDelKey !== dk) { armedDelKey = dk; renderWsModalContent(); return; }
        const store = getStore();
        if (store.workspaces.length <= 1) return;
        store.workspaces = store.workspaces.filter(w => w.id !== d.flWsdel);
        const fbId = store.workspaces[0].id;
        store.items.forEach(i => { if (i.wsId === d.flWsdel) i.wsId = fbId; });
        store.appointments.forEach(a => { if (a.wsId === d.flWsdel) a.wsId = fbId; });
        if (activeWsTab === d.flWsdel) activeWsTab = 'cal';
        armedDelKey = null; editingWsId = null;
        commitCfg(); renderWsModalContent(); B.render(1);
        B.status('ลบสายงานแล้ว (ย้ายรายการเดิมไปสายงานเริ่มต้นให้แล้ว)');
        return;
      }
      if (btn.id === 'flWcReset') {
        editingWorkCatId = null; selectedWcColor = NOTE_COLORS[1];
        document.getElementById('flWcName').value = '';
        document.getElementById('flWcIcon').value = '💼';
        document.getElementById('flWcUseComm').checked = false;
        renderWorkCatModalContent(); return;
      }
      if (d.flWccolor) { selectedWcColor = d.flWccolor; renderWorkCatModalContent(); return; }
      if (d.flWcedit) {
        const c = getStore().workCats.find(x => x.id === d.flWcedit);
        if (c) {
          editingWorkCatId = c.id; selectedWcColor = c.color;
          document.getElementById('flWcName').value = c.name;
          document.getElementById('flWcIcon').value = c.icon;
          document.getElementById('flWcUseComm').checked = !!c.useComm;
          renderWorkCatModalContent();
        }
        return;
      }
      if (d.flWcdel) {
        const delKey = 'wc:' + d.flWcdel;
        if (armedDelKey !== delKey) { armedDelKey = delKey; renderWorkCatModalContent(); return; }
        const store = getStore();
        if (store.workCats.length <= 1) return;
        store.workCats = store.workCats.filter(x => x.id !== d.flWcdel);
        const fbId = store.workCats[0].id;
        store.items.forEach(i => { if (i.workCatId === d.flWcdel) i.workCatId = fbId; });
        armedDelKey = null; editingWorkCatId = null;
        commitCfg(); renderWorkCatModalContent(); syncWorkCatSelect(); B.render(1);
        B.status('ลบกลุ่มงานแล้ว (ย้ายรายการเดิมไปกลุ่มเริ่มต้นให้แล้ว)');
        return;
      }
      if (btn.id === 'flCatReset') {
        editingCatId = null; selectedCatColor = NOTE_COLORS[0];
        document.getElementById('flCatName').value = '';
        document.getElementById('flCatIcon').value = '📝';
        renderCatModalContent(); return;
      }
      if (d.flCatcolor) { selectedCatColor = d.flCatcolor; renderCatModalContent(); return; }
      if (d.flCatedit) {
        const c = getStore().noteCats.find(x => x.id === d.flCatedit);
        if (c) {
          editingCatId = c.id; selectedCatColor = c.color;
          document.getElementById('flCatName').value = c.name;
          document.getElementById('flCatIcon').value = c.icon;
          renderCatModalContent();
        }
        return;
      }
      if (d.flCatdel) {
        const delKey = 'cat:' + d.flCatdel;
        if (armedDelKey !== delKey) { armedDelKey = delKey; renderCatModalContent(); return; }
        const store = getStore();
        if (store.noteCats.length <= 1) return;
        store.noteCats = store.noteCats.filter(x => x.id !== d.flCatdel);
        const fbId = store.noteCats[0].id;
        store.notes.forEach(n => { if (n.catId === d.flCatdel) n.catId = fbId; });
        armedDelKey = null; editingCatId = null;
        commitCfg(); renderCatModalContent(); syncNoteCatSelect(); B.render(1);
        B.status('ลบหมวดหมู่แล้ว (ย้ายบันทึกเดิมไปหมวดเริ่มต้นให้แล้ว)');
        return;
      }
      if (d.flNewnote !== undefined) { closeDaySheet(); openNoteModal(null, d.flNewnote || selectedDay); return; }
      if (d.flNtedit) { closeDaySheet(); openNoteModal(d.flNtedit, ''); return; }
      if (d.flNtdone) {
        const nt = getStore().notes.find(x => x.id === d.flNtdone);
        if (nt) {
          nt.done = !nt.done;
          commitCfg(); B.render(1);
          if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay);
        }
        return;
      }
      if (d.flNtdel) {
        const delKey = 'note:' + d.flNtdel;
        if (armedDelKey !== delKey) {
          armedDelKey = delKey; B.render(1);
          if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay, true);
          return;
        }
        const store = getStore();
        const idx = store.notes.findIndex(x => x.id === d.flNtdel);
        if (idx < 0) { armedDelKey = null; return; }
        const removed = { ...store.notes[idx] };
        store.notes.splice(idx, 1);
        armedDelKey = null;
        commitCfg(); B.render(1);
        if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay);
        B.showUndo({ type: 'freelance', sub: 'restoreNote', prevNote: removed, index: idx }, `ลบบันทึก "${removed.title}" แล้ว`);
        return;
      }
      if (d.flDay) { selectedDay = d.flDay; armedDelKey = null; B.render(1); openDaySheet(d.flDay); return; }
      if (d.flCtype) { caseTypeFilter = d.flCtype; armedDelKey = null; B.render(1); return; }
      if (d.flCstat) { caseStatusFilter = d.flCstat; armedDelKey = null; B.render(1); return; }
      if (d.flApstat) { apptStatusFilter = d.flApstat; armedDelKey = null; B.render(1); return; }

      if (d.flNew !== undefined) { openEditModal(null, d.flNew || ''); return; }
      if (d.flEdit) { closeDaySheet(); openEditModal(d.flEdit, ''); return; }
      if (d.flRecv) { closeDaySheet(); openRecvModal(d.flRecv); return; }
      if (d.flRevert) { closeDaySheet(); openRevertModal(d.flRevert); return; }
      if (d.flRelink) { closeDaySheet(); openRecvModal(d.flRelink); return; }
      if (d.flMkren) { closeDaySheet(); openRenewalFromItem(d.flMkren); return; }
      if (d.flEditlinked) { closeEditModal(); B.openEditTxModal(d.flEditlinked); return; }
      if (d.flWork) {
        const it = getStore().items.find(x => x.id === d.flWork);
        if (it) {
          it.workDone = !it.workDone;
          commitCfg();
          B.render(1);
          if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay);
          B.status(it.workDone ? `ทำเครื่องหมาย "${it.title}" เสร็จแล้ว` : `เปลี่ยน "${it.title}" กลับเป็นรอดำเนินการ`);
        }
        return;
      }
      if (d.flDel) {
        const delKey = 'item:' + d.flDel;
        if (armedDelKey !== delKey) {
          armedDelKey = delKey; B.render(1);
          if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay, true);
          return;
        }
        const store = getStore();
        const idx = store.items.findIndex(x => x.id === d.flDel);
        if (idx < 0) { armedDelKey = null; return; }
        const removed = { ...store.items[idx] };
        store.items.splice(idx, 1);
        armedDelKey = null;
        commitCfg();
        B.render(1);
        if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay);
        B.showUndo({ type: 'freelance', sub: 'restoreItem', prevItem: removed, index: idx }, `ลบ "${removed.title}" แล้ว`);
        return;
      }

      if (d.flNewappt !== undefined) { openApptModal(null, d.flNewappt || ''); return; }
      if (d.flApedit) { closeDaySheet(); openApptModal(d.flApedit, ''); return; }
      if (d.flApconv) { closeDaySheet(); openConvertAppt(d.flApconv); return; }
      if (d.flApdone) {
        const ap = getStore().appointments.find(x => x.id === d.flApdone);
        if (ap) {
          ap.status = ap.status === 'done' ? 'planned' : 'done';
          commitCfg();
          B.render(1);
          if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay);
          B.status(ap.status === 'done' ? `บันทึกเข้าพบ "${ap.client || ap.title}" แล้ว` : `เปลี่ยน "${ap.client || ap.title}" กลับเป็นรอนัดหมาย`, 'good');
        }
        return;
      }
      if (d.flApdel) {
        const delKey = 'appt:' + d.flApdel;
        if (armedDelKey !== delKey) {
          armedDelKey = delKey; B.render(1);
          if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay, true);
          return;
        }
        const store = getStore();
        const idx = store.appointments.findIndex(x => x.id === d.flApdel);
        if (idx < 0) { armedDelKey = null; return; }
        const removed = { ...store.appointments[idx] };
        store.appointments.splice(idx, 1);
        armedDelKey = null;
        commitCfg();
        B.render(1);
        if (document.getElementById('flDaySheet')?.classList.contains('show')) openDaySheet(selectedDay);
        B.showUndo({ type: 'freelance', sub: 'restoreAppt', prevAppt: removed, index: idx }, `ลบนัดพบ "${removed.client || removed.title}" แล้ว`);
      }
    });
  }

  function init(bridge) {
    B = bridge;
    injectStyles();
    injectModals();
    bindEvents();
  }

  window.FreelanceModule = {
    init,
    sanitize,
    renderView,
    renderHomeSummary,
    stats,
    getAlerts,
    checkBrowserNotify,
    applyUndo,
    openEditModal,
    openApptModal,
    openNoteModal
  };
})();
