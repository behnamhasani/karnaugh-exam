create table public.karnaugh_published_grades (
  exam_id text not null,
  student_id text not null,
  exam_title text not null,
  score numeric(4, 2) not null check (score between 0 and 20),
  access_code uuid not null default gen_random_uuid() unique,
  primary key (exam_id, student_id)
);

alter table public.karnaugh_published_grades enable row level security;
revoke all on table public.karnaugh_published_grades from public, anon, authenticated;
grant select, insert, update on table public.karnaugh_published_grades to service_role;

create function public.karnaugh_publish_grades(target_exam text, target_title text, grades jsonb)
returns setof public.karnaugh_published_grades
language sql
set search_path = ''
as $$
  insert into public.karnaugh_published_grades (exam_id, student_id, exam_title, score)
  select target_exam, item."studentId", target_title, item.score
  from pg_catalog.jsonb_to_recordset(grades) as item("studentId" text, score numeric)
  on conflict (exam_id, student_id) do update
    set score = excluded.score, exam_title = excluded.exam_title
  returning *;
$$;

revoke all on function public.karnaugh_publish_grades(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.karnaugh_publish_grades(text, text, jsonb) to service_role;
