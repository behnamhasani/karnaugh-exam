type GradeInput = { studentId: string; score: number };
type StoredGrade = { student_id: string; exam_title: string; score: number | string; access_code: string };
type RosterRow = { studentId: string; name: string };

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Cache-Control": "no-store",
};
const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const fail = (message: string, status: number) => respond({ error: message }, status);
const unavailable = () => fail("سرویس نمرات موقتاً در دسترس نیست.", 503);
const gradeNotFound = () => fail("برای این شمارهٔ دانشجویی و کد، نمره‌ای پیدا نشد.", 404);
const maxBody = 96 * 1024;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digits = (value: string) => value.replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) % 16));

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length")) > maxBody) return null;
  const text = await request.text();
  if (text.length > maxBody) return null;
  try {
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

async function database<T>(path: string, query?: URLSearchParams, body?: unknown): Promise<T> {
  const url = new URL(Deno.env.get("SUPABASE_URL") + "/rest/v1/" + path);
  if (query) url.search = query.toString();
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new Error("Missing database credentials");
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    redirect: "error",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error("Grade database request failed");
  return await response.json();
}

const table = "karnaugh_published_grades";
const numberTable = "karnaugh_number_grades";
const rowFields = "student_id,exam_title,score,access_code";

async function lookup(request: Request) {
  const body = await readBody(request);
  if (!body || typeof body.studentId !== "string" || typeof body.code !== "string") return gradeNotFound();
  const studentId = body.studentId.trim();
  const code = digits(body.code.trim()).toLowerCase();
  if (!studentId || studentId.length > 40 || !uuid.test(code)) return gradeNotFound();
  const [grade] = await database<StoredGrade[]>(table, new URLSearchParams({
    select: rowFields,
    access_code: "eq." + code,
    limit: "1",
  }));
  if (!grade || digits(grade.student_id) !== digits(studentId)) return gradeNotFound();
  return respond({ title: grade.exam_title, score: Number(grade.score) });
}

async function admin(request: Request, examId: string) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ") || !authorization.slice(7).trim()) {
    return fail("ابتدا وارد پنل استاد شوید.", 401);
  }
  const report = await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/classroom/api/admin/exams/" + examId, {
    headers: { Authorization: authorization },
    redirect: "error",
  });
  if (report.status === 401 || report.status === 403) return fail("دسترسی به پنل استاد تأیید نشد.", 401);
  if (report.status === 404) return fail("آزمون پیدا نشد.", 404);
  if (!report.ok) return unavailable();
  const { exam, rows } = await report.json();
  if (typeof exam?.title !== "string" || !Array.isArray(rows)) return unavailable();
  const roster: RosterRow[] = rows.map((row) => ({ studentId: String(row.studentId), name: String(row.name ?? "") }));

  if (request.method === "GET") {
    const stored = await database<StoredGrade[]>(table, new URLSearchParams({
      select: rowFields,
      exam_id: "eq." + examId,
    }));
    const grades = new Map(stored.map((grade) => [grade.student_id, grade]));
    return respond({ title: exam.title, rows: roster.map((student) => {
      const grade = grades.get(student.studentId);
      return { ...student, score: grade ? Number(grade.score) : null, code: grade?.access_code ?? null };
    }) });
  }

  const body = await readBody(request);
  if (!Array.isArray(body?.grades) || !body.grades.length || body.grades.length > 500) {
    return fail("فهرست نمره‌ها معتبر نیست.", 400);
  }
  const allowed = new Set(roster.map((row) => row.studentId));
  const seen = new Set<string>();
  const grades: GradeInput[] = [];
  for (const entry of body.grades) {
    const { studentId, score } = entry ?? {};
    if (typeof studentId !== "string" || !allowed.has(studentId) || seen.has(studentId) ||
        typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 20 ||
        Number(score.toFixed(2)) !== score) {
      return fail("شمارهٔ دانشجویی یا نمرهٔ واردشده معتبر نیست.", 400);
    }
    seen.add(studentId);
    grades.push({ studentId, score });
  }
  const saved = await database<StoredGrade[]>("rpc/karnaugh_publish_grades", undefined, {
    target_exam: examId,
    target_title: exam.title,
    grades,
  });
  return respond({ rows: saved.map((grade) => ({
    studentId: grade.student_id,
    score: Number(grade.score),
    code: grade.access_code,
  })) });
}

async function lookupByNumber(request: Request) {
  const body = await readBody(request);
  const studentId = typeof body?.studentId === "string" ? digits(body.studentId.trim()) : "";
  if (!/^\d{1,40}$/.test(studentId)) return fail("شمارهٔ دانشجویی معتبر نیست.", 400);
  const rows = await database<Pick<StoredGrade, "exam_title" | "score">[]>(numberTable, new URLSearchParams({
    select: "exam_title,score",
    student_id: "eq." + studentId,
    order: "updated_at.desc,exam_title.asc",
  }));
  return respond({ grades: rows.map((row) => ({ title: row.exam_title, score: Number(row.score) })) });
}

async function saveByNumber(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ") || !authorization.slice(7).trim()) {
    return fail("ابتدا وارد پنل استاد شوید.", 401);
  }
  const check = await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/classroom/api/admin/exams", {
    headers: { Authorization: authorization },
    redirect: "error",
  });
  if (check.status === 401 || check.status === 403) return fail("دسترسی به پنل استاد تأیید نشد.", 401);
  if (!check.ok || !Array.isArray(await check.json())) return unavailable();

  const body = await readBody(request);
  const studentId = typeof body?.studentId === "string" ? digits(body.studentId.trim()) : "";
  const title = typeof body?.title === "string" ? body.title.trim().normalize("NFC") : "";
  const score = body?.score;
  if (!/^\d{1,40}$/.test(studentId) || !title || title.length > 150 || /[\x00-\x1f\x7f]/.test(title) ||
      typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 20 ||
      Number(score.toFixed(2)) !== score) {
    return fail("عنوان امتحان، شمارهٔ دانشجویی یا نمره معتبر نیست.", 400);
  }
  await database("rpc/karnaugh_save_number_grade", undefined, {
    target_student: studentId,
    target_title: title,
    target_score: score,
  });
  return respond({ saved: true });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const path = new URL(request.url).pathname;
  const adminRoute = path.match(/\/grades\/admin\/([A-Za-z0-9_-]{1,100})\/?$/);
  try {
    if (request.method === "POST" && /\/grades\/by-number\/?$/.test(path)) return await lookupByNumber(request);
    if (request.method === "POST" && /\/grades\/admin\/by-number\/?$/.test(path)) return await saveByNumber(request);
    if (request.method === "POST" && /\/grades\/lookup\/?$/.test(path)) return await lookup(request);
    if (adminRoute && (request.method === "GET" || request.method === "POST")) {
      return await admin(request, adminRoute[1]);
    }
    return fail("مسیر پیدا نشد.", 404);
  } catch {
    return unavailable();
  }
});
