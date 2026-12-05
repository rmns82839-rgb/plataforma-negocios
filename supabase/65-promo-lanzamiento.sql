-- ============================================================
-- Plataforma multi-negocio — 65: promoción de lanzamiento «2 meses gratis a los primeros 100 negocios»
-- Se corre DESPUÉS del 64. Aditivo e idempotente: se puede volver a correr.
--
-- Cómo funciona
--   · promo_lanzamiento: UNA sola fila con la configuración (cupos, meses, si está activa, si se suma al precio de fundador).
--   · Al crearse un negocio con un plan de pago, un disparador le da: gratis_hasta = hoy + 2 meses y su número de cupo (1…100).
--     El conteo se hace con la fila de configuración bloqueada, así que dos registros a la vez nunca pasan de 100.
--   · Si «incluye_precio_fundador» = true, al terminar el regalo el negocio queda con su precio de fundador (el plan ya lo mantiene).
--   · mi_plan() y planes_publicos() informan el regalo y los cupos que quedan (el registro y el panel lo muestran).
--   · Los negocios que ya existen NO entran a la promo. Nadie, desde la app, puede darse ni quitarse la promo.
--
-- Cambiar la oferta sin tocar código (SQL Editor):
--   update promo_lanzamiento set cupos = 150;                 -- más cupos
--   update promo_lanzamiento set meses = 3;                   -- más meses (solo a los que entren después)
--   update promo_lanzamiento set activa = false;              -- cerrar la oferta
--   select quitar_promo_negocio('<id del negocio>');          -- libera el cupo (p. ej. un negocio de prueba o de un amigo)
-- ============================================================

-- ---------- 1. Configuración (cerrada: solo la leen las funciones) ----------
create table if not exists promo_lanzamiento (
  id                       boolean primary key default true check (id),     -- una sola fila
  activa                   boolean not null default true,
  cupos                    integer not null default 100 check (cupos between 0 and 100000),
  meses                    integer not null default 2   check (meses between 1 and 12),
  incluye_precio_fundador  boolean not null default true,
  creado_en                timestamptz not null default now()
);
insert into promo_lanzamiento (id) values (true) on conflict (id) do nothing;
alter table promo_lanzamiento enable row level security;
revoke all on table promo_lanzamiento from public, anon, authenticated;
grant all on table promo_lanzamiento to service_role;

-- ---------- 2. Columnas en el negocio ----------
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'negocios' and column_name = 'gratis_hasta') then
    alter table negocios add column gratis_hasta date;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'negocios' and column_name = 'promo_numero') then
    alter table negocios add column promo_numero integer check (promo_numero is null or promo_numero > 0);
  end if;
end $$;
create unique index if not exists negocios_promo_numero_uq on negocios (promo_numero) where promo_numero is not null;

-- ---------- 3. Al crear el negocio: si hay cupo, queda con su regalo ----------
create or replace function _promo_al_crear_negocio() returns trigger
language plpgsql security definer set search_path = public
as $$
declare pr promo_lanzamiento%rowtype; v_usados integer; v_precio numeric;
begin
  select * into pr from promo_lanzamiento where id for update;     -- bloquea la fila: los registros simultáneos hacen fila
  if not found or not pr.activa then return new; end if;
  select precio_mensual into v_precio from planes where clave = new.plan;
  if coalesce(v_precio, 0) <= 0 then return new; end if;           -- un plan gratis no gasta cupo
  select count(*) into v_usados from negocios where promo_numero is not null;
  if v_usados >= pr.cupos then return new; end if;
  new.promo_numero := coalesce((select max(promo_numero) from negocios), 0) + 1;
  new.gratis_hasta := (hoy_colombia() + make_interval(months => pr.meses))::date;
  if pr.incluye_precio_fundador and not coalesce(new.fundador, false) then
    new.fundador := true; new.fundador_desde := new.gratis_hasta;
  end if;
  return new;
end;
$$;
drop trigger if exists promo_al_crear_negocio on negocios;
create trigger promo_al_crear_negocio before insert on negocios for each row execute function _promo_al_crear_negocio();

-- ---------- 4. Liberar el cupo de un negocio (solo desde la consola) ----------
create or replace function quitar_promo_negocio(p_negocio_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then raise exception 'La promoción se cambia solo desde la consola de la plataforma'; end if;
  update negocios set gratis_hasta = null, promo_numero = null where id = p_negocio_id;
  if not found then raise exception 'Negocio no encontrado'; end if;
end;
$$;

-- ---------- 5. Cuántos cupos quedan (interna: la usan planes_publicos y mi_plan) ----------
create or replace function _promo_info() returns jsonb
language sql stable security definer set search_path = public
as $$
  select case when pr.activa then jsonb_build_object(
           'meses', pr.meses, 'cupos', pr.cupos, 'incluye_precio_fundador', pr.incluye_precio_fundador,
           'restantes', greatest(pr.cupos - (select count(*) from negocios where promo_numero is not null), 0)) end
    from promo_lanzamiento pr where pr.id
$$;

-- ---------- 6. Planes públicos: cada plan de pago trae el regalo vigente (mismo resultado + clave «promo») ----------
create or replace function planes_publicos() returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'clave', p.clave, 'nombre', p.nombre, 'descripcion', p.descripcion,
           'precio_mensual', p.precio_mensual, 'precio_fundador', p.precio_fundador, 'meses_fundador', p.meses_fundador,
           'max_productos', p.max_productos,
           'promo', case when p.precio_mensual > 0 then _promo_info() end,
           'modulos', coalesce((select jsonb_agg(m.nombre order by m.nombre)
                                  from plan_modulos pm join modulos m on m.clave = pm.modulo
                                 where pm.plan = p.clave), '[]'::jsonb)) order by p.orden), '[]'::jsonb)
    from planes p where p.activo
$$;

-- ---------- 7. Mi plan: suma el regalo. Corrige además «sin fecha de fin» (meses_fundador = 0 mantiene el precio de fundador) ----------
create or replace function mi_plan(p_negocio_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare n negocios%rowtype; p planes%rowtype; v_fin date; v_gratis boolean; v_fund boolean; v_despues numeric;
begin
  if not (es_dueno(p_negocio_id) or es_soporte(p_negocio_id)) then raise exception 'No autorizado'; end if;
  select * into n from negocios where id = p_negocio_id;
  select * into p from planes where clave = n.plan;
  v_gratis := n.gratis_hasta is not null and hoy_colombia() < n.gratis_hasta;
  if n.fundador and p.precio_fundador is not null then
    if p.meses_fundador = 0 then v_fund := true;                                   -- se mantiene mientras siga con nosotros
    elsif n.fundador_desde is not null then
      v_fin := (n.fundador_desde + make_interval(months => p.meses_fundador))::date;
      v_fund := hoy_colombia() < v_fin;
    end if;
  end if;
  v_despues := case when coalesce(v_fund, false) then p.precio_fundador else p.precio_mensual end;
  return jsonb_build_object(
    'plan', p.clave, 'nombre', p.nombre, 'publicada', n.publicada,
    'precio_mensual', p.precio_mensual,
    'precio_vigente', case when v_gratis then 0 else v_despues end,
    'precio_despues', v_despues,
    'es_fundador', coalesce(v_fund, false),
    'fundador_hasta', v_fin,
    'gratis_hasta', case when v_gratis then n.gratis_hasta end,
    'promo_numero', n.promo_numero,
    'max_productos', coalesce(n.max_productos_override, p.max_productos),
    'productos_activos', (select count(*) from productos where negocio_id = p_negocio_id and activo),
    'max_calculos_km_mes', p.max_calculos_km_mes,
    'calculos_km_mes', coalesce((select cantidad from uso_mensual where negocio_id = p_negocio_id
                                   and mes = date_trunc('month', hoy_colombia())::date and concepto = 'calculo_km'), 0),
    'modulos', coalesce((select jsonb_agg(jsonb_build_object('modulo', nm.modulo, 'nombre', mo.nombre, 'origen', nm.origen) order by nm.modulo)
                           from negocio_modulos nm join modulos mo on mo.clave = nm.modulo
                          where nm.negocio_id = p_negocio_id and nm.activo), '[]'::jsonb));
end;
$$;

-- ---------- 8. Permisos ----------
revoke all on function _promo_al_crear_negocio(), quitar_promo_negocio(uuid), _promo_info() from public, anon, authenticated;
grant execute on function quitar_promo_negocio(uuid) to service_role;
revoke all on function planes_publicos() from public;
grant execute on function planes_publicos() to anon, authenticated;
revoke all on function mi_plan(uuid) from public, anon;
grant execute on function mi_plan(uuid) to authenticated;

-- ---------- 9. Tabla global en la lista de verificar_aislamiento (se parchea la vigente) ----------
do $$
declare v text := pg_get_functiondef('verificar_aislamiento()'::regprocedure);
begin
  if position('promo_lanzamiento' in v) = 0 then
    v := replace(v, '''solicitudes_negocio'', ''directorio_externo''', '''solicitudes_negocio'', ''promo_lanzamiento'', ''directorio_externo''');
    if position('promo_lanzamiento' in v) = 0 then raise exception 'No se pudo actualizar verificar_aislamiento'; end if;
    execute v;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ---------- VERIFICACIÓN: todas las filas deben decir ok = true ----------
select chequeo, ok from (
  select 1 as n, 'verificar_aislamiento: todo en orden' as chequeo, (select bool_and(ok) from verificar_aislamiento()) as ok
  union all select 2, 'La configuración de la promo existe y es de una sola fila',
         (select count(*) = 1 from promo_lanzamiento)
  union all select 3, 'La tabla de la promo está cerrada (RLS y sin permisos para anónimos ni usuarios)',
         (select relrowsecurity from pg_class where relname = 'promo_lanzamiento')
         and not exists (select 1 from information_schema.role_table_grants where table_name = 'promo_lanzamiento' and grantee in ('anon', 'authenticated', 'PUBLIC'))
  union all select 4, 'El negocio tiene gratis_hasta y promo_numero',
         (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'negocios' and column_name in ('gratis_hasta', 'promo_numero'))
  union all select 5, 'El disparador de la promo está puesto',
         exists (select 1 from pg_trigger where tgname = 'promo_al_crear_negocio' and not tgisinternal)
  union all select 6, 'Los planes públicos informan la promo',
         pg_get_functiondef('planes_publicos()'::regprocedure) like '%_promo_info%'
) t order by n, chequeo;
