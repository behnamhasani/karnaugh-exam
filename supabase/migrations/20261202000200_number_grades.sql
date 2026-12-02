create table public.karnaugh_number_grades (
  student_id text not null check (student_id ~ '^[0-9]{1,40}$'),
  exam_title text not null check (char_length(exam_title) between 1 and 150),
  score numeric(4, 2) not null check (score between 0 and 20),
  updated_at timestamptz not null default now(),
  primary key (student_id, exam_title)
);

alter table public.karnaugh_number_grades enable row level security;
revoke all on table public.karnaugh_number_grades from public, anon, authenticated;
grant select, insert, update on table public.karnaugh_number_grades to service_role;

create function public.karnaugh_save_number_grade(target_student text, target_title text, target_score numeric)
returns boolean
language sql
set search_path = ''
as $$
  insert into public.karnaugh_number_grades (student_id, exam_title, score)
  values (target_student, target_title, target_score)
  on conflict (student_id, exam_title) do update
    set score = excluded.score, updated_at = now()
  returning true;
$$;

revoke all on function public.karnaugh_save_number_grade(text, text, numeric) from public, anon, authenticated;
grant execute on function public.karnaugh_save_number_grade(text, text, numeric) to service_role;
