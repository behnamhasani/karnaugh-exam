const gradesApiBase = String(window.KARNAUGH_CONFIG?.gradesApiBase || '').replace(/\/$/, '');
const toAsciiDigits = value => value.replace(/[۰-۹٠-٩]/g, digit => digit.charCodeAt(0) % 16);

async function gradesApi(path, body, isAdmin = false) {
  if (!gradesApiBase) throw new Error('نشانی سرور نمرات هنوز تنظیم نشده است.');
  let response;
  try {
    response = await fetch(gradesApiBase + path, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(isAdmin ? { Authorization: 'Bearer ' + adminToken } : {})
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
  } catch {
    throw new Error('ارتباط با سرور نمرات برقرار نشد. دوباره تلاش کنید.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'سرویس نمرات هنوز در دسترس نیست.');
  return data;
}

function gradesLookup() {
  app.innerHTML = '<section class="login-card grades-lookup">' +
    '<h1>مشاهدهٔ نمره</h1><p>شمارهٔ دانشجویی و کد مشاهدهٔ نمره را که استاد برای این آزمون به شما داده وارد کنید.</p>' +
    '<form id="grade-lookup-form"><label class="field"><span>شمارهٔ دانشجویی</span>' +
    '<input name="studentId" dir="ltr" autocomplete="username" maxlength="40" required></label>' +
    '<label class="field"><span>کد مشاهدهٔ نمره</span>' +
    '<input name="code" dir="ltr" type="password" maxlength="64" autocomplete="off" required></label>' +
    '<button class="primary full" type="submit">نمایش نمره</button>' +
    '<div id="grade-error" class="form-message" role="alert"></div></form>' +
    '<div id="grade-result" class="grade-result" role="status" hidden><p></p><strong></strong></div></section>';
  $('#grade-lookup-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    const output = $('#grade-result');
    const errorBox = $('#grade-error');
    const fields = new FormData(form);
    output.hidden = true;
    output.querySelector('p').textContent = '';
    output.querySelector('strong').textContent = '';
    errorBox.textContent = '';
    button.disabled = true;
    try {
      const result = await gradesApi('/lookup', { studentId: fields.get('studentId').trim(), code: fields.get('code').trim() });
      form.elements.code.value = '';
      output.querySelector('p').textContent = result.title;
      output.querySelector('strong').textContent = fa(result.score) + ' از ۲۰';
      output.hidden = false;
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}

async function showGradeAdmin(id) {
  const path = '/admin/' + encodeURIComponent(id);
  const session = adminToken;
  function render(result, message = '') {
    const { title, rows } = result;
    const published = rows.filter(row => row.code);
    app.innerHTML = '<div class="page-heading"><div><div class="eyebrow">پنل استاد</div>' +
      '<h1>ثبت نمرات</h1><p>' + esc(title) + '</p></div><button id="grades-back" class="secondary">بازگشت به آزمون‌ها</button></div>' +
      '<section class="card"><p>نمره‌ها را از ۰ تا ۲۰ وارد کنید. خانهٔ خالی بدون تغییر می‌ماند.' +
      ' با ثبت نمره‌ها، دانشجو می‌تواند نمرهٔ خودش را ببیند.</p>' +
      '<form id="grade-admin-form"><fieldset class="grade-fields"><div class="table-wrap"><table class="results">' +
      '<thead><tr><th scope="col">شمارهٔ دانشجویی</th><th scope="col">نام دانشجو</th><th scope="col">نمره از ۲۰</th>' +
      '<th scope="col">وضعیت</th></tr></thead><tbody>' + rows.map((row, index) =>
        '<tr><td><bdi>' + esc(row.studentId) + '</bdi></td><td>' + esc(row.name || '—') + '</td>' +
        '<td><input class="grade-input" name="grade-' + index + '" type="text" inputmode="decimal" dir="ltr" maxlength="8" ' +
        'aria-label="نمرهٔ ' + esc(row.name || row.studentId) + '" value="' + esc(row.score ?? '') + '"></td>' +
        '<td>' + (row.code ? 'منتشر شده' : 'منتشر نشده') + '</td></tr>'
      ).join('') + '</tbody></table></div><div class="actions">' +
      '<button class="primary" type="submit">ثبت و انتشار نمره‌ها</button>' +
      '<button class="secondary" type="button" id="download-grade-codes"' + (published.length ? '' : ' disabled') +
      '>دانلود کدهای مشاهده (CSV)</button></div></fieldset>' +
      '<p id="grade-admin-status" class="grade-status" role="status">' + esc(message) + '</p></form>' +
      '<p class="note">هر کد را جداگانه به دانشجوی مربوط بدهید. کد بعد از اصلاح نمره تغییر نمی‌کند.</p></section>';
    $('#grades-back').onclick = event => busy(event.currentTarget, adminHome);
    $('#download-grade-codes').onclick = () => {
      const csv = [['student_id', 'name', 'grade_access_code'], ...published.map(row => [row.studentId, row.name, row.code])];
      download('grade-access-codes.csv', '\ufeff' + csv.map(row => row.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    };
    $('#grade-admin-form').onsubmit = async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const status = $('#grade-admin-status');
      const fields = form.querySelector('fieldset');
      const back = $('#grades-back');
      const changes = [];
      const announce = (message, failed = false) => {
        status.textContent = message;
        status.classList.toggle('error', failed);
      };
      for (const [index, row] of rows.entries()) {
        const field = form.elements['grade-' + index];
        const value = toAsciiDigits(field.value.trim()).replace(/[٫,]/g, '.');
        if (!value) continue;
        const score = Number(value);
        if (!/^(?:\d{1,2}(?:\.\d{1,2})?|\.\d{1,2})$/.test(value) || score < 0 || score > 20) {
          announce('نمرهٔ «' + (row.name || row.studentId) + '» باید عددی از ۰ تا ۲۰ با حداکثر دو رقم اعشار باشد.', true);
          field.focus();
          return;
        }
        if (score !== row.score) changes.push({ studentId: row.studentId, score });
      }
      if (!changes.length) return announce('تغییری برای ثبت وجود ندارد.');
      fields.disabled = back.disabled = true;
      announce('در حال ثبت نمره‌ها…');
      try {
        const { rows: savedRows } = await gradesApi(path, { grades: changes }, true);
        const saved = new Map(savedRows.map(row => [row.studentId, row]));
        render({ title, rows: rows.map(row => ({ ...row, ...saved.get(row.studentId) })) },
          'نمرهٔ ' + fa(savedRows.length) + ' دانشجو ثبت و منتشر شد.');
        const nextStatus = $('#grade-admin-status');
        nextStatus.tabIndex = -1;
        nextStatus.focus();
      } catch (error) {
        announce(error.message, true);
      } finally {
        fields.disabled = back.disabled = false;
      }
    };
  }
  const result = await gradesApi(path, undefined, true);
  if (session !== adminToken) return;
  render(result);
  app.focus();
}
