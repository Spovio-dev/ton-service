
create type public.app_role as enum ('admin', 'player');
create type public.analysis_status as enum ('en_attente', 'en_analyse', 'terminee', 'erreur');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  height_cm integer check (height_cm is null or (height_cm between 120 and 230)),
  dominant_hand text not null default 'droite' check (dominant_hand in ('droite','gauche')),
  level text not null default 'loisir' check (level in ('debutant','loisir','competition','pro')),
  club text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select, insert, delete on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create policy "Profiles readable by owner or admin" on public.profiles
  for select to authenticated using (id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "Profiles editable by owner or admin" on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.has_role(auth.uid(), 'admin'))
  with check (id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create policy "Roles readable by owner or admin" on public.user_roles
  for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "Admins grant roles" on public.user_roles
  for insert to authenticated with check (public.has_role(auth.uid(), 'admin'));
create policy "Admins revoke roles" on public.user_roles
  for delete to authenticated using (public.has_role(auth.uid(), 'admin'));

create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin') then
    new.is_active := old.is_active;
    new.email := old.email;
  end if;
  new.id := old.id;
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  height_cm integer check (height_cm is null or (height_cm between 120 and 230)),
  camera_view text not null default 'auto' check (camera_view in ('auto','face','profil','dos')),
  status public.analysis_status not null default 'en_attente',
  video_path text,
  video_name text,
  video_size bigint,
  score integer check (score is null or (score between 0 and 100)),
  etapes jsonb not null default '[]'::jsonb,
  coach_notes text,
  analysed_by uuid,
  analysed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index analyses_user_idx on public.analyses(user_id, created_at desc);
grant select, insert, update, delete on public.analyses to authenticated;
grant all on public.analyses to service_role;
alter table public.analyses enable row level security;

create policy "Analyses readable by owner or admin" on public.analyses
  for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "Players create own analyses" on public.analyses
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active)
  );
create policy "Analyses editable by owner or admin" on public.analyses
  for update to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'))
  with check (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "Analyses deletable by owner or admin" on public.analyses
  for delete to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create or replace function public.guard_analysis_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare is_admin boolean := auth.uid() is not null and public.has_role(auth.uid(), 'admin');
begin
  if auth.uid() is not null and not is_admin then
    if tg_op = 'INSERT' then
      new.status := 'en_attente';
      new.score := null;
      new.etapes := '[]'::jsonb;
      new.coach_notes := null;
      new.analysed_by := null;
      new.analysed_at := null;
    else
      new.user_id := old.user_id;
      new.status := old.status;
      new.score := old.score;
      new.etapes := old.etapes;
      new.coach_notes := old.coach_notes;
      new.analysed_by := old.analysed_by;
      new.analysed_at := old.analysed_at;
    end if;
  elsif is_admin and tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    if new.status = 'terminee' and old.status is distinct from 'terminee' then
      new.analysed_at := now();
      new.analysed_by := auth.uid();
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger analyses_guard before insert or update on public.analyses
  for each row execute function public.guard_analysis_write();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'info' check (kind in ('info','resultat','commentaire','compte')),
  title text not null,
  body text,
  analysis_id uuid references public.analyses(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
grant select, insert, update, delete on public.notifications to authenticated;
grant all on public.notifications to service_role;
alter table public.notifications enable row level security;

create policy "Notifications readable by owner" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "Notifications updatable by owner" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Notifications deletable by owner" on public.notifications
  for delete to authenticated using (user_id = auth.uid());
create policy "Admins send notifications" on public.notifications
  for insert to authenticated with check (public.has_role(auth.uid(), 'admin'));

create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  user_name text,
  actor_id uuid,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_user_idx on public.activity_log(user_id, created_at desc);
create index activity_created_idx on public.activity_log(created_at desc);
grant select on public.activity_log to authenticated;
grant all on public.activity_log to service_role;
alter table public.activity_log enable row level security;

create policy "Activity readable by owner or admin" on public.activity_log
  for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create or replace function public.log_event(_action text, _details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if _action not in ('connexion', 'deconnexion', 'profil_modifie') then
    raise exception 'Action non autorisée';
  end if;
  insert into public.activity_log(user_id, user_name, actor_id, action, details)
  select auth.uid(), p.full_name, auth.uid(), _action, coalesce(_details, '{}'::jsonb)
  from public.profiles p where p.id = auth.uid();
end $$;
revoke execute on function public.log_event(text, jsonb) from public, anon;
grant execute on function public.log_event(text, jsonb) to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _name text := coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1));
  _height integer;
begin
  begin
    _height := nullif(new.raw_user_meta_data->>'height_cm', '')::integer;
    if _height is not null and (_height < 120 or _height > 230) then _height := null; end if;
  exception when others then _height := null;
  end;
  insert into public.profiles(id, full_name, email, height_cm)
  values (new.id, _name, new.email, _height);
  insert into public.user_roles(user_id, role) values (new.id, 'player') on conflict do nothing;
  insert into public.notifications(user_id, kind, title, body)
  values (new.id, 'compte', 'Bienvenue sur Spovio', 'Envoie ta première vidéo de service pour obtenir ton analyse en 8 étapes.');
  insert into public.activity_log(user_id, user_name, actor_id, action)
  values (new.id, _name, new.id, 'compte_cree');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.on_analysis_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare _name text;
begin
  if tg_op = 'DELETE' then
    select full_name into _name from public.profiles where id = old.user_id;
    insert into public.activity_log(user_id, user_name, actor_id, action, details)
    values (old.user_id, _name, auth.uid(), 'analyse_supprimee', jsonb_build_object('titre', old.title));
    return old;
  end if;
  select full_name into _name from public.profiles where id = new.user_id;
  if tg_op = 'INSERT' then
    insert into public.activity_log(user_id, user_name, actor_id, action, details)
    values (new.user_id, _name, auth.uid(), 'analyse_envoyee', jsonb_build_object('titre', new.title, 'analysis_id', new.id));
  elsif new.status is distinct from old.status then
    insert into public.activity_log(user_id, user_name, actor_id, action, details)
    values (new.user_id, _name, auth.uid(), 'analyse_' || new.status::text, jsonb_build_object('titre', new.title, 'analysis_id', new.id, 'score', new.score));
    if new.status = 'terminee' then
      insert into public.notifications(user_id, kind, title, body, analysis_id)
      values (new.user_id, 'resultat', 'Résultat disponible : ' || new.title,
        case when new.score is not null then 'Score global ' || new.score || '/100. Ouvre l''analyse pour voir les 8 étapes.' else 'Ouvre l''analyse pour voir les 8 étapes.' end, new.id);
    elsif new.status = 'erreur' then
      insert into public.notifications(user_id, kind, title, body, analysis_id)
      values (new.user_id, 'info', 'Vidéo inexploitable : ' || new.title, 'Renvoie une vidéo plus nette, joueur entier dans le cadre.', new.id);
    end if;
  elsif new.coach_notes is distinct from old.coach_notes and new.coach_notes is not null then
    insert into public.notifications(user_id, kind, title, body, analysis_id)
    values (new.user_id, 'commentaire', 'Nouveau commentaire de l''entraîneur', left(new.coach_notes, 160), new.id);
  end if;
  return new;
end $$;
create trigger analyses_events after insert or update or delete on public.analyses
  for each row execute function public.on_analysis_event();

create or replace function public.on_profile_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.activity_log(user_id, user_name, actor_id, action, details)
  values (old.id, old.full_name, auth.uid(), 'compte_supprime', jsonb_build_object('email', old.email));
  return old;
end $$;
create trigger profiles_deleted after delete on public.profiles
  for each row execute function public.on_profile_deleted();

create policy "Videos readable by owner or admin" on storage.objects
  for select to authenticated using (
    bucket_id = 'videos' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(), 'admin'))
  );
create policy "Players upload own videos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "Videos deletable by owner or admin" on storage.objects
  for delete to authenticated using (
    bucket_id = 'videos' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(), 'admin'))
  );
