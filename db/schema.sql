-- Registrations submitted from the website forms.
-- Common contact fields are columns; the rest of each form's answers are in `data`.
create table if not exists registrations (
  id          bigint generated always as identity primary key,
  form        text        not null check (form in ('student', 'teamlead', 'ngo', 'mentor')),
  name        text        not null,
  email       text,
  phone       text        not null,
  data        jsonb       not null default '{}'::jsonb,
  ip_hash     text,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index if not exists registrations_form_created on registrations (form, created_at desc);
create index if not exists registrations_ip_created   on registrations (ip_hash, created_at);
