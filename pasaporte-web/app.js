/* Pasaportes -> XML oficial del portal de tạm trú (Vietnam)
 * Todo se ejecuta en el navegador; las fotos nunca se suben a ningún servidor.
 */
(() => {
  'use strict';

  const TAG_ORDER = [
    'so_thu_tu', 'ho_ten', 'ngay_sinh', 'ngay_sinh_dung_den', 'gioi_tinh',
    'ma_quoc_tich', 'so_ho_chieu', 'so_phong', 'ngay_den', 'ngay_di_du_kien',
    'ngay_tra_phong', 'thoi_han_tam_tru',
  ];

  const DEFAULT_KNOWN = ['772662233', '91529KOR7', 'AZ272030'];
  const STORAGE_KNOWN = 'pasaporte_web_known_v1';
  const STORAGE_SETTINGS = 'pasaporte_web_settings_v1';

  const NATIONALITY_NAMES = {
    RUS: 'RUS - Russia', AUS: 'AUS - Australia', USA: 'USA - United States of America',
    GBR: 'GBR - United Kingdom', ESP: 'ESP - Spain (Tây Ban Nha)', KOR: 'KOR - Korea (South)',
    COL: 'COL - Colombia', CHN: 'CHN - China', JPN: 'JPN - Japan', FRA: 'FRA - France',
    DEU: 'DEU - Germany', ITA: 'ITA - Italy', IND: 'IND - India', VNM: 'VNM - Vietnam',
    NLD: 'NLD - Netherlands', CAN: 'CAN - Canada', BRA: 'BRA - Brazil', MEX: 'MEX - Mexico',
    THA: 'THA - Thailand', SGP: 'SGP - Singapore', MYS: 'MYS - Malaysia', TUR: 'TUR - Turkey',
    UKR: 'UKR - Ukraine', POL: 'POL - Poland', CZE: 'CZE - Czech Republic',
  };

  const VISUAL_NATIONALITIES = {
    'RUSSIAN FEDERATION': 'RUS', RUSSIA: 'RUS', AUSTRALIA: 'AUS',
    'UNITED STATES OF AMERICA': 'USA', 'UNITED KINGDOM': 'GBR', SPAIN: 'ESP',
    'REPUBLIC OF KOREA': 'KOR', COLOMBIA: 'COL',
  };

  const PURPOSE_CODES = { turismo: 1, congreso: 2, estudio: 3, visita: 4 };
  const PURPOSE_LABELS = {
    turismo: 'Turismo', congreso: 'Công tác', estudio: 'Học tập', visita: 'Thăm viếng',
  };

  const MRZ_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const MRZ_WEIGHTS = [7, 3, 1];

  const state = {
    guests: [],
    known: new Set(loadKnown()),
    busy: false,
    worker: null,
    ocrDone: 0,
    ocrTotal: 0,
  };

  const $ = (id) => document.getElementById(id);

  // ---------- Utilidades ----------
  function uid() { return 'g' + Math.random().toString(36).slice(2, 10); }
  function pad(n) { return String(n).padStart(2, '0'); }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function addDaysISO(days) {
    const d = new Date();
    d.setDate(d.getDate() + Number(days || 0));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function isoToDMY(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
  }
  function dmyToISO(dmy) {
    const m = /^(\d{2})[./](\d{2})[./](\d{4})$/.exec(dmy || '');
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  }
  function mrzDate(yymmdd) {
    const yy = Number(yymmdd.slice(0, 2));
    const year = yy >= 30 ? 1900 + yy : 2000 + yy;
    return `${yymmdd.slice(4, 6)}/${yymmdd.slice(2, 4)}/${year}`;
  }
  function escapeXML(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]
    ));
  }
  function escapeHTML(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }
  function loadKnown() {
    try {
      const raw = localStorage.getItem(STORAGE_KNOWN);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (_) { /* ignore */ }
    return DEFAULT_KNOWN.slice();
  }
  function saveKnown() {
    try { localStorage.setItem(STORAGE_KNOWN, JSON.stringify([...state.known])); } catch (_) {}
  }
  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_SETTINGS, JSON.stringify({
        purpose: $('default-purpose').value,
        days: $('default-days').value,
        arrival: $('default-arrival').value,
        visa: $('default-visa').value,
        excludeKnown: $('exclude-known').checked,
      }));
    } catch (_) {}
  }
  function loadSettings() {
    $('default-arrival').value = todayISO();
    $('default-visa').value = '';
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || 'null');
      if (!s) return;
      if (s.purpose) $('default-purpose').value = s.purpose;
      if (s.days) $('default-days').value = s.days;
      if (s.arrival) $('default-arrival').value = s.arrival;
      if (s.visa) $('default-visa').value = s.visa;
      if (typeof s.excludeKnown === 'boolean') $('exclude-known').checked = s.excludeKnown;
    } catch (_) {}
  }

  function setStatus(msg) { $('ocr-status').textContent = msg; }
  function setExportNote(msg, kind = '') {
    const el = $('export-note');
    el.textContent = msg;
    el.className = 'export-note' + (kind ? ' ' + kind : '');
  }

  // ---------- MRZ / ICAO 9303 ----------
  function mrzCheckDigit(value) {
    let total = 0;
    for (let i = 0; i < value.length; i++) {
      const idx = MRZ_CHARS.indexOf(value[i]);
      if (idx < 0) return '?';
      total += idx * MRZ_WEIGHTS[i % 3];
    }
    return String(total % 10);
  }

  function cleanMRZ(line) {
    return String(line || '').toUpperCase()
      .replace(/[\s|'`’·]/g, '')
      .replace(/O(?=\d)/g, '0')
      .replace(/(?<=\d)O/g, '0');
  }

  const FILLER_OCR_CHARS = "[LICS|'`.,;:_!0]";

  function normalizeLine1(l1) {
    if (l1.length !== 44 || !l1.startsWith('P<')) return l1;
    // El OCR suele leer los rellenos '<<<<' como 'LLLL', 'SLCLLL…', etc.
    const m = new RegExp('(' + FILLER_OCR_CHARS + '{3,})$').exec(l1);
    let head = m ? l1.slice(0, m.index) : l1;
    const tail = m ? m[1].length : 0;
    // En los nombres no hay dígitos: corregir 0/O, 1/I, 5/S, 8/B
    head = head.slice(0, 5) + head.slice(5).replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B');
    return head + '<'.repeat(tail);
  }

  function normalizeLine2(l2) {
    if (l2.length !== 44) return l2;
    return l2.slice(0, 28) + l2.slice(28, 43).replace(new RegExp(FILLER_OCR_CHARS, 'g'), '<') + l2[43];
  }

  function candidateLines(lines) {
    const cleaned = lines.map(cleanMRZ).filter(Boolean);
    const out = cleaned.slice();
    // Si el OCR partió una línea MRZ en dos fragmentos, probar también la unión de adyacentes
    for (let i = 0; i < cleaned.length - 1; i++) {
      const joined = cleaned[i] + cleaned[i + 1];
      if (joined.length >= 36 && joined.length <= 52) out.push(joined);
    }
    // Variantes normalizadas para rellenos mal leídos por el OCR
    for (const line of out.slice()) {
      if (line.length !== 44) continue;
      if (line.startsWith('P<')) out.push(normalizeLine1(line));
      else if (/^\d{9}$/.test(line.slice(0, 9))) out.push(normalizeLine2(line));
    }
    return out;
  }

  function parseMRZ(lines) {
    const c = candidateLines(lines);
    const matches = [];
    for (let i = 0; i < c.length; i++) {
      const l1 = c[i];
      if (!l1.startsWith('P<') || l1.length !== 44) continue;
      for (let j = i + 1; j < Math.min(c.length, i + 8); j++) {
        const l2 = c[j];
        if (l2.length !== 44 || !/^\d{9}$/.test(l2.slice(0, 9))) continue;
        const checks = {
          passport: mrzCheckDigit(l2.slice(0, 9)) === l2[9],
          dob: mrzCheckDigit(l2.slice(13, 19)) === l2[19],
          expiry: mrzCheckDigit(l2.slice(21, 27)) === l2[27],
        };
        const composite = (l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43)).replace(/</g, '0');
        checks.composite = mrzCheckDigit(composite) === l2[43];
        const score = Object.values(checks).filter(Boolean).length;
        if (score < 3) continue;

        const namePart = l1.slice(5);
        const sep = namePart.indexOf('<<');
        const surname = (sep >= 0 ? namePart.slice(0, sep) : namePart).replace(/</g, ' ').trim();
        const given = (sep >= 0 ? namePart.slice(sep + 2) : '').split('<').filter(Boolean).join(' ');
        const fullName = [surname, given].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        const fillerCount = (l1.match(/</g) || []).length + (l2.match(/</g) || []).length;

        matches.push({
          country: l1.slice(2, 5),
          fullName,
          passportNumber: l2.slice(0, 9),
          dob: mrzDate(l2.slice(13, 19)),
          sex: l2[20] === 'M' || l2[20] === 'F' ? l2[20] : '',
          passportExpiry: mrzDate(l2.slice(21, 27)),
          score, checks, lines: [l1, l2], fillerCount,
        });
      }
    }
    if (!matches.length) return null;
    matches.sort((a, b) => b.score - a.score || b.fillerCount - a.fillerCount);
    const best = matches[0];
    delete best.fillerCount;
    return best;
  }

  function parseVisual(text) {
    const out = {};
    const t = String(text || '');
    const nameMatch = /\b([A-Z]{2,4}\s+[A-Z]{2,}(?:\s+[A-Z]{2,})?)\s*\n\s*([A-Z]{2,}(?:\s+[A-Z]{2,})*)/.exec(t);
    if (nameMatch) out.fullName = `${nameMatch[1].trim()} ${nameMatch[2].trim()}`;
    const dobMatch = /\b(\d{2}[./]\d{2}[./]\d{4})\b/.exec(t);
    if (dobMatch) out.dob = dobMatch[1].replace(/\./g, '/');
    const passMatch = /\b(\d{2}\s*\d{6,7})\b/.exec(t);
    if (passMatch) out.passportNumber = passMatch[1].replace(/\s+/g, '');
    for (const [label, code] of Object.entries(VISUAL_NATIONALITIES)) {
      if (t.toUpperCase().includes(label)) { out.country = code; break; }
    }
    if (/\b(F\/F|F\/W|WOMAN|FEMALE)\b/.test(t)) out.sex = 'F';
    else if (/\b(M\/M|M\/H|MALE)\b/.test(t)) out.sex = 'M';
    return out;
  }

  // ---------- OCR en el navegador ----------
  async function getWorker(progressFn) {
    if (state.worker) return state.worker;
    if (typeof Tesseract === 'undefined') throw new Error('No se pudo cargar Tesseract.js');
    setStatus('Cargando motor OCR por primera vez (puede tardar unos segundos)…');
    $('engine-status').textContent = 'Motor OCR: cargando…';
    const worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
      workerPath: 'vendor/worker.min.js',
      corePath: 'vendor/core',
      langPath: 'vendor/lang',
      gzip: true,
      cachePath: 'tessdata',
      logger: (m) => { if (m.status === 'recognizing text' && progressFn) progressFn(m.progress); },
    });
    state.worker = worker;
    $('engine-status').textContent = 'Motor OCR: listo (local)';
    return worker;
  }

  async function fileToCanvas(file, angle = 0, enhance = false) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (_) {
      bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = URL.createObjectURL(file);
      });
    }
    const w = bitmap.width || bitmap.naturalWidth;
    const h = bitmap.height || bitmap.naturalHeight;
    const swap = angle === 90 || angle === 270;
    const scale = Math.min(1, 2200 / (swap ? h : w));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((swap ? h : w) * scale);
    canvas.height = Math.round((swap ? w : h) * scale);
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(angle * Math.PI / 180);
    ctx.drawImage(bitmap, -w * scale / 2, -h * scale / 2, w * scale, h * scale);
    if (bitmap.close) bitmap.close();
    if (enhance) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = img.data;
      let min = 255, max = 0;
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.round(d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114);
        d[i] = d[i + 1] = d[i + 2] = g;
        if (g < min) min = g;
        if (g > max) max = g;
      }
      const range = Math.max(1, max - min);
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.max(0, Math.min(255, Math.round((d[i] - min) * 255 / range)));
        d[i] = d[i + 1] = d[i + 2] = v;
      }
      ctx.putImageData(img, 0, 0);
    }
    return canvas;
  }

  function makeThumbnail(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = 80; c.height = 80;
          const ctx = c.getContext('2d');
          const s = Math.min(c.width / img.width, c.height / img.height);
          const dw = img.width * s, dh = img.height * s;
          ctx.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
          resolve(c.toDataURL('image/jpeg', .75));
        };
        img.onerror = () => resolve('');
        img.src = reader.result;
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  async function ocrPassport(file, rowEl, progressFn) {
    const worker = await getWorker(progressFn);
    const variants = [
      { angle: 0, enhance: false, psm: Tesseract.PSM.SINGLE_BLOCK },
      { angle: 0, enhance: false, psm: Tesseract.PSM.SPARSE_TEXT },
      { angle: 90, enhance: false, psm: Tesseract.PSM.SINGLE_BLOCK },
      { angle: 270, enhance: false, psm: Tesseract.PSM.SINGLE_BLOCK },
      { angle: 0, enhance: true, psm: Tesseract.PSM.SINGLE_BLOCK },
      { angle: 180, enhance: false, psm: Tesseract.PSM.SINGLE_BLOCK },
    ];
    let best = null;
    let bestVisual = {};
    for (const v of variants) {
      const canvas = await fileToCanvas(file, v.angle, v.enhance);
      const { data } = await worker.recognize(canvas, { tessedit_pageseg_mode: v.psm }, { text: true });
      const lines = (data.text || '').split(/\r?\n/);
      const mrz = parseMRZ(lines);
      const fillers = mrz ? (mrz.lines.join('').match(/</g) || []).length : 0;
      const bestFillers = best ? (best.lines.join('').match(/</g) || []).length : 0;
      if (mrz && (!best || mrz.score > best.score || (mrz.score === best.score && fillers > bestFillers))) {
        best = mrz;
        bestVisual = parseVisual(data.text);
      }
      if (!bestVisual.fullName || !bestVisual.dob) {
        const vis = parseVisual(data.text);
        bestVisual = { ...vis, ...bestVisual };
      }
      if (best && best.score === 4) break;
    }
    return { mrz: best, visual: bestVisual };
  }

  // ---------- Estado de huéspedes ----------
  function defaultGuest() {
    return {
      id: uid(),
      fullName: '', dob: '', sex: 'M', country: 'RUS', passportNumber: '',
      room: '', arrival: $('default-arrival').value || todayISO(),
      visa: $('default-visa').value || '',
      checkout: addDaysISO($('default-days').value || 24),
      purpose: $('default-purpose').value || 'turismo',
      ocr: { score: 0, checks: {}, lines: [], source: 'manual', thumbnail: '', warning: '' },
    };
  }

  function addGuestFromOCR(file, result, thumbnail) {
    const g = defaultGuest();
    const { mrz, visual } = result;
    g.ocr.source = file.name;
    g.ocr.thumbnail = thumbnail;
    if (mrz) {
      g.fullName = mrz.fullName;
      g.dob = dmyToISO(mrz.dob);
      g.sex = mrz.sex || visual.sex || 'M';
      g.country = mrz.country || visual.country || '';
      g.passportNumber = mrz.passportNumber;
      g.ocr.score = mrz.score;
      g.ocr.checks = mrz.checks;
      g.ocr.lines = mrz.lines;
      if (mrz.score < 4) g.ocr.warning = 'MRZ parcialmente ilegible (' + mrz.score + '/4 dígitos de control): verifica los datos.';
    } else {
      g.fullName = visual.fullName || '';
      g.dob = dmyToISO(visual.dob || '');
      g.sex = visual.sex || 'M';
      g.country = visual.country || '';
      g.passportNumber = visual.passportNumber || '';
      g.ocr.warning = 'No se validó la MRZ: revisa y completa todos los campos a mano.';
    }
    // Valores recordados para este pasaporte (solo habitación / visa / llegada)
    const saved = loadMemory(g.passportNumber);
    if (saved) {
      if (saved.room) g.room = saved.room;
      if (saved.visa) g.visa = saved.visa;
      if (saved.arrival) g.arrival = saved.arrival;
    }
    state.guests.push(g);
    return g;
  }

  const STORAGE_MEMORY = 'pasaporte_web_guest_defaults_v1';
  function loadMemory(passport) {
    if (!passport) return null;
    try { return JSON.parse(localStorage.getItem(STORAGE_MEMORY) || '{}')[passport] || null; }
    catch (_) { return null; }
  }
  function saveMemory(g) {
    if (!g.passportNumber) return;
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_MEMORY) || '{}');
      all[g.passportNumber] = { room: g.room, visa: g.visa, arrival: g.arrival };
      localStorage.setItem(STORAGE_MEMORY, JSON.stringify(all));
    } catch (_) {}
  }

  function validationErrors(g) {
    const errs = [];
    if (!g.fullName.trim()) errs.push('nombre');
    if (!g.passportNumber.trim()) errs.push('nº de pasaporte');
    if (!g.dob) errs.push('fecha de nacimiento');
    if (!g.sex) errs.push('sexo');
    if (!/^[A-Z]{3}$/i.test(g.country.trim())) errs.push('nacionalidad (código ISO de 3 letras)');
    if (!g.room.trim()) errs.push('nº de habitación');
    if (!g.arrival) errs.push('fecha de llegada');
    if (!g.visa) errs.push('fecha de visa / estancia permitida');
    if (!g.checkout) errs.push('fecha de checkout');
    return errs;
  }
  function isDuplicate(g) {
    return !!g.passportNumber && state.known.has(g.passportNumber.trim().toUpperCase());
  }
  function guestsForExport() {
    const exclude = $('exclude-known').checked;
    return state.guests.filter((g) => !(exclude && isDuplicate(g)));
  }

  // ---------- Render ----------
  function renderUploadRow(name, thumb) {
    const row = document.createElement('div');
    row.className = 'upload-row';
    row.innerHTML = `
      ${thumb ? `<img class="upload-thumb" src="${thumb}" alt="">` : ''}
      <div class="upload-info">
        <div class="upload-name">${escapeHTML(name)}</div>
        <div class="upload-sub">En cola…</div>
        <div class="progress"><div></div></div>
      </div>
      <span class="badge info">Procesando</span>`;
    $('upload-list').prepend(row);
    return row;
  }

  function updateUploadRow(row, status, badgeClass, pct) {
    row.querySelector('.upload-sub').textContent = status;
    row.querySelector('.progress > div').style.width = Math.round(pct * 100) + '%';
    const b = row.querySelector('.badge');
    b.className = 'badge ' + badgeClass;
    b.textContent = badgeClass === 'ok' ? 'Listo' : badgeClass === 'warn' ? 'Revisar' : 'Error';
  }

  function renderGuests() {
    const list = $('guests');
    $('guests-empty').style.display = state.guests.length ? 'none' : 'flex';
    list.innerHTML = state.guests.map((g, idx) => guestCardHTML(g, idx)).join('');
    renderSummary();
    renderPreview();
  }

  function guestCardHTML(g, idx) {
    const errs = validationErrors(g);
    const dup = isDuplicate(g);
    const badge = g.ocr.source === 'manual'
      ? '<span class="badge info">Manual</span>'
      : g.ocr.score === 4
        ? '<span class="badge ok">✓ MRZ 4/4</span>'
        : g.ocr.score > 0
          ? `<span class="badge warn">MRZ ${g.ocr.score}/4</span>`
          : '<span class="badge warn">Revisar OCR</span>';
    const thumb = g.ocr.thumbnail ? `<img class="guest-thumb" src="${g.ocr.thumbnail}" alt="">` : '';
    const mrzBox = g.ocr.lines.length
      ? `<div class="mrz-box">${escapeHTML(g.ocr.lines.join('\n'))}</div>` : '';
    const alert = dup
      ? `<div class="guest-alert">⚠ Este pasaporte ya figura en el portal. Se omitirá del XML si «Omitir pasaportes ya registrados» está activado; para cambiar la fecha de salida edita el registro existente en el portal.</div>`
      : errs.length
        ? `<div class="guest-alert error">Faltan datos: ${escapeHTML(errs.join(', '))}</div>`
        : '';

    return `
      <article class="guest-card ${errs.length ? 'has-error' : ''} ${dup ? 'is-duplicate' : ''}" data-card="${g.id}">
        <div class="guest-head">
          <span class="guest-index">${idx + 1}</span>
          ${thumb}
          <span class="guest-head-name" data-role="head-name">${escapeHTML(g.fullName || 'Nuevo huésped')}</span>
          ${badge}
          ${dup ? '<span class="badge warn" data-role="dup-badge">Ya registrado</span>' : ''}
          <button type="button" class="btn danger-ghost" data-action="remove" data-id="${g.id}" title="Quitar huésped">✕ Quitar</button>
        </div>
        <div class="guest-body">
          <div class="guest-grid">
            ${fieldHTML(g, 'fullName', 'Nombre completo', 'text', 'NOMBRE APELLIDO', 'span-2')}
            ${fieldHTML(g, 'passportNumber', 'Nº de pasaporte', 'text', '772662233')}
            ${fieldHTML(g, 'dob', 'Fecha de nacimiento', 'date')}
            ${selectHTML(g, 'sex', 'Sexo', [['M', 'M · Masculino'], ['F', 'F · Femenino']])}
            ${fieldHTML(g, 'country', 'Nacionalidad (ISO3)', 'text', 'RUS', '', 'list="iso-list" maxlength="3" style="text-transform:uppercase"')}
            ${fieldHTML(g, 'room', 'Nº de habitación *', 'text', '103')}
            ${fieldHTML(g, 'arrival', 'Fecha de llegada *', 'date')}
            ${fieldHTML(g, 'visa', 'Fecha de visa / estancia permitida *', 'date', '', 'highlight')}
            ${fieldHTML(g, 'checkout', 'Checkout / salida prevista *', 'date')}
            ${selectHTML(g, 'purpose', 'Motivo de visita', Object.keys(PURPOSE_LABELS).map(k => [k, PURPOSE_LABELS[k] + ' (' + PURPOSE_CODES[k] + ')']))}
          </div>
          <div data-role="alert">${alert}</div>
          <div class="guest-foot">
            <span>${g.ocr.source === 'manual' ? 'Añadido manualmente' : 'OCR de ' + escapeHTML(g.ocr.source)}</span>
            <button type="button" class="btn subtle" data-action="save-defaults" data-id="${g.id}" title="Recordar habitación, llegada y visa para este pasaporte">Recordar datos de este pasaporte</button>
          </div>
          ${g.ocr.warning ? `<div class="guest-alert">⚠ ${escapeHTML(g.ocr.warning)}</div>` : ''}
          ${mrzBox}
        </div>
      </article>`;
  }

  function fieldHTML(g, key, label, type, placeholder = '', extraClass = '', attrs = '') {
    const val = key === 'dob' ? g.dob : (key === 'passportNumber' || key === 'country' ? String(g[key] || '').toUpperCase() : (g[key] || ''));
    return `<label class="field ${extraClass}"><span>${label}</span><input type="${type}" data-id="${g.id}" data-field="${key}" value="${escapeHTML(val)}" placeholder="${escapeHTML(placeholder)}" ${attrs}></label>`;
  }

  function selectHTML(g, key, label, options) {
    return `<label class="field"><span>${label}</span><select data-id="${g.id}" data-field="${key}">${options.map(([v, text]) =>
      `<option value="${escapeHTML(v)}" ${String(g[key]) === v ? 'selected' : ''}>${escapeHTML(text)}</option>`
    ).join('')}</select></label>`;
  }

  function renderSummary() {
    const total = state.guests.length;
    const ready = state.guests.filter(g => !validationErrors(g).length && !(isDuplicate(g) && $('exclude-known').checked)).length;
    const dups = state.guests.filter(isDuplicate).length;
    const incomplete = state.guests.filter(g => validationErrors(g).length).length;
    $('summary-bar').innerHTML = `
      <span class="pill">${total} huésped${total === 1 ? '' : 'es'}</span>
      <span class="pill ok">${ready} listo${ready === 1 ? '' : 's'} para el XML</span>
      ${dups ? `<span class="pill warn">${dups} ya registrado${dups === 1 ? '' : 's'}</span>` : ''}
      ${incomplete ? `<span class="pill err">${incomplete} incompleto${incomplete === 1 ? '' : 's'}</span>` : ''}`;
  }

  function buildXML(guests) {
    const today = new Date();
    const days = Number($('default-days').value || 24);
    const comment = ` Generado por la pagina de OCR de pasaportes | Motivo de visita: Turismo (Du lich, codigo ly_do_luu_tru=1). El XML oficial de extranjeros no incluye campo de motivo de visita; ese codigo pertenece al XML de ciudadanos vietnamitas. Checkout por defecto = fecha actual + ${days} dias = ${isoToDMY(addDaysISO(days))} `;
    const rows = guests.map((g, i) => `    <THONG_TIN_KHACH>
${TAG_ORDER.map((tag) => {
  let val;
  switch (tag) {
    case 'so_thu_tu': val = String(i + 1); break;
    case 'ho_ten': val = g.fullName.trim().toUpperCase(); break;
    case 'ngay_sinh': val = isoToDMY(g.dob); break;
    case 'ngay_sinh_dung_den': val = 'D'; break;
    case 'gioi_tinh': val = g.sex; break;
    case 'ma_quoc_tich': val = g.country.trim().toUpperCase(); break;
    case 'so_ho_chieu': val = g.passportNumber.trim().toUpperCase(); break;
    case 'so_phong': val = g.room.trim(); break;
    case 'ngay_den': val = isoToDMY(g.arrival); break;
    case 'ngay_di_du_kien': val = isoToDMY(g.checkout); break;
    case 'ngay_tra_phong': val = isoToDMY(g.checkout); break;
    case 'thoi_han_tam_tru': val = isoToDMY(g.visa); break;
  }
  return `        <${tag}>${escapeXML(val)}</${tag}>`;
}).join('\n')}
    </THONG_TIN_KHACH>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<KHAI_BAO_TAM_TRU>\n    <!--${comment}-->\n${rows || '    <!-- Sin huéspedes para exportar -->'}\n</KHAI_BAO_TAM_TRU>\n`;
  }

  function autofillObject(g) {
    return {
      passportNumber: g.passportNumber.trim().toUpperCase(),
      nationality: NATIONALITY_NAMES[g.country.trim().toUpperCase()] || g.country.trim().toUpperCase(),
      fullName: g.fullName.trim().toUpperCase(),
      dob: isoToDMY(g.dob),
      dobMode: 'full',
      gender: g.sex === 'F' ? 'Nữ' : 'Nam',
      arrivalDate: isoToDMY(g.arrival),
      expectedDepartureDate: isoToDMY(g.checkout),
      roomNumber: g.room.trim(),
      visaExpiryDate: isoToDMY(g.visa),
      purposeOfVisit: PURPOSE_LABELS[g.purpose] || 'Turismo',
      lyDoLuuTru: PURPOSE_CODES[g.purpose] || 1,
      assure: true,
    };
  }

  function renderPreview() {
    const guests = guestsForExport().filter(g => !validationErrors(g).length);
    $('xml-preview').textContent = buildXML(guests);
  }

  function download(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // ---------- Eventos ----------
  async function handleFiles(files) {
    const images = [...files].filter(f => f.type.startsWith('image/'));
    if (!images.length) { setStatus('Selecciona archivos de imagen (JPG, PNG, WebP).'); return; }
    if (state.busy) { setStatus('Espera a que termine el OCR en curso…'); return; }
    state.busy = true;
    $('pick-btn').disabled = true;
    state.ocrDone = 0;
    state.ocrTotal = images.length;
    for (const file of images) {
      const row = renderUploadRow(file.name, '');
      const thumb = await makeThumbnail(file);
      if (thumb) row.querySelector('.upload-thumb')?.remove();
      if (thumb) row.insertAdjacentHTML('afterbegin', `<img class="upload-thumb" src="${thumb}" alt="">`);
      const progressFn = (p) => {
        const overall = (state.ocrDone + p) / state.ocrTotal;
        updateUploadRow(row, `Reconociendo… ${Math.round(p * 100)}%`, 'info', overall);
      };
      try {
        setStatus(`Leyendo ${file.name} (${state.ocrDone + 1}/${state.ocrTotal})…`);
        const result = await ocrPassport(file, row, progressFn);
        addGuestFromOCR(file, result, thumb);
        const label = result.mrz
          ? `MRZ validada ${result.mrz.score}/4 · ${result.mrz.fullName} · ${result.mrz.passportNumber}`
          : 'MRZ no detectada: revisa los campos manualmente';
        updateUploadRow(row, label, result.mrz && result.mrz.score === 4 ? 'ok' : 'warn', 1);
        state.ocrDone++;
        renderGuests();
      } catch (err) {
        console.error(err);
        updateUploadRow(row, 'Error: ' + (err.message || String(err)), 'err', 1);
        setStatus('Error al procesar ' + file.name + ': ' + (err.message || err));
      }
    }
    setStatus(`OCR terminado: ${state.ocrDone} de ${state.ocrTotal} foto(s) procesada(s). Revisa los datos y añade habitación y fecha de visa.`);
    state.busy = false;
    $('pick-btn').disabled = false;
  }

  function bind() {
    const dz = $('dropzone');
    const input = $('file-input');
    $('pick-btn').addEventListener('click', (e) => { e.stopPropagation(); input.click(); });
    dz.addEventListener('click', () => input.click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('change', () => { handleFiles(input.files); input.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('dragover'); }));
    dz.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files); });

    ['default-purpose', 'default-days', 'default-arrival', 'default-visa', 'exclude-known'].forEach(id => {
      $(id).addEventListener('change', () => {
        saveSettings();
        renderSummary();
        renderPreview();
      });
    });
    $('default-days').addEventListener('input', () => { saveSettings(); renderPreview(); });

    $('btn-add-manual').addEventListener('click', () => {
      state.guests.push(defaultGuest());
      renderGuests();
      $('step-guests').scrollIntoView({ behavior: 'smooth' });
    });

    $('btn-clear').addEventListener('click', () => {
      if (!state.guests.length) return;
      if (!confirm('¿Quitar todos los huéspedes de esta sesión? (los pasaportes conocidos no se borran)')) return;
      state.guests = [];
      $('upload-list').innerHTML = '';
      setStatus('');
      renderGuests();
      setExportNote('');
    });

    // Delegación de eventos para los campos de los huéspedes
    const guestsEl = $('guests');
    guestsEl.addEventListener('input', onFieldChange);
    guestsEl.addEventListener('change', onFieldChange);
    guestsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      const g = state.guests.find(x => x.id === id);
      if (!g) return;
      if (btn.dataset.action === 'remove') {
        state.guests = state.guests.filter(x => x.id !== id);
        renderGuests();
      } else if (btn.dataset.action === 'save-defaults') {
        saveMemory(g);
        btn.textContent = '✓ Guardado';
        setTimeout(() => { btn.textContent = 'Recordar datos de este pasaporte'; }, 1800);
      }
    });

    $('btn-xml').addEventListener('click', () => {
      const target = guestsForExport();
      const invalid = target.filter(g => validationErrors(g).length);
      if (invalid.length) {
        setExportNote(`Faltan datos en ${invalid.length} huésped(es): completa habitación y fecha de visa (y los demás campos marcados).`, 'err');
        renderGuests();
        return;
      }
      if (!target.length) {
        setExportNote('No hay huéspedes para exportar (o todos están marcados como ya registrados).', 'err');
        return;
      }
      download('template.xml', buildXML(target), 'application/xml;charset=utf-8');
      setExportNote(`✓ template.xml descargado con ${target.length} huésped(es). Súbelo en Upload file → File XML.`, 'ok');
    });

    $('btn-autofill').addEventListener('click', () => {
      const target = guestsForExport().filter(g => !validationErrors(g).length);
      if (!target.length) { setExportNote('No hay huéspedes completos para generar autofill.json.', 'err'); return; }
      if (target.length === 1) {
        download('autofill.json', JSON.stringify(autofillObject(target[0]), null, 2), 'application/json');
      } else {
        target.forEach((g, i) => download(`autofill_${i + 1}_${g.passportNumber}.json`, JSON.stringify(autofillObject(g), null, 2), 'application/json'));
      }
      setExportNote(`✓ JSON de AutoFill generado para ${target.length} huésped(es). Pégalo en el botón AutoFill del portal.`, 'ok');
    });

    $('btn-mark-known').addEventListener('click', () => {
      const target = guestsForExport().filter(g => g.passportNumber && !validationErrors(g).length);
      if (!target.length) { setExportNote('No hay pasaportes nuevos completos que marcar.', 'err'); return; }
      target.forEach(g => state.known.add(g.passportNumber.trim().toUpperCase()));
      saveKnown();
      download('portal_known_passports.json', JSON.stringify([...state.known], null, 2), 'application/json');
      renderGuests();
      setExportNote(`✓ ${target.length} pasaporte(s) marcado(s) como registrados. Se guardó portal_known_passports.json como respaldo.`, 'ok');
    });

    $('btn-export-known').addEventListener('click', () => {
      download('portal_known_passports.json', JSON.stringify([...state.known], null, 2), 'application/json');
      $('known-msg').textContent = `✓ ${state.known.size} pasaporte(s) exportados.`;
    });
    $('btn-import-known').addEventListener('click', () => $('known-file').click());
    $('known-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data)) throw new Error('El archivo debe ser una lista de números de pasaporte');
        let added = 0;
        data.forEach(x => { const p = String(x).trim().toUpperCase(); if (p && !state.known.has(p)) { state.known.add(p); added++; } });
        saveKnown();
        renderGuests();
        $('known-msg').textContent = `✓ ${added} pasaporte(s) añadidos (total ${state.known.size}).`;
      } catch (err) {
        $('known-msg').textContent = '✗ No se pudo importar: ' + (err.message || err);
      }
      e.target.value = '';
    });
  }

  function onFieldChange(e) {
    const el = e.target;
    if (!el.dataset || !el.dataset.field) return;
    const g = state.guests.find(x => x.id === el.dataset.id);
    if (!g) return;
    const key = el.dataset.field;
    g[key] = ['passportNumber', 'country', 'fullName'].includes(key) ? el.value.trim().toUpperCase() : el.value;
    if (key === 'passportNumber') el.value = g[key];
    if (key === 'country') el.value = g[key];
    const card = el.closest('.guest-card');
    if (key === 'fullName') card.querySelector('[data-role="head-name"]').textContent = g.fullName || 'Nuevo huésped';
    const errs = validationErrors(g);
    const dup = isDuplicate(g);
    card.classList.toggle('has-error', !!errs.length);
    card.classList.toggle('is-duplicate', dup);
    const alertBox = card.querySelector('[data-role="alert"]');
    if (alertBox) {
      if (dup) {
        alertBox.innerHTML = '<div class="guest-alert">⚠ Este pasaporte ya figura en el portal. Se omitirá del XML si «Omitir pasaportes ya registrados» está activado; para cambiar la fecha de salida edita el registro existente en el portal.</div>';
      } else if (errs.length) {
        alertBox.innerHTML = `<div class="guest-alert error">Faltan datos: ${escapeHTML(errs.join(', '))}</div>`;
      } else {
        alertBox.innerHTML = '';
      }
    }
    const head = card.querySelector('.guest-head');
    const dupBadge = head.querySelector('[data-role="dup-badge"]');
    if (dup && !dupBadge) head.insertAdjacentHTML('beforeend', '<span class="badge warn" data-role="dup-badge">Ya registrado</span>');
    if (!dup && dupBadge) dupBadge.remove();
    renderSummary();
    renderPreview();
  }

  // Lista de códigos ISO comunes para autocompletar
  const datalist = document.createElement('datalist');
  datalist.id = 'iso-list';
  datalist.innerHTML = Object.keys(NATIONALITY_NAMES).map(c => `<option value="${c}">${escapeHTML(NATIONALITY_NAMES[c])}</option>`).join('');
  document.body.appendChild(datalist);

  loadSettings();
  bind();
  renderGuests();
  setStatus('Motor OCR listo. Sube una o varias fotos de pasaporte para empezar.');
})();
