-- ============================================================
-- Plataforma multi-negocio — 68: centro de avisos del administrador (campanita)
-- Se corre DESPUÉS del 67. Aditivo e idempotente: se puede volver a correr.
--
-- Qué hace
--   · avisos_admin: una bitácora de lo que pasa en la plataforma, que el administrador ve en su «Centro de control» (/admin):
--       solicitud  → alguien pidió registrar su negocio
--       tienda     → se creó una tienda nueva
--       publicada  → una tienda se publicó
--       usuario    → se creó una cuenta nueva (cliente o dueño)
--   · Los avisos los crean disparadores de la base: no dependen de que el navegador de quien se registra alcance a avisar.
--   · Solo el administrador de la plataforma los lee y los marca como leídos. Se conservan 120 días.
-- ============================================================

-- ---------- 1. Tabla (cerrada: solo las funciones y el servidor la tocan) ----------
create table if not exists avisos_admin (
  id         uuid primary key default gen_random_uuid(),
  creado_en  timestamptz not null default now(),
  tipo       text not null check (tipo in ('solicitud', 'tienda', 'publicada', 'usuario')),
  titulo     text not null check (char_length(titulo) between 1 and 160),
  detalle    text check (detalle is null or char_length(detalle) <= 300),
  ref_id     uuid,
  leido_en   timestamptz
);
create index if not exists avisos_admin_creado_idx on avisos_admin (creado_en desc);
create index if not exists avisos_admin_sin_leer_idx on avisos_admin (creado_en desc) where leido_en is null;
alter table avisos_admin enable row level security;
revoke all on table avisos_admin from public, anon, authenticated;
grant all on table avisos_admin to service_role;

-- ---------- 2. Crear un aviso (interna) ----------
create or replace function _aviso_admin(p_tipo text, p_titulo text, p_detalle text, p_ref uuid) returns void
language plpgsql security definer set search_path = public
as $$
begin
  insert into avisos_admin (tipo, titulo, detalle, ref_id) values (p_tipo, left(p_titulo, 160), left(p_detalle, 300), p_ref);
  delete from avisos_admin where creado_en < now() - interval '120 days';
exception when others then
  null;     -- un aviso jamás puede impedir un registro
end;
$$;
revoke all on function _aviso_admin(text, text, text, uuid) from public, anon, authenticated;

-- ---------- 3. Disparadores ----------
create or replace function _aviso_por_solicitud() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform _aviso_admin('solicitud', '🆕 Nueva solicitud: ' || new.nombre_negocio || ' · ' || new.ciudad,
    new.nombre_contacto || ' · ' || new.telefono || ' · plan ' || new.plan, new.id);
  return new;
end;
$$;
drop trigger if exists aviso_solicitud_nueva on solicitudes_negocio;
create trigger aviso_solicitud_nueva after insert on solicitudes_negocio for each row execute function _aviso_por_solicitud();

create or replace function _aviso_por_negocio() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform _aviso_admin('tienda', '🏪 Tienda nueva: ' || new.slug, 'Creada con el plan ' || new.plan || case when new.promo_numero is not null then ' · cupo de lanzamiento #' || new.promo_numero else '' end, new.id);
  elsif new.publicada and not coalesce(old.publicada, false) then
    perform _aviso_admin('publicada', '🚀 Tienda publicada: ' || new.slug, null, new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists aviso_negocio_nuevo on negocios;
create trigger aviso_negocio_nuevo after insert on negocios for each row execute function _aviso_por_negocio();
drop trigger if exists aviso_negocio_publicado on negocios;
create trigger aviso_negocio_publicado after update of publicada on negocios for each row when (new.publicada is distinct from old.publicada) execute function _aviso_por_negocio();

-- Cuentas nuevas (en Supabase el trigger va sobre auth.users; si el editor no tiene permiso, el resto del archivo sigue funcionando)
create or replace function _aviso_por_usuario() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform _aviso_admin('usuario', '👤 Cuenta nueva: ' || coalesce(new.email, 'sin correo'), null, new.id);
  return new;
end;
$$;
do $$
begin
  drop trigger if exists aviso_usuario_nuevo on auth.users;
  create trigger aviso_usuario_nuevo after insert on auth.users for each row execute function _aviso_por_usuario();
exception when others then
  raise notice 'No se pudo poner el aviso de cuentas nuevas (%): lo demás sigue funcionando', sqlerrm;
end $$;
revoke all on function _aviso_por_solicitud(), _aviso_por_negocio(), _aviso_por_usuario() from public, anon, authenticated;

-- ---------- 4. Lo que ve el administrador ----------
create or replace function listar_avisos_admin(p_limite integer default 40) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not soy_administrador_plataforma() then raise exception 'Solo un administrador de la plataforma'; end if;
  return jsonb_build_object(
    'sin_leer', (select count(*) from avisos_admin where leido_en is null),
    'avisos', coalesce((select jsonb_agg(x order by x.creado_en desc) from (
                select id, creado_en, tipo, titulo, detalle, ref_id, leido_en
                  from avisos_admin order by creado_en desc limit least(greatest(coalesce(p_limite, 40), 1), 100)) x), '[]'::jsonb));
end;
$$;

-- p_ids = null marca todos como leídos
create or replace function marcar_avisos_admin(p_ids uuid[] default null) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not soy_administrador_plataforma() then raise exception 'Solo un administrador de la plataforma'; end if;
  update avisos_admin set leido_en = now() where leido_en is null and (p_ids is null or id = any(p_ids));
end;
$$;

revoke all on function listar_avisos_admin(integer), marcar_avisos_admin(uuid[]) from public, anon;
grant execute on function listar_avisos_admin(integer), marcar_avisos_admin(uuid[]) to authenticated;

-- ---------- 4b. Las solicitudes que ya esperan revisión también quedan en la campanita (una sola vez) ----------
insert into avisos_admin (tipo, titulo, detalle, ref_id, creado_en)
select 'solicitud', left('🆕 Nueva solicitud: ' || s.nombre_negocio || ' · ' || s.ciudad, 160),
       left(s.nombre_contacto || ' · ' || s.telefono || ' · plan ' || s.plan, 300), s.id, s.creado_en
  from solicitudes_negocio s
 where s.estado = 'pendiente' and not exists (select 1 from avisos_admin x where x.ref_id = s.id and x.tipo = 'solicitud');

-- ---------- 5. Tabla global en la lista de verificar_aislamiento (se parchea la vigente) ----------
do $$
declare v text := pg_get_functiondef('verificar_aislamiento()'::regprocedure);
begin
  if position('avisos_admin' in v) = 0 then
    v := replace(v, '''solicitudes_negocio'', ', '''solicitudes_negocio'', ''avisos_admin'', ');
    if position('avisos_admin' in v) = 0 then raise exception 'No se pudo actualizar verificar_aislamiento'; end if;
    execute v;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ---------- VERIFICACIÓN: todas las filas deben decir ok = true ----------
select chequeo, ok from (
  select 1 as n, 'verificar_aislamiento: todo en orden' as chequeo, (select bool_and(ok) from verificar_aislamiento()) as ok
  union all select 2, 'La tabla de avisos está cerrada (RLS y sin permisos para anónimos ni usuarios)',
         (select relrowsecurity from pg_class where relname = 'avisos_admin')
         and not exists (select 1 from information_schema.role_table_grants where table_name = 'avisos_admin' and grantee in ('anon', 'authenticated', 'PUBLIC'))
  union all select 3, 'Los avisos de solicitudes y de tiendas están puestos',
         (select count(*) = 3 from pg_trigger where not tgisinternal and tgname in ('aviso_solicitud_nueva', 'aviso_negocio_nuevo', 'aviso_negocio_publicado'))
  union all select 4, 'El administrador puede listar y marcar sus avisos; los anónimos no',
         exists (select 1 from pg_proc where proname = 'listar_avisos_admin' and pronamespace = 'public'::regnamespace)
         and exists (select 1 from pg_proc where proname = 'marcar_avisos_admin' and pronamespace = 'public'::regnamespace)
         and not has_function_privilege('anon', 'listar_avisos_admin(integer)', 'execute')
) t order by n, chequeo;
