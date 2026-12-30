/* finance-pro.js — โมดูลการเงินระดับมืออาชีพ (v1.0)
 * 1. ยอดคงเหลือรายบัญชี & โอนระหว่างบัญชี (Account Reconciliation & Inter-Account Transfers)
 * 2. สรุปภาษีหัก ณ ที่จ่าย (WHT) & รายการลดหย่อนภาษีประจำปี (Tax & WHT Helper)
 * 3. รายงานสรุป 1 หน้าสำหรับพิมพ์ / บันทึก PDF (Printable 1-Page Executive Report)
 * เก็บข้อมูลใน cfg.finPro เพื่อซิงค์ Cloud & สำรอง JSON อัตโนมัติ
 * Zero external dependencies — ทำงานออฟไลน์ 100%
 */
(function () {
  'use strict';

  const TAX_GROUPS = [
    { id: 'wht', label: '🧾 ภาษีหัก ณ ที่จ่าย (เพิ่มเอง)', cap: 0 },
    { id: 'life', label: '🛡️ ประกันชีวิตทั่วไป (สูงสุด 100,000)', cap: 100000 },
    { id: 'health', label: '🏥 ประกันสุขภาพตนเอง (สูงสุด 25,000)', cap: 25000 },
    { id: 'fund', label: '📈 กองทุน RMF / SSF / ThaiESG', cap: 500000 },
    { id: 'donate', label: '🙏 เงินบริจาค', cap: 0 },
    { id: 'other', label: '📋 ลดหย่อนอื่น ๆ (ดอกเบี้ยบ้าน/ช้อปดีมีคืน)', cap: 0 }
  ];

  let B = null;
  let bound = false;
  let armedDel = null;

  function defaultData() {
    return {
      opening: {},   // wayName -> number
      transfers: [], // { id, date, from, to, amt, note }
      taxItems: []   // { id, year, group, title, amt, note }
    };
  }

  function sanitize(raw) {
    const out = defaultData();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    if (raw.opening && typeof raw.opening === 'object' && !Array.isArray(raw.opening)) {
      for (const [k, v] of Object.entries(raw.opening)) {
        const n = B ? B.round2(+v || 0) : Math.round((+v || 0) * 100) / 100;
        if (k && Number.isFinite(n)) out.opening[String(k)] = n;
      }
    }
    if (Array.isArray(raw.transfers)) {
      const seen = new Set();
      for (const r of raw.transfers) {
        if (!r || typeof r !== 'object') continue;
        const date = String(r.date || '').trim();
        const from = String(r.from || '').trim();
        const to = String(r.to || '').trim();
        const amt = B ? B.round2(+r.amt || 0) : Math.round((+r.amt || 0) * 100) / 100;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !from || !to || from === to || !(amt > 0)) continue;
        const id = String(r.id || '').trim() || (B ? B.genId('tr') : 'tr' + Date.now());
        if (seen.has(id)) continue;
        seen.add(id);
        out.transfers.push({ id, date, from, to, amt, note: String(r.note ?? '').trim() });
      }
    }
    if (Array.isArray(raw.taxItems)) {
      const seen = new Set();
      for (const r of raw.taxItems) {
        if (!r || typeof r !== 'object') continue;
        const year = String(r.year || '').trim();
        const title = String(r.title || '').trim();
        const amt = B ? B.round2(+r.amt || 0) : Math.round((+r.amt || 0) * 100) / 100;
        if (!/^\d{4}$/.test(year) || !title || !(amt > 0)) continue;
        const id = String(r.id || '').trim() || (B ? B.genId('txi') : 'txi' + Date.now());
        if (seen.has(id)) continue;
        seen.add(id);
        const grp = TAX_GROUPS.some(g => g.id === r.group) ? r.group : 'other';
        out.taxItems.push({ id, year, group: grp, title, amt, note: String(r.note ?? '').trim() });
      }
    }
    return out;
  }

  function getStore() {
    const cfg = B.getCfg();
    if (!cfg.finPro || typeof cfg.finPro !== 'object') cfg.finPro = defaultData();
    const s = cfg.finPro;
    if (!s.opening || typeof s.opening !== 'object') s.opening = {};
    if (!Array.isArray(s.transfers)) s.transfers = [];
    if (!Array.isArray(s.taxItems)) s.taxItems = [];
    return s;
  }

  function commitCfg() {
    B.saveLocal();
    B.scheduleSync('cfg', { action: 'saveConfig', cfg: B.getCfg() });
  }

  // ---------- 1. Account Balances & Transfers ----------
  function computeAccountBalances() {
    const store = getStore();
    const txList = B.getTx();
    const ways = [...new Set([
      ...B.getWays(),
      ...Object.keys(store.opening),
      ...txList.map(t => t.way).filter(Boolean),
      ...store.transfers.flatMap(tr => [tr.from, tr.to])
    ])];

    const rows = ways.map(way => {
      const opening = +store.opening[way] || 0;
      let inc = 0, exp = 0, trIn = 0, trOut = 0;
      for (const t of txList) {
        if (t.way !== way) continue;
        const a = +t.amt || 0;
        if (B.isIncCat(t.cat)) inc += a;
        else exp += a;
      }
      for (const tr of store.transfers) {
        const a = +tr.amt || 0;
        if (tr.to === way) trIn += a;
        if (tr.from === way) trOut += a;
      }
      const balance = B.round2(opening + inc - exp + trIn - trOut);
      return { way, opening, inc: B.round2(inc), exp: B.round2(exp), trIn: B.round2(trIn), trOut: B.round2(trOut), balance };
    });

    const totalBalance = B.round2(rows.reduce((s, r) => s + r.balance, 0));
    return { rows, totalBalance };
  }

  function renderAccountsView() {
    const store = getStore();
    const { rows, totalBalance } = computeAccountBalances();
    const recentTransfers = store.transfers.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15);

    const accCards = rows.map(r => `
      <div class="card">
        <div class="row" style="border:0;padding:0;align-items:flex-start">
          <div>
            <b>🏧 ${B.esc(r.way)}</b>
            <div class="mute" style="font-size:.78rem">รับ +${B.fmt(r.inc)} · จ่าย -${B.fmt(r.exp)}${(r.trIn || r.trOut) ? ` · โอน +${B.fmt(r.trIn)}/-${B.fmt(r.trOut)}` : ''}</div>
          </div>
          <b class="${r.balance >= 0 ? 'good' : 'bad'}" style="font-size:1.1rem">${B.fmt(r.balance)} ฿</b>
        </div>
        <details style="margin-top:4px">
          <summary>ตั้งยอดยกมาตั้งต้น (${B.fmt(r.opening)} ฿)</summary>
          <div class="search-row" style="margin-top:6px">
            <input type="number" inputmode="decimal" step="0.01" data-fp-open-inp="${B.esc(r.way)}" value="${r.opening || ''}" placeholder="ยอดตั้งต้นในบัญชี">
            <button type="button" class="sm on" data-fp-saveopen="${B.esc(r.way)}">บันทึก</button>
          </div>
        </details>
      </div>
    `).join('');

    const trList = recentTransfers.length
      ? recentTransfers.map(tr => {
          const dk = 'tr:' + tr.id;
          return `<div class="row">
            <div style="min-width:0;flex:1">
              <b>${B.esc(tr.from)} → ${B.esc(tr.to)}</b>
              <div class="mute">${B.esc(B.fmtThaiDate(tr.date))}${tr.note ? ' · ' + B.esc(tr.note) : ''}</div>
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              <b>${B.fmt(tr.amt)} ฿</b>
              <button type="button" class="sm ${armedDel === dk ? 'danger' : ''}" data-fp-deltr="${B.esc(tr.id)}">${armedDel === dk ? 'ยืนยันลบ' : 'ลบ'}</button>
            </div>
          </div>`;
        }).join('')
      : '<div class="mute">ยังไม่มีรายการโอนระหว่างบัญชี (การโอนระหว่างบัญชีจะไม่ถูกนับเป็นรายรับหรือรายจ่าย)</div>';

    return `
      <div class="card">
        <div class="row" style="border:0;padding:0;margin-bottom:6px;flex-wrap:wrap">
          <div>
            <h2 style="margin:0">🏧 ยอดคงเหลือรวมทุกบัญชี</h2>
            <div class="mute">คำนวณจากยอดตั้งต้น + รายรับ − รายจ่าย ± โอนระหว่างบัญชี</div>
          </div>
          <b class="${totalBalance >= 0 ? 'good' : 'bad'}" style="font-size:1.25rem">${B.fmt(totalBalance)} ฿</b>
        </div>
        <div class="two" style="margin-top:8px">
          <button type="button" id="fpBtnNewTransfer" class="sm on">⇄ โอนระหว่างบัญชี</button>
          <button type="button" id="fpBtnOpenTax" class="sm">🧾 สรุปภาษี & WHT</button>
        </div>
      </div>
      <div class="grid-cards">${accCards}</div>
      <div class="card" style="margin-top:12px">
        <h2>⇄ ประวัติโอนระหว่างบัญชีล่าสุด</h2>
        ${trList}
      </div>
    `;
  }

  // ---------- 2. Tax & WHT Helper ----------
  function computeTaxSummary(year) {
    const store = getStore();
    const cfg = B.getCfg();
    const txList = B.getTx();

    // Auto WHT from freelance/insurance received items where amt > receivedAmt
    const flItems = cfg.freelance?.items || [];
    let autoWht = 0, autoWhtCount = 0, autoGrossInc = 0;
    for (const it of flItems) {
      if (it.status !== 'received') continue;
      const d = it.receivedDate || it.payDate || it.dueDate || '';
      if (!d.startsWith(year)) continue;
      const gross = +it.amt || 0;
      const net = +it.receivedAmt || gross;
      autoGrossInc += gross;
      if (gross > net + 0.009) {
        autoWht += (gross - net);
        autoWhtCount++;
      }
    }

    // Auto insurance premium from tx (หมวด เบี้ยประกันเฉลี่ย/เดือน)
    let autoInsPrem = 0;
    for (const t of txList) {
      if (String(t.date || '').startsWith(year) && t.cat === 'เบี้ยประกันเฉลี่ย/เดือน') {
        autoInsPrem += (+t.amt || 0);
      }
    }

    const manualItems = store.taxItems.filter(x => x.year === year);
    const manualWht = manualItems.filter(x => x.group === 'wht').reduce((s, x) => s + (+x.amt || 0), 0);
    const manualDeduct = manualItems.filter(x => x.group !== 'wht').reduce((s, x) => s + (+x.amt || 0), 0);

    return {
      year,
      beYear: Number(year) + 543,
      autoWht: B.round2(autoWht),
      autoWhtCount,
      autoGrossInc: B.round2(autoGrossInc),
      manualWht: B.round2(manualWht),
      totalWht: B.round2(autoWht + manualWht),
      autoInsPrem: B.round2(autoInsPrem),
      manualDeduct: B.round2(manualDeduct),
      totalDeduct: B.round2(autoInsPrem + manualDeduct),
      manualItems
    };
  }

  function renderTaxModalBody() {
    const year = B.getMonth().slice(0, 4);
    const s = computeTaxSummary(year);
    const grpMap = Object.fromEntries(TAX_GROUPS.map(g => [g.id, g]));

    const itemsHtml = s.manualItems.length
      ? s.manualItems.map(x => {
          const dk = 'txi:' + x.id;
          return `<div class="row">
            <div style="min-width:0;flex:1">
              <b>${B.esc(x.title)}</b>
              <div class="mute">${B.esc(grpMap[x.group]?.label || x.group)}${x.note ? ' · ' + B.esc(x.note) : ''}</div>
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              <b>${B.fmt(x.amt)} ฿</b>
              <button type="button" class="sm ${armedDel === dk ? 'danger' : ''}" data-fp-deltax="${B.esc(x.id)}">${armedDel === dk ? 'ยืนยันลบ' : 'ลบ'}</button>
            </div>
          </div>`;
        }).join('')
      : '<div class="mute">ยังไม่มีรายการภาษี/ลดหย่อนที่เพิ่มเองในปีนี้</div>';

    document.getElementById('fpTaxTitle').textContent = `🧾 สรุปภาษี & ลดหย่อน ปี ${s.beYear}`;
    document.getElementById('fpTaxSummary').innerHTML = `
      <div class="two" style="margin-bottom:10px">
        <div class="mini-box">
          <span class="mute">ภาษีหัก ณ ที่จ่าย (WHT) สะสม</span>
          <b class="good" style="font-size:1.1rem">${B.fmt(s.totalWht)} ฿</b>
          <div class="mute" style="font-size:.72rem">จากงานประกัน ${B.fmt(s.autoWht)} (${s.autoWhtCount} เคส) + เพิ่มเอง ${B.fmt(s.manualWht)}</div>
        </div>
        <div class="mini-box">
          <span class="mute">รายการลดหย่อนสะสม</span>
          <b style="font-size:1.1rem">${B.fmt(s.totalDeduct)} ฿</b>
          <div class="mute" style="font-size:.72rem">เบี้ยประกันในสมุด ${B.fmt(s.autoInsPrem)} + เพิ่มเอง ${B.fmt(s.manualDeduct)}</div>
        </div>
      </div>
      <div class="sec-title" style="margin-top:6px">รายการที่บันทึกเพิ่มเติม (${s.manualItems.length})</div>
      <div style="margin-bottom:10px">${itemsHtml}</div>
    `;
  }

  // ---------- 3. Printable 1-Page Executive PDF Report ----------
  function openPrintableReport() {
    const ym = B.getMonth();
    const yr = ym.slice(0, 4);
    const p = B.plan();
    const w = B.wealthSummary();
    const acc = computeAccountBalances();
    const tax = computeTaxSummary(yr);
    const flStats = (window.FreelanceModule && typeof window.FreelanceModule.stats === 'function')
      ? window.FreelanceModule.stats(ym) : null;
    const f = n => B.fmtRaw(n);
    const netCash = p.inc - p.exp;
    const saveRate = p.inc > 0 ? Math.round((netCash / p.inc) * 100) : 0;

    const win = window.open('', '_blank');
    if (!win) {
      B.status('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปเพื่อพิมพ์รายงาน', 'warn');
      return;
    }

    const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>รายงานการเงิน ${B.esc(B.ymToThai(ym))}</title>
<style>
  body{font:13px/1.45 system-ui,-apple-system,"Noto Sans Thai",sans-serif;color:#111;margin:0;padding:20px;background:#fff}
  .page{max-width:780px;margin:0 auto}
  .head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #0f766e;padding-bottom:8px;margin-bottom:14px}
  h1{margin:0;font-size:1.35rem;color:#0f766e}
  h2{margin:14px 0 6px;font-size:1rem;border-left:3px solid #0f766e;padding-left:8px}
  .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}
  .box{border:1px solid #d4d4d4;border-radius:8px;padding:8px 10px}
  .box span{display:block;font-size:.75rem;color:#555}
  .box b{display:block;font-size:1.05rem;margin-top:2px}
  table{width:100%;border-collapse:collapse;font-size:.86rem;margin-bottom:10px}
  th,td{border-bottom:1px solid #e5e5e5;padding:5px 6px;text-align:left}
  th:last-child,td:last-child{text-align:right}
  .good{color:#15803d}.bad{color:#b91c1c}
  .noprint{margin-bottom:14px;display:flex;gap:8px}
  .noprint button{padding:8px 14px;border-radius:8px;border:1px solid #0f766e;background:#0f766e;color:#fff;cursor:pointer;font-weight:600}
  @media print{.noprint{display:none}body{padding:0}}
</style></head><body><div class="page">
  <div class="noprint"><button onclick="window.print()">🖨️ พิมพ์ / บันทึกเป็น PDF</button><button style="background:#fff;color:#111" onclick="window.close()">ปิดหน้าต่าง</button></div>
  <div class="head">
    <div><h1>📒 รายงานสรุปการเงินส่วนตัว</h1><div>ประจำเดือน ${B.esc(B.ymToThai(ym))}</div></div>
    <div style="text-align:right;font-size:.8rem;color:#555">พิมพ์เมื่อ: ${B.esc(B.fmtThaiDate(B.today()))}</div>
  </div>

  <h2>1. กระแสเงินสดประจำเดือน</h2>
  <div class="grid">
    <div class="box"><span>รายรับรวม</span><b class="good">${f(p.inc)} ฿</b></div>
    <div class="box"><span>รายจ่ายรวม</span><b class="bad">${f(p.exp)} ฿</b></div>
    <div class="box"><span>คงเหลือสุทธิ (${saveRate}%)</span><b class="${netCash >= 0 ? 'good' : 'bad'}">${f(netCash)} ฿</b></div>
    <div class="box"><span>เงินกันชนสะสม</span><b>${f(p.buf)} ฿</b></div>
  </div>

  <h2>2. ความมั่งคั่งสุทธิ (Net Worth) & ยอดรายบัญชี</h2>
  <div class="grid">
    <div class="box"><span>สินทรัพย์รวม</span><b>${f(w.totalAssets)} ฿</b></div>
    <div class="box"><span>หนี้สินคงค้าง</span><b class="bad">${f(w.totalDebt)} ฿</b></div>
    <div class="box"><span>Net Worth</span><b class="${w.netWorth >= 0 ? 'good' : 'bad'}">${f(w.netWorth)} ฿</b></div>
    <div class="box"><span>รวมยอดทุกบัญชี</span><b>${f(acc.totalBalance)} ฿</b></div>
  </div>
  <table>
    <thead><tr><th>บัญชี / ช่องทาง</th><th>ยอดตั้งต้น</th><th>รับ / จ่ายสะสม</th><th>คงเหลือสุทธิ</th></tr></thead>
    <tbody>${acc.rows.map(r => `<tr><td>${B.esc(r.way)}</td><td>${f(r.opening)}</td><td>+${f(r.inc)} / -${f(r.exp)}</td><td><b>${f(r.balance)} ฿</b></td></tr>`).join('')}</tbody>
  </table>

  ${flStats ? `<h2>3. สรุปผลงานสายประกันชีวิต / ฟรีแลนซ์ (${B.esc(B.ymToThai(ym))})</h2>
  <div class="grid">
    <div class="box"><span>FYP ออกแล้ว</span><b>${f(flStats.fypIssued)} ฿</b></div>
    <div class="box"><span>FYC เข้าแล้ว / รอ</span><b class="good">${f(flStats.fycReceived)} ฿</b></div>
    <div class="box"><span>RYC เข้าแล้ว / รอ</span><b class="good">${f(flStats.rycReceived)} ฿</b></div>
    <div class="box"><span>นัดพบลูกค้า</span><b>${flStats.apptDone} / ${flStats.apptTotal} ราย</b></div>
  </div>` : ''}

  <h2>4. สรุปภาษีหัก ณ ที่จ่าย (WHT) & ลดหย่อน ปี ${tax.beYear}</h2>
  <div class="grid" style="grid-template-columns:repeat(2,1fr)">
    <div class="box"><span>ภาษีหัก ณ ที่จ่ายสะสม (WHT)</span><b class="good">${f(tax.totalWht)} ฿</b></div>
    <div class="box"><span>รายการลดหย่อนสะสม</span><b>${f(tax.totalDeduct)} ฿</b></div>
  </div>
</div></body></html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  // ---------- Modals & Events ----------
  function injectModals() {
    if (document.getElementById('fpTransferModal')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
<!-- Inter-Account Transfer Modal -->
<div id="fpTransferModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="fpTrTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="fpTrTitle">⇄ โอนเงินระหว่างบัญชี</h2>
      <button type="button" id="fpCloseTr" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <form id="fpTrForm">
      <div class="two">
        <label>จากบัญชี<select id="fpTrFrom"></select></label>
        <label>ไปยังบัญชี<select id="fpTrTo"></select></label>
      </div>
      <div class="two">
        <label>จำนวนเงิน (บาท)<input id="fpTrAmt" type="number" inputmode="decimal" min="0" step="0.01" required></label>
        <label>วันที่โอน<input id="fpTrDate" type="date" required></label>
      </div>
      <label>หมายเหตุ<input id="fpTrNote" type="text" placeholder="เช่น โอนเข้าบัญชีออมทรัพย์, กดเงินสด"></label>
      <div id="fpTrMsg" class="mute" style="margin-top:6px" role="status"></div>
      <div class="two" style="margin-top:12px">
        <button type="button" id="fpCancelTr">ยกเลิก</button>
        <button type="submit" class="on">บันทึกการโอน</button>
      </div>
    </form>
  </div>
</div>

<!-- Tax & WHT Modal -->
<div id="fpTaxModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="fpTaxTitle">
  <div class="modal-box">
    <div class="modal-head">
      <h2 id="fpTaxTitle">🧾 สรุปภาษี & ลดหย่อน</h2>
      <button type="button" id="fpCloseTax" aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <div id="fpTaxSummary"></div>
    <form id="fpTaxForm" style="border-top:1px solid var(--line);padding-top:10px">
      <label>ประเภท<select id="fpTaxGroup">${TAX_GROUPS.map(g => `<option value="${g.id}">${g.label}</option>`).join('')}</select></label>
      <div class="two">
        <label>ชื่อรายการ *<input id="fpTaxItemTitle" type="text" placeholder="เช่น RMF กสิกร, ประกันสุขภาพ" required></label>
        <label>จำนวนเงิน (บาท) *<input id="fpTaxItemAmt" type="number" inputmode="decimal" min="0" step="0.01" required></label>
      </div>
      <label>หมายเหตุ<input id="fpTaxItemNote" type="text" placeholder="เลขที่เอกสาร/บริษัท (ไม่บังคับ)"></label>
      <div class="two" style="margin-top:10px">
        <button type="button" id="fpPrintFromTax">🖨️ รายงาน 1 หน้า</button>
        <button type="submit" class="on">+ เพิ่มรายการ</button>
      </div>
    </form>
  </div>
</div>`;
    document.body.appendChild(wrap);
  }

  function openTransferModal() {
    const ways = B.getWays();
    if (ways.length < 2) {
      B.status('ต้องมีอย่างน้อย 2 บัญชี/ช่องทางเงินก่อนโอน (เพิ่มได้ใน ⚙️ สมุด & ผู้ช่วย)', 'warn');
      return;
    }
    const opts = ways.map(w => `<option value="${B.esc(w)}">${B.esc(w)}</option>`).join('');
    document.getElementById('fpTrFrom').innerHTML = opts;
    document.getElementById('fpTrTo').innerHTML = opts;
    if (ways.length > 1) document.getElementById('fpTrTo').value = ways[1];
    document.getElementById('fpTrAmt').value = '';
    document.getElementById('fpTrDate').value = B.today();
    document.getElementById('fpTrNote').value = '';
    document.getElementById('fpTrMsg').textContent = '';
    document.getElementById('fpTransferModal').classList.add('show');
    setTimeout(() => { try { document.getElementById('fpTrAmt').focus(); } catch (e) {} }, 50);
  }

  function closeTransferModal() {
    document.getElementById('fpTransferModal').classList.remove('show');
  }

  function openTaxModal() {
    armedDel = null;
    renderTaxModalBody();
    document.getElementById('fpTaxModal').classList.add('show');
  }

  function closeTaxModal() {
    document.getElementById('fpTaxModal').classList.remove('show');
  }

  function renderProActionBar() {
    return `<div class="card span-all" style="padding:12px">
      <div class="two">
        <button type="button" id="fpBtnOpenTax" class="sm">🧾 สรุปภาษี & WHT</button>
        <button type="button" id="fpBtnPrintReport" class="sm on">🖨️ รายงาน 1 หน้า (PDF)</button>
      </div>
    </div>`;
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    document.addEventListener('submit', e => {
      if (e.target.id === 'fpTrForm') {
        e.preventDefault();
        const from = document.getElementById('fpTrFrom').value;
        const to = document.getElementById('fpTrTo').value;
        const amt = B.round2(+document.getElementById('fpTrAmt').value);
        const date = document.getElementById('fpTrDate').value;
        const note = document.getElementById('fpTrNote').value.trim();
        const msg = document.getElementById('fpTrMsg');
        if (from === to) { msg.textContent = 'บัญชีต้นทางและปลายทางต้องไม่ซ้ำกัน'; msg.className = 'bad'; return; }
        if (!(amt > 0)) { msg.textContent = 'กรอกจำนวนเงินมากกว่า 0'; msg.className = 'bad'; return; }
        getStore().transfers.push({ id: B.genId('tr'), date, from, to, amt, note });
        commitCfg();
        closeTransferModal();
        B.render(1);
        B.status(`โอนจาก ${from} ไป ${to} ${B.fmt(amt)} ฿ แล้ว`, 'good');
      } else if (e.target.id === 'fpTaxForm') {
        e.preventDefault();
        const year = B.getMonth().slice(0, 4);
        const group = document.getElementById('fpTaxGroup').value;
        const title = document.getElementById('fpTaxItemTitle').value.trim();
        const amt = B.round2(+document.getElementById('fpTaxItemAmt').value);
        const note = document.getElementById('fpTaxItemNote').value.trim();
        if (!title || !(amt > 0)) return;
        getStore().taxItems.push({ id: B.genId('txi'), year, group, title, amt, note });
        commitCfg();
        document.getElementById('fpTaxItemTitle').value = '';
        document.getElementById('fpTaxItemAmt').value = '';
        document.getElementById('fpTaxItemNote').value = '';
        renderTaxModalBody();
        B.status(`เพิ่มรายการ "${title}" แล้ว`, 'good');
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (document.getElementById('fpTransferModal')?.classList.contains('show')) closeTransferModal();
        if (document.getElementById('fpTaxModal')?.classList.contains('show')) closeTaxModal();
      }
    });

    document.addEventListener('click', e => {
      if (e.target.id === 'fpTransferModal') { closeTransferModal(); return; }
      if (e.target.id === 'fpTaxModal') { closeTaxModal(); return; }
      const btn = e.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;

      if (btn.id === 'fpCloseTr' || btn.id === 'fpCancelTr') { closeTransferModal(); return; }
      if (btn.id === 'fpCloseTax') { closeTaxModal(); return; }
      if (btn.id === 'fpBtnNewTransfer') { openTransferModal(); return; }
      if (btn.id === 'fpBtnOpenTax') { openTaxModal(); return; }
      if (btn.id === 'fpBtnPrintReport' || btn.id === 'fpPrintFromTax') { openPrintableReport(); return; }

      if (d.fpSaveopen) {
        const way = d.fpSaveopen;
        const inp = [...document.querySelectorAll('[data-fp-open-inp]')].find(el => el.getAttribute('data-fp-open-inp') === way);
        const val = inp ? B.round2(+inp.value || 0) : 0;
        getStore().opening[way] = val;
        commitCfg();
        B.render(1);
        B.status(`บันทึกยอดตั้งต้นบัญชี "${way}" แล้ว`, 'good');
        return;
      }
      if (d.fpDeltr) {
        const dk = 'tr:' + d.fpDeltr;
        if (armedDel !== dk) { armedDel = dk; B.render(1); return; }
        const s = getStore();
        s.transfers = s.transfers.filter(x => x.id !== d.fpDeltr);
        armedDel = null;
        commitCfg();
        B.render(1);
        B.status('ลบรายการโอนแล้ว');
        return;
      }
      if (d.fpDeltax) {
        const dk = 'txi:' + d.fpDeltax;
        if (armedDel !== dk) { armedDel = dk; renderTaxModalBody(); return; }
        const s = getStore();
        s.taxItems = s.taxItems.filter(x => x.id !== d.fpDeltax);
        armedDel = null;
        commitCfg();
        renderTaxModalBody();
        B.status('ลบรายการภาษี/ลดหย่อนแล้ว');
      }
    });
  }

  function init(bridge) {
    B = bridge;
    injectModals();
    bindEvents();
  }

  window.FinancePro = {
    init,
    sanitize,
    renderAccountsView,
    renderProActionBar,
    openTaxModal,
    openPrintableReport
  };
})();
