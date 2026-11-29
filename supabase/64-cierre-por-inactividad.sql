-- 64 · El dueño elige a los cuántos minutos sin usar la app se cierra la sesión (antes eran 60 fijos). 0 = nunca se cierra sola.
-- No cambia ningún dato: agrega una columna con valor 60 por defecto (lo mismo que había). Idempotente.
alter table negocio_reglas add column if not exists cierre_inactividad_min integer not null default 60;
alter table negocio_reglas drop constraint if exists negocio_reglas_cierre_inactividad_chk;
alter table negocio_reglas add constraint negocio_reglas_cierre_inactividad_chk check (cierre_inactividad_min between 0 and 1440);
notify pgrst, 'reload schema';

-- ---------- VERIFICACIÓN: las 2 filas deben decir ok = true ----------
select chequeo, ok from (
  select 1 as n, 'negocio_reglas tiene cierre_inactividad_min' as chequeo,
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'negocio_reglas' and column_name = 'cierre_inactividad_min') as ok
  union all select 2, 'verificar_aislamiento: todo en orden', (select bool_and(ok) from verificar_aislamiento())
) t order by n;
