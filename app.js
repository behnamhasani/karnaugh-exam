const $ = s => document.querySelector(s);
const app = $('#app');
const apiBase = String(window.KARNAUGH_CONFIG?.apiBase || '').replace(/\/$/, '');
const apiUrl = path => apiBase + path;
const fa = n => new Intl.NumberFormat('fa-IR').format(n);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const date = t => t === null ? '—' : new Date(t).toLocaleString('fa-IR');
let token = sessionStorage.getItem('student-token') || '';
let adminToken = sessionStorage.getItem('admin-token') || '';
let attempt, timer, poller, saveTimer, currentExam, offset = 0, saving = false, submitting = false, credentials;
function toast(text) { $('#toast').textContent = text; $('#toast').hidden = false; setTimeout(() => $('#toast').hidden = true, 5000); }
async function api(path, { method = 'GET', body, admin = false } = {}) {
  const response = await fetch(apiUrl(path), { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(admin ? { Authorization: 'Bearer ' + adminToken } : token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'ارتباط با سرور برقرار نشد.'), { status: response.status });
  return data;
}
function clearTasks() { clearInterval(timer); clearInterval(poller); clearTimeout(saveTimer); }
function sync(a) { attempt = a; offset = a.serverNow - Date.now(); }
function busy(button, fn) { button.disabled = true; return Promise.resolve().then(fn).catch(e => toast(e.message)).finally(() => button.disabled = false); }
function download(name, text, type = 'text/plain;charset=utf-8') { const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
function cell(v) { const text = String(v ?? ''); return '"' + (/^(\s*[=+@-]|[\t\r\n])/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"'; }
function downloadCodes() {
  if (!credentials) return;
  const rows = [['student_id', 'name', 'access_code', 'form'], ...credentials.map(s => [s.studentId, s.name, s.code, s.form])];
  download('student-access-codes.csv', '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
}
function login() {
  clearTasks();
  app.innerHTML = `<section class="hero"><div class="hero-copy"><div class="eyebrow">آزمون مدار منطقی / جدول کارنو</div><h1>پیچیدگی را ببین.<br><em>ساده‌تر بیانش کن.</em></h1><p class="intro">یک جدول کارنوی چهارمتغیره، مخصوص شما.<br>گروه‌ها را پیدا کنید و تابع را در فرم خواسته‌شده به ساده‌ترین شکل بنویسید.</p><div class="pill-row"><span class="pill">۴ متغیر</span><span class="pill">SOP / POS</span><span class="pill">ثبت پاسخ در سرور</span></div><div class="mini-map" aria-hidden="true">${[0,1,1,0,0,1,1,0,1,1,0,0,1,1,0,0].map(n => `<span class="${n ? 'lit' : ''}">${n}</span>`).join('')}</div></div><form id="student-login" class="login-card"><div class="section-index">STUDENT ACCESS / 01</div><h2>ورود به آزمون</h2><p>شماره دانشجویی و کدی را که از استاد گرفته‌اید وارد کنید.</p><label class="field"><span>شماره دانشجویی</span><input name="studentId" dir="ltr" placeholder="مثلاً 40312001" autocomplete="username" maxlength="40" required></label><label class="field"><span>کد اختصاصی ورود</span><input name="code" dir="ltr" placeholder="کد دریافتی از استاد" autocomplete="current-password" type="password" maxlength="128" required></label><button class="primary full" type="submit">ورود و مشاهدهٔ مشخصات آزمون <span aria-hidden="true">←</span></button><div class="form-message" role="alert" id="login-error"></div><div class="privacy-note">زمان آزمون پس از انتخاب «شروع آزمون» محاسبه می‌شود.</div></form></section><section class="process"><div><span class="step-number">01</span><div><b>سؤال اختصاصی شما</b><p>یک جدول ثابت و بدون تکرار در همین آزمون.</p></div></div><div><span class="step-number">02</span><div><b>ساده‌سازی تابع</b><p>فرم SOP یا POS طبق صورت سؤال.</p></div></div><div><span class="step-number">03</span><div><b>تحویل و دریافت رسید</b><p>ذخیرهٔ پیش‌نویس و ثبت نهایی پاسخ.</p></div></div></section>`;
  $('#student-login').onsubmit = async e => {
    e.preventDefault(); const button = e.target.querySelector('button'); button.disabled = true;
    try { const data = new FormData(e.target); const result = await api('/api/login', { method: 'POST', body: Object.fromEntries(data) }); token = result.token; sessionStorage.setItem('student-token', token); sync(result.attempt); student(); }
    catch (error) { $('#login-error').textContent = error.message; button.disabled = false; }
  };
}
function student() {
  clearTasks();
  if (attempt.submitted !== null) return receipt();
  if (attempt.started === null) {
    app.innerHTML = `<div class="page-heading"><div><div class="eyebrow">آمادهٔ شروع</div><h1>${esc(attempt.title)}</h1><p>${esc(attempt.name || 'دانشجو')} · شماره دانشجویی ${esc(attempt.studentId)}</p></div><button class="secondary" id="logout">خروج</button></div><div class="grid-two"><section class="card"><h2>پیش از شروع</h2><ul class="rules"><li>برای پاسخ‌گویی ${fa(attempt.duration)} دقیقه فرصت دارید. زمان با شروع آزمون فعال می‌شود و با خروج یا تازه‌سازی صفحه متوقف نمی‌شود.</li><li>جدول شما چهار متغیر A، B، C و D دارد. ترتیب سطرها و ستون‌ها کد گری است.</li><li>فرم خواسته‌شده برای شما <b dir="ltr">${esc(attempt.form)}</b> است. پاسخ باید هم معادل تابع و هم کمینه باشد.</li><li>پاسخ در حین نوشتن روی سرور ذخیره می‌شود. در پایان زمان، آخرین پیش‌نویس ذخیره‌شده تحویل می‌شود.</li><li>پس از تحویل نهایی امکان ویرایش وجود ندارد. نمره و کلید پاسخ نزد استاد می‌ماند.</li></ul><button class="primary full" id="start" ${attempt.open ? '' : 'disabled'}>${attempt.open ? 'شروع آزمون و فعال‌کردن زمان' : 'شروع آزمون توسط استاد بسته شده است'}</button></section><aside class="card"><div class="card-label"><h2>معیار ارزیابی</h2><span>20 POINTS</span></div><p>معادل‌بودن تابع <b>۱۲ نمره</b></p><p>رعایت فرم ${esc(attempt.form)} <b>۴ نمره</b></p><p>رسیدن به عبارت کمینه <b>۴ نمره</b></p><div class="note">کمینه‌سازی ابتدا بر اساس کمترین تعداد جمله یا پرانتز، سپس کمترین تعداد لیترال ارزیابی می‌شود. پاسخ‌های کمینهٔ متفاوت پذیرفته می‌شوند.</div><p class="muted">کد ورود مختص شماست؛ آن را در اختیار دیگران نگذارید.</p></aside></div>`;
    $('#start').onclick = e => busy(e.target, async () => { sync(await api('/api/attempt/start', { method: 'POST', body: {} })); student(); });
    $('#logout').onclick = logout;
    return;
  }
  const gray = [0,1,3,2];
  const table = `<table class="kmap" aria-label="جدول کارنوی چهارمتغیره؛ سطر AB و ستون CD"><thead><tr><th scope="col">AB ∖ CD</th>${gray.map(v => `<th scope="col">${v.toString(2).padStart(2,'0')}</th>`).join('')}</tr></thead><tbody>${gray.map(r => `<tr><th scope="row">${r.toString(2).padStart(2,'0')}</th>${gray.map(c => { const m = r * 4 + c; const one = (attempt.mask >> m) & 1; return `<td class="${one ? 'one' : ''}" tabindex="0" role="button" aria-label="مین‌ترم ${m}، مقدار ${one}، علامت‌گذاری" aria-pressed="false"><small>${m}</small>${one}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
  app.innerHTML = `<div class="page-heading"><div><div class="eyebrow">آزمون در حال برگزاری</div><h1>${esc(attempt.title)}</h1><div class="student-meta"><span>${esc(attempt.name || attempt.studentId)}</span><span dir="ltr">ID: ${esc(attempt.studentId)}</span><span class="badge">فرم ${esc(attempt.form)}</span></div></div><div class="timer" role="timer" aria-label="زمان باقی‌مانده"><strong id="remaining">--:--</strong><small>زمان باقی‌مانده</small></div></div><div class="grid-two"><section class="card"><div class="card-label"><h2>۰۱ / جدول اختصاصی شما</h2><span>F(A, B, C, D)</span></div>${table}<p class="map-hint">برای علامت‌گذاری موقت، روی خانه‌ها بزنید. مقدار تابع تغییر نمی‌کند.</p><div class="legend"><span><i class="dot"></i>مقدار ۱</span><span><i class="dot zero"></i>مقدار ۰</span></div><div class="note">${attempt.form === 'SOP' ? 'خانه‌های ۱ را گروه‌بندی کنید و حاصل‌جمع حاصل‌ضرب‌ها را بنویسید.' : 'خانه‌های ۰ را گروه‌بندی کنید و حاصل‌ضرب حاصل‌جمع‌ها را بنویسید.'} گروه‌های مجاور می‌توانند از لبه‌های جدول عبور کنند.</div></section><section class="card"><div class="card-label"><h2>۰۲ / عبارت ساده‌شده</h2><span>${esc(attempt.form)} FORM</span></div><label class="field"><span>پاسخ شما به فرم ${esc(attempt.form)}</span><textarea id="answer" class="answer-box" maxlength="500" dir="ltr" spellcheck="false" autocomplete="off" placeholder="...">${esc(attempt.draft)}</textarea></label><div class="tool-row" aria-label="کلیدهای نوشتن عبارت">${['A','B','C','D',"'",'+','(',')','*'].map(v => `<button type="button" data-insert="${esc(v)}">${esc(v)}</button>`).join('')}</div><div class="save-status" id="save-status" role="status">${attempt.draft ? 'آخرین پیش‌نویس ذخیره‌شده بازیابی شد.' : 'پس از نوشتن، پیش‌نویس خودکار ذخیره می‌شود.'}</div><div class="syntax-help">فقط عبارت را بنویسید؛ نیازی به <code>F =</code> نیست.<br>مکمل: <code>A'</code> یا <code>!A</code> · AND: کنار هم یا <code>*</code> · OR: <code>+</code><br>نمونهٔ نگارش SOP: <code>A'B + CD</code><br>نمونهٔ نگارش POS: <code>(A+B')(C+D)</code></div><button class="primary full" id="submit">بررسی و تحویل نهایی پاسخ</button><div id="submit-confirm" hidden class="confirm-panel"><p>پس از تحویل، پاسخ قابل ویرایش نیست. پاسخ فعلی شما ثبت شود؟</p><div class="actions"><button class="primary" id="confirm-submit">بله، ثبت نهایی</button><button class="secondary" id="cancel-submit">بازگشت به پاسخ</button></div></div></section></div>`;
  $('.kmap').addEventListener('click', e => { const td = e.target.closest('td'); if (td) { td.classList.toggle('selected'); td.setAttribute('aria-pressed', String(td.classList.contains('selected'))); } });
  $('.kmap').addEventListener('keydown', e => { if ([' ', 'Enter'].includes(e.key) && e.target.matches('td')) { e.preventDefault(); e.target.click(); } });
  $('#answer').addEventListener('input', queueSave);
  document.querySelectorAll('[data-insert]').forEach(button => button.onclick = () => { const field = $('#answer'); const pos = field.selectionStart; field.setRangeText(button.dataset.insert, pos, field.selectionEnd, 'end'); field.focus(); queueSave(); });
  $('#submit').onclick = () => { $('#submit-confirm').hidden = false; $('#confirm-submit').focus(); };
  $('#cancel-submit').onclick = () => $('#submit-confirm').hidden = true;
  $('#confirm-submit').onclick = () => submit();
  const tick = () => { const left = Math.max(0, Math.ceil((attempt.deadline - (Date.now() + offset)) / 1000)); $('#remaining').textContent = `${String(Math.floor(left / 60)).padStart(2,'0')}:${String(left % 60).padStart(2,'0')}`; $('.timer').classList.toggle('urgent', left < 120); if (!left) submit(true); };
  timer = setInterval(tick, 1000); tick();
  poller = setInterval(async () => { try { const fresh = await api('/api/attempt'); offset = fresh.serverNow - Date.now(); if (fresh.submitted !== null) { sync(fresh); student(); } } catch { /* Autosave shows connection errors; keep the editor available. */ } }, 15000);
}
function queueSave() { clearTimeout(saveTimer); $('#save-status').textContent = 'تغییرات هنوز روی سرور ذخیره نشده است…'; $('#save-status').classList.remove('error'); saveTimer = setTimeout(save, 800); }
async function save() {
  if (saving || submitting || !$('#answer')) { if (!submitting) saveTimer = setTimeout(save, 500); return; }
  saving = true; const answer = $('#answer').value;
  try {
    const fresh = await api('/api/attempt/draft', { method: 'POST', body: { answer } });
    if (fresh.submitted !== null) { sync(fresh); student(); return; }
    attempt.draft = fresh.draft;
    if ($('#answer')?.value === answer) { $('#save-status').textContent = '✓ پیش‌نویس روی سرور ذخیره شد · ' + new Date().toLocaleTimeString('fa-IR'); $('#save-status').classList.remove('error'); }
    else queueSave();
  } catch { if ($('#save-status')) { $('#save-status').textContent = 'ارتباط قطع است؛ تغییرات ذخیره نشده. در حال تلاش دوباره…'; $('#save-status').classList.add('error'); saveTimer = setTimeout(save, 3000); } }
  finally { saving = false; }
}
async function submit(expired = false) {
  if (submitting || !$('#answer')) return;
  submitting = true; clearTimeout(saveTimer);
  const answer = $('#answer').value;
  if ($('#confirm-submit')) $('#confirm-submit').disabled = true;
  try { sync(await api('/api/attempt/submit', { method: 'POST', body: { answer } })); student(); }
  catch (e) { if ($('#save-status')) { $('#save-status').textContent = expired ? 'زمان به پایان رسید؛ منتظر اتصال برای دریافت رسید…' : e.message; $('#save-status').classList.add('error'); } if ($('#confirm-submit')) $('#confirm-submit').disabled = false; }
  finally { submitting = false; }
}
function receipt() {
  app.innerHTML = `<section class="card receipt-card"><div class="success-icon" aria-hidden="true">✓</div><div class="eyebrow">تحویل نهایی انجام شد</div><h1>پاسخ شما ثبت شد.</h1><p class="muted">${esc(attempt.title)}<br>${esc(attempt.name || attempt.studentId)} · ${esc(attempt.studentId)}</p><span class="badge">فرم ${esc(attempt.form)}</span><code class="receipt-code">${esc(attempt.receipt)}</code><p class="muted">کد پیگیری را نگه دارید.<br>زمان ثبت: ${esc(date(attempt.submitted))}</p><div class="note">نمره و جزئیات تصحیح در پنل استاد ثبت شده است.</div><h3>پاسخ تحویل‌شده</h3><div class="formula">${esc(attempt.draft || '—')}</div><div class="actions"><button class="secondary" id="print">چاپ رسید</button><button class="secondary" id="logout">خروج از حساب دانشجو</button></div></section>`;
  $('#print').onclick = () => window.print(); $('#logout').onclick = logout;
}
function logout() { token = ''; sessionStorage.removeItem('student-token'); login(); }
function adminLogin() {
  app.innerHTML = `<section class="login-card"><div class="section-index">INSTRUCTOR / 02</div><h2>ورود استاد</h2><p>با کلید مدیریت سرور وارد شوید.</p><form id="admin-login"><label class="field"><span>کلید مدیریت</span><input type="password" name="key" dir="ltr" required autocomplete="current-password" placeholder="کلید مدیریت سرور"></label><button class="primary full">ورود به پنل استاد</button><p class="form-message" id="admin-error" role="alert"></p></form></section>`;
  $('#admin-login').onsubmit = async e => { e.preventDefault(); adminToken = new FormData(e.target).get('key').trim(); const button = e.target.querySelector('button'); button.disabled = true; try { await api('/api/admin/exams', { admin: true }); sessionStorage.setItem('admin-token', adminToken); await adminHome(); } catch (error) { $('#admin-error').textContent = error.message; button.disabled = false; } };
}
async function adminHome() {
  const exams = await api('/api/admin/exams', { admin: true });
  app.innerHTML = `<div class="page-heading"><div><div class="eyebrow">مدیریت کلاس</div><h1>پنل استاد</h1><p>ساخت آزمون، کدهای ورود و پاسخ‌های دانشجویان.</p></div><button class="secondary" id="admin-logout">خروج</button></div><div class="admin-layout"><section class="card"><div class="card-label"><h2>ساخت آزمون جدید</h2><span>NEW EXAM</span></div><form id="create-exam"><label class="field"><span>عنوان آزمون</span><input name="title" required maxlength="150" placeholder="مثلاً میان‌ترم مدار منطقی"></label><div class="form-grid"><label class="field"><span>زمان (دقیقه)</span><input name="duration" type="number" min="1" max="180" value="20" required></label><label class="field"><span>فرم پاسخ</span><select name="mode"><option value="mixed">ترکیبی SOP / POS</option value="SOP">فقط SOP</option><option value="POS">فقط POS</option></select></label></div><label class="field"><span>فهرست دانشجویان</span><textarea name="roster" rows="6" placeholder="40312001, نام دانشجو&#10;40312002, نام دانشجو" required></textarea><small>هر خط: شماره دانشجویی، نام اختیاری. حداکثر ۵۰۰ نفر.</small></label><div class="note">هر دانشجو یک سؤال متفاوت می‌گیرد. دشواری در بازهٔ ۲ تا ۵ جملهٔ کمینه است؛ دشواری سؤال‌ها الزاماً یکسان نیست.</div><button class="primary full" type="submit">ساخت آزمون و تولید کدهای ورود</button><p class="form-message" id="create-error" role="alert"></p></form></section><div><section class="card"><div class="card-label"><h2>آزمون‌های شما</h2><span>${exams.length} EXAMS</span></div><div class="exam-list">${exams.length ? exams.map(e => `<div class="exam-item"><div><b>${esc(e.title)}</b><small>${fa(e.students)} دانشجو · ${fa(e.duration)} دقیقه · ${esc(e.mode)} · ${e.open ? 'شروع باز' : 'شروع بسته'}</small></div><button class="secondary" data-exam="${e.id}">پاسخ‌ها ←</button></div>`).join('') : '<div class="empty">اولین آزمون کلاس را از فرم کناری بسازید.</div>'}</div></section><div id="detail" class="detail"></div></div></div>`;
  $('#admin-logout').onclick = () => { if (credentials && !confirm('کدهای ورود نمایش‌داده‌شده را ذخیره کرده‌اید؟ پس از خروج بازیابی نمی‌شوند.')) return; adminToken = ''; credentials = null; sessionStorage.removeItem('admin-token'); adminLogin(); };
  document.querySelectorAll('[data-exam]').forEach(reportButton => {
    const examId = reportButton.dataset.exam;
    reportButton.onclick = () => busy(reportButton, () => showReport(examId));
    const gradeButton = document.createElement('button');
    gradeButton.className = 'secondary';
    gradeButton.textContent = 'ثبت نمرات';
    gradeButton.onclick = () => busy(gradeButton, () => showGradeAdmin(examId));
    const actions = document.createElement('div');
    actions.className = 'exam-actions';
    reportButton.replaceWith(actions);
    actions.append(reportButton, gradeButton);
  });
  $('.admin-layout').insertAdjacentHTML('beforebegin', '<div class="actions grade-admin-shortcut"><button id="standalone-grade" class="primary">ثبت نمرهٔ امتحان</button></div>');
  $('#standalone-grade').onclick = () => { standaloneGradeAdmin(); app.focus(); };
  $('#create-exam').onsubmit = async e => {
    e.preventDefault();
    if (credentials && !confirm('کدهای ورود آزمون قبلی را ذخیره کرده‌اید؟')) return;
    const form = new FormData(e.target); const button = e.target.querySelector('button'); button.disabled = true;
    const students = form.get('roster').split(/\r?\n/).filter(l => l.trim()).map(l => { const [studentId, ...names] = l.split(/[,،\t]/); return { studentId: studentId.trim(), name: names.join(' ').trim() }; });
    try { const result = await api('/api/admin/exams', { method: 'POST', admin: true, body: { title: form.get('title'), duration: Number(form.get('duration')), mode: form.get('mode'), students } }); credentials = result.credentials; currentExam = result.id; await adminHome(); showCredentials(result); }
    catch (error) { $('#create-error').textContent = error.message; button.disabled = false; }
  };
}
function showCredentials(result) {
  $('#detail').innerHTML = `<section class="card"><h2>${esc(result.title)} آماده است.</h2><div class="credentials-note">کدها فقط همین بار نمایش داده می‌شوند. همین حالا فایل کدها را دانلود و هر کد را جداگانه به صاحب آن بدهید. فایل شامل اطلاعات ورود است.</div><button class="primary" id="download-codes">دانلود کدهای ورود (CSV)</button><div class="table-wrap"><table class="results"><thead><tr><th>شماره دانشجویی</th><th>نام</th><th>کد ورود</th><th>فرم</th></tr></thead><tbody>${credentials.map(c => `<tr><td>${esc(c.studentId)}</td><td>${esc(c.name)}</td><td class="code">${esc(c.code)}</td><td>${esc(c.form)}</td></tr>`).join('')}</tbody></table></div><div class="actions"><button class="secondary" id="open-report">مشاهدهٔ پاسخ‌ها</button></div></section>`;
  $('#download-codes').onclick = downloadCodes; $('#open-report').onclick = () => showReport(result.id); $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function showReport(id) {
  currentExam = id;
  const { exam, rows } = await api('/api/admin/exams/' + id, { admin: true });
  $('#detail').innerHTML = `<section class="card"><div class="card-label"><h2>${esc(exam.title)}</h2><span>${rows.filter(r => r.submitted !== null).length} / ${rows.length}</span></div><p class="muted">${fa(rows.filter(r => r.submitted !== null).length)} پاسخ تحویل‌شده از ${fa(rows.length)} دانشجو</p><div class="actions"><button class="primary" id="export-results">خروجی نمرات (CSV)</button><button class="secondary" id="refresh-report">به‌روزرسانی</button><button class="${exam.open ? 'danger' : 'secondary'}" id="toggle-exam">${exam.open ? 'بستن شروع آزمون' : 'بازکردن شروع آزمون'}</button>${credentials ? '<button class="secondary" id="download-codes">دانلود کدهای تولیدشدهٔ اخیر</button>' : ''}</div><p class="map-hint">بستن شروع، مانع ورود به پاسخ‌گویی جدید می‌شود؛ زمان دانشجویان در حال آزمون ادامه دارد.</p><div class="table-wrap"><table class="results"><thead><tr><th>دانشجو</th><th>وضعیت</th><th>فرم</th><th>نمره /۲۰</th><th>پاسخ و تصحیح</th><th>ثبت نهایی</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.studentId)}<br>${esc(r.name)}</td><td>${r.submitted !== null ? 'تحویل‌شده' : r.started !== null ? 'در حال آزمون' : 'شروع‌نشده'}</td><td>${esc(r.form)}</td><td>${r.grading ? fa(r.grading.score) : '—'}</td><td class="grade-detail"><code>${esc(r.answer || '—')}</code>${r.grading ? `<span>${r.grading.equivalent ? 'معادل ✓' : 'نامعادل ×'} · ${r.grading.correctForm ? 'فرم ✓' : 'فرم ×'} · ${r.grading.minimal ? 'کمینه ✓' : 'کمینه ×'}</span><br><span>نمونهٔ کمینه:</span><code>${esc(r.grading.optimal.expression)}</code>${r.grading.error ? `<span>${esc(r.grading.error)}</span>` : ''}` : ''}</td><td>${esc(date(r.submitted))}<br><span class="code">${esc(r.receipt || '')}</span></td></tr>`).join('')}</tbody></table></div></section>`;
  $('#refresh-report').onclick = e => busy(e.target, () => showReport(id));
  $('#toggle-exam').onclick = e => busy(e.target, async () => { await api('/api/admin/exams/' + id, { method: 'POST', admin: true, body: { open: !exam.open } }); await adminHome(); await showReport(id); });
  $('#export-results').onclick = e => busy(e.target, async () => { const response = await fetch(apiUrl('/api/admin/exams/' + id + '/export'), { headers: { Authorization: 'Bearer ' + adminToken } }); if (!response.ok) throw new Error('دریافت خروجی انجام نشد.'); download('results-' + id + '.csv', await response.text(), 'text/csv;charset=utf-8'); });
  if ($('#download-codes')) $('#download-codes').onclick = downloadCodes;
}
window.addEventListener('beforeunload', e => { if (attempt?.started !== null && attempt?.submitted === null && $('#answer') && $('#answer').value !== attempt.draft) { e.preventDefault(); e.returnValue = ''; } });
async function boot() {
  const view = new URLSearchParams(location.search).get('view');
  if (view === 'grades' || view === 'grades-private') {
    $('#grades-nav').classList.add('active');
    $('#grades-nav').setAttribute('aria-current', 'page');
    return view === 'grades' ? gradesLookup() : privateGradesLookup();
  }
  if (window.KARNAUGH_CONFIG?.cloud && !apiBase) { app.innerHTML = '<section class="card"><h1>اتصال آزمون هنوز تنظیم نشده است.</h1><p>پس از راه‌اندازی پایگاه داده، نشانی سرور باید در تنظیمات سایت ثبت شود.</p></section>'; return; }
  if (location.pathname === '/admin' || new URLSearchParams(location.search).get('view') === 'admin') { $('#admin-nav').classList.add('active'); if (!adminToken) return adminLogin(); try { await adminHome(); } catch { sessionStorage.removeItem('admin-token'); adminLogin(); } }
  else { $('#student-nav').classList.add('active'); if (!token) return login(); app.innerHTML = '<p class="loading">در حال بازیابی آزمون…</p>'; try { sync(await api('/api/attempt')); student(); } catch (e) { if (e.status === 401) { sessionStorage.removeItem('student-token'); token = ''; login(); } else { app.innerHTML = '<section class="card"><h2>ارتباط با سرور برقرار نشد.</h2><p>برای بازیابی آزمون، اتصال را بررسی و صفحه را تازه‌سازی کنید. زمان سرور ادامه دارد.</p><button class="primary" id="retry">تلاش دوباره</button></section>'; $('#retry').onclick = boot; } } }
}
boot();
