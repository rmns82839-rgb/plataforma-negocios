-- ============================================================
-- Plataforma multi-negocio — 66: aviso al administrador cuando alguien pide registrar su negocio
-- Se corre DESPUÉS del 65. Aditivo e idempotente.
--
-- Qué hace
--   · El administrador de la plataforma activa los avisos en SU celular (botón en «Solicitudes de negocios»).
--   · Cuando un negocio envía su solicitud de registro, el servidor (api/avisar-solicitud) le manda una notificación:
--     «🆕 Nueva solicitud: <negocio> · <ciudad>». Al tocarla abre la bandeja de solicitudes.
--   · Cada solicitud avisa UNA sola vez y solo dentro de los 10 minutos siguientes (nadie de afuera puede disparar avisos a voluntad).
--   · Las suscripciones son de la plataforma, no de un negocio: tabla cerrada, solo el administrador guarda la suya.
-- ============================================================

-- ---------- 1. Aparatos del administrador (cerrada: solo las funciones y el servidor la tocan) ----------
create table if not exists suscripciones_admin (
  endpoint   text primary key check (endpoint like 'https://%' and length(endpoint) <= 1000),
  user_id    uuid not null,
  p256dh     text not null check (length(p256dh) between 1 and 200),
  auth       text not null check (length(auth) between 1 and 100),
  creado_en  timestamptz not null default now()
);
create index if not exists suscripciones_admin_user_idx on suscripciones_admin (user_id, creado_en desc);
alter table suscripciones_admin enable row level security;
revoke all on table suscripciones_admin from public, anon, authenticated;
grant all on table suscripciones_admin to service_role;

alter table solicitudes_negocio add column if not exists aviso_enviado_en timestamptz;

-- ---------- 2. El administrador activa y quita sus avisos ----------
create or replace function guardar_suscripcion_admin(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not soy_administrador_plataforma() then raise exception 'Solo un administrador de la plataforma'; end if;
  if coalesce(p_endpoint, '') not like 'https://%' or length(p_endpoint) > 1000 or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = ''
     or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Suscripción no válida';
  end if;
  insert into suscripciones_admin (endpoint, user_id, p256dh, auth) values (p_endpoint, v_uid, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  delete from suscripciones_admin where user_id = v_uid and endpoint not in
    (select endpoint from suscripciones_admin where user_id = v_uid order by creado_en desc limit 5);   -- máximo 5 aparatos
end;
$$;

create or replace function borrar_suscripcion_admin(p_endpoint text) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not soy_administrador_plataforma() then raise exception 'No autorizado'; end if;
  delete from suscripciones_admin where endpoint = p_endpoint and user_id = auth.uid();
end;
$$;

-- ---------- 3. El servidor «reclama» el aviso de una solicitud (una sola vez, dentro de 10 minutos) ----------
create or replace function reclamar_aviso_solicitud(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare s solicitudes_negocio%rowtype;
begin
  select * into s from solicitudes_negocio where id = p_id for update;
  if not found or s.estado <> 'pendiente' or s.aviso_enviado_en is not null or s.creado_en < now() - interval '10 minutes' then return null; end if;
  update solicitudes_negocio set aviso_enviado_en = now() where id = p_id;
  return jsonb_build_object(
    'nombre_negocio', s.nombre_negocio, 'ciudad', s.ciudad, 'tipo', s.tipo, 'plan', s.plan,
    'suscripciones', coalesce((select jsonb_agg(jsonb_build_object('endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth)) from suscripciones_admin a), '[]'::jsonb));
end;
$$;

create or replace function retirar_suscripciones_admin(p_endpoints text[]) returns void
language sql security definer set search_path = public
as $$ delete from suscripciones_admin where endpoint = any(p_endpoints) $$;

-- ---------- 4. enviar_solicitud_negocio devuelve el id (se parchea la vigente, que ya trae los tipos de negocio nuevos) ----------
do $$
declare v text := pg_get_functiondef('enviar_solicitud_negocio(jsonb)'::regprocedure);
begin
  if position('''id'', v_id' in v) = 0 then
    v := replace(v, '''ok'', true, ''repetida'', false)', '''ok'', true, ''repetida'', false, ''id'', v_id)');
    if position('''id'', v_id' in v) = 0 then raise exception 'No se pudo actualizar enviar_solicitud_negocio'; end if;
    execute v;
  end if;
end $$;

-- ---------- 5. Permisos ----------
revoke all on function guardar_suscripcion_admin(text, text, text), borrar_suscripcion_admin(text) from public, anon;
grant execute on function guardar_suscripcion_admin(text, text, text), borrar_suscripcion_admin(text) to authenticated;
revoke all on function reclamar_aviso_solicitud(uuid), retirar_suscripciones_admin(text[]) from public, anon, authenticated;
grant execute on function reclamar_aviso_solicitud(uuid), retirar_suscripciones_admin(text[]) to service_role;
revoke all on function enviar_solicitud_negocio(jsonb) from public;
grant execute on function enviar_solicitud_negocio(jsonb) to anon, authenticated;

-- ---------- 6. Tabla global en la lista de verificar_aislamiento (se parchea la vigente) ----------
do $$
declare v text := pg_get_functiondef('verificar_aislamiento()'::regprocedure);
begin
  if position('suscripciones_admin' in v) = 0 then
    v := replace(v, '''solicitudes_negocio'', ', '''solicitudes_negocio'', ''suscripciones_admin'', ');
    if position('suscripciones_admin' in v) = 0 then raise exception 'No se pudo actualizar verificar_aislamiento'; end if;
    execute v;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ---------- VERIFICACIÓN: todas las filas deben decir ok = true ----------
select chequeo, ok from (
  select 1 as n, 'verificar_aislamiento: todo en orden' as chequeo, (select bool_and(ok) from verificar_aislamiento()) as ok
  union all select 2, 'La tabla de aparatos del administrador está cerrada (RLS y sin permisos para anónimos ni usuarios)',
         (select relrowsecurity from pg_class where relname = 'suscripciones_admin')
         and not exists (select 1 from information_schema.role_table_grants where table_name = 'suscripciones_admin' and grantee in ('anon', 'authenticated', 'PUBLIC'))
  union all select 3, 'Las 4 funciones del aviso existen',
         (select count(*) = 4 from pg_proc where pronamespace = 'public'::regnamespace
            and proname in ('guardar_suscripcion_admin', 'borrar_suscripcion_admin', 'reclamar_aviso_solicitud', 'retirar_suscripciones_admin'))
  union all select 4, 'La solicitud devuelve su id y conserva los tipos de negocio nuevos',
         pg_get_functiondef('enviar_solicitud_negocio(jsonb)'::regprocedure) like '%''id'', v_id%'
         and pg_get_functiondef('enviar_solicitud_negocio(jsonb)'::regprocedure) like '%veterinaria%'
) t order by n, chequeo;
