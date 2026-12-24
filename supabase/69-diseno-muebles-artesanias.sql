-- ============================================================
-- Plataforma multi-negocio — 69: tres tipos de negocio nuevos
--   · diseno      Diseño gráfico e imprenta: tarjetas, volantes, pendones, sellos…
--                 módulos: productos + servicios (precio por unidad y por cantidad) + encargos (fecha de entrega y anticipo)
--   · muebles     Muebles y colchones: camas, comedores, mesas, sofás…
--                 módulos: productos + encargos (a medida, con anticipo) + garantias
--   · artesanias  Artesanías: mochilas, mantas y chinchorros wayuu, tejidos…
--                 módulos: productos + encargos (piezas por encargo)
-- Se corre DESPUÉS del 68. Aditivo e idempotente. No cambia ningún negocio existente.
-- ============================================================

-- ---------- 1. Los tipos nuevos se aceptan en negocios, solicitudes y directorio externo ----------
do $$
declare r record;
begin
  for r in select c.conrelid::regclass t, c.conname from pg_constraint c
            where c.contype = 'c' and c.conrelid in ('negocios'::regclass, 'solicitudes_negocio'::regclass, 'directorio_externo'::regclass)
              and pg_get_constraintdef(c.oid) like '%''panaderia''%' and pg_get_constraintdef(c.oid) like '%tipo%' loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
end $$;
alter table negocios            drop constraint if exists negocios_tipo_check;
alter table solicitudes_negocio drop constraint if exists solicitudes_negocio_tipo_check;
alter table directorio_externo  drop constraint if exists directorio_externo_tipo_check;
alter table negocios            add constraint negocios_tipo_check            check (tipo in ('tienda','ropa','repuestos','mixto','tecnologia','ferreteria','miscelanea','papeleria','veterinaria','panaderia','diseno','muebles','artesanias'));
alter table solicitudes_negocio add constraint solicitudes_negocio_tipo_check check (tipo in ('tienda','ropa','repuestos','mixto','tecnologia','ferreteria','miscelanea','papeleria','veterinaria','panaderia','diseno','muebles','artesanias'));
alter table directorio_externo  add constraint directorio_externo_tipo_check  check (tipo in ('tienda','ropa','repuestos','mixto','tecnologia','ferreteria','miscelanea','papeleria','veterinaria','panaderia','diseno','muebles','artesanias'));

-- La solicitud de negocio acepta los tipos nuevos (se parchea la función vigente)
do $$
declare v text := pg_get_functiondef('enviar_solicitud_negocio(jsonb)'::regprocedure);
begin
  if position('artesanias' in v) = 0 then
    v := replace(v, '''panaderia''', '''panaderia'', ''diseno'', ''muebles'', ''artesanias''');
    if position('artesanias' in v) = 0 then raise exception 'No se pudo actualizar enviar_solicitud_negocio'; end if;
    execute v;
  end if;
end $$;

-- ---------- 2. Cada tipo trae sus módulos de fábrica ----------
create or replace function _plantilla_modulos(p_tipo text) returns text[]
language sql immutable as $$
  select case p_tipo
    when 'tienda'      then array['productos']
    when 'ropa'        then array['ropa']
    when 'repuestos'   then array['productos','repuestos','referencias']
    when 'mixto'       then array['productos','ropa']
    when 'tecnologia'  then array['productos','repuestos','referencias','garantias']
    when 'ferreteria'  then array['productos','repuestos','referencias']
    when 'miscelanea'  then array['productos']
    when 'papeleria'   then array['productos','servicios','listas_utiles']
    when 'veterinaria' then array['productos','agenda']
    when 'panaderia'   then array['productos','encargos']
    when 'diseno'      then array['productos','servicios','encargos']
    when 'muebles'     then array['productos','encargos','garantias']
    when 'artesanias'  then array['productos','encargos']
  end
$$;
revoke all on function _plantilla_modulos(text) from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ---------- VERIFICACIÓN: las 5 filas deben decir ok = true ----------
select chequeo, ok from (
  select 1 as n, 'verificar_aislamiento: todo en orden' as chequeo, (select bool_and(ok) from verificar_aislamiento()) as ok
  union all select 2, 'negocios acepta los 3 tipos nuevos', (select pg_get_constraintdef(oid) like '%diseno%' and pg_get_constraintdef(oid) like '%muebles%' and pg_get_constraintdef(oid) like '%artesanias%' from pg_constraint where conname = 'negocios_tipo_check')
  union all select 3, 'solicitudes acepta los 3 tipos nuevos', (select pg_get_constraintdef(oid) like '%artesanias%' from pg_constraint where conname = 'solicitudes_negocio_tipo_check')
  union all select 4, 'los 13 tipos tienen módulos base', (select bool_and(_plantilla_modulos(t) is not null) from unnest(array['tienda','ropa','repuestos','mixto','tecnologia','ferreteria','miscelanea','papeleria','veterinaria','panaderia','diseno','muebles','artesanias']) t)
  union all select 5, 'la solicitud acepta los tipos nuevos', position('artesanias' in pg_get_functiondef('enviar_solicitud_negocio(jsonb)'::regprocedure)) > 0
) q order by n;
