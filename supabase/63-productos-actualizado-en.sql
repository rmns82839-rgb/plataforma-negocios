-- 63 · Marca de «última modificación» en productos, para que la Caja baje solo lo que cambió (y no todo el catálogo cada 10 minutos).
-- No cambia ningún dato: agrega una columna, un índice y un disparador que la actualiza en cada alta o cambio. Idempotente.
alter table productos add column if not exists actualizado_en timestamptz not null default now();

create or replace function productos_marcar_actualizado() returns trigger
language plpgsql as $$
begin
  new.actualizado_en := clock_timestamp();
  return new;
end $$;

revoke all on function productos_marcar_actualizado() from public, anon, authenticated;     -- solo la usa el disparador

drop trigger if exists zzz_productos_actualizado_en on productos;
create trigger zzz_productos_actualizado_en before insert or update on productos
  for each row execute function productos_marcar_actualizado();

create index if not exists productos_neg_actualizado_idx on productos (negocio_id, actualizado_en);
notify pgrst, 'reload schema';

-- ---------- VERIFICACIÓN: las 3 filas deben decir ok = true ----------
select chequeo, ok from (
  select 1 as n, 'productos tiene la columna actualizado_en' as chequeo,
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'productos' and column_name = 'actualizado_en') as ok
  union all select 2, 'el disparador que la mantiene está puesto',
    exists (select 1 from pg_trigger where tgname = 'zzz_productos_actualizado_en' and not tgisinternal)
  union all select 3, 'verificar_aislamiento: todo en orden', (select bool_and(ok) from verificar_aislamiento())
) t order by n;
