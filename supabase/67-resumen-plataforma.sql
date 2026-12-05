-- ============================================================
-- Plataforma multi-negocio — 67: resumen para el administrador (tiendas que se van uniendo)
-- Se corre DESPUÉS del 66. Solo agrega una función de lectura; no toca tablas.
--
-- resumen_plataforma(): solo el administrador de la plataforma. Devuelve cuántos negocios hay, cuántos están publicados,
-- cuántas solicitudes esperan revisión, cuántos cupos de la promo de lanzamiento se han usado y los últimos negocios que entraron.
-- ============================================================

create or replace function resumen_plataforma() returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not soy_administrador_plataforma() then raise exception 'Solo un administrador de la plataforma'; end if;
  return jsonb_build_object(
    'negocios',    (select count(*) from negocios),
    'publicados',  (select count(*) from negocios where publicada),
    'solicitudes_pendientes', (select count(*) from solicitudes_negocio where estado = 'pendiente'),
    'promo', (select jsonb_build_object('activa', pr.activa, 'cupos', pr.cupos, 'meses', pr.meses,
                       'usados', (select count(*) from negocios where promo_numero is not null))
                from promo_lanzamiento pr where pr.id),
    'ultimos', coalesce((select jsonb_agg(x order by x.creado_en desc) from (
                  select n.id, n.slug, n.plan, n.publicada, n.creado_en, n.gratis_hasta, n.promo_numero,
                         coalesce(c.nombre_comercial, n.slug) as nombre
                    from negocios n left join negocio_config c on c.negocio_id = n.id
                   order by n.creado_en desc limit 8) x), '[]'::jsonb));
end;
$$;

revoke all on function resumen_plataforma() from public, anon;
grant execute on function resumen_plataforma() to authenticated;

notify pgrst, 'reload schema';

-- ---------- VERIFICACIÓN: todas las filas deben decir ok = true ----------
select chequeo, ok from (
  select 1 as n, 'verificar_aislamiento: todo en orden' as chequeo, (select bool_and(ok) from verificar_aislamiento()) as ok
  union all select 2, 'resumen_plataforma existe y los anónimos no pueden ejecutarla',
         exists (select 1 from pg_proc where proname = 'resumen_plataforma' and pronamespace = 'public'::regnamespace)
         and not has_function_privilege('anon', 'resumen_plataforma()', 'execute')
) t order by n, chequeo;
