-- ============================================================
-- Plataforma multi-negocio — 70: reversas con historial, solo el dueño, y descuento a la deuda
-- Se corre UNA vez en el SQL Editor de Supabase (proyecto plataforma-negocios-pruebas), DESPUÉS del 69.
-- Aditivo e idempotente: es seguro repetirlo. No borra datos.
--
--   · Reversar o anular una venta: SOLO el dueño del negocio (la app le pide usuario y contraseña).
--   · Nada se borra del historial: cada reversa queda en la tabla «reversas» con fecha, hora y quién.
--       - Reversa de una venta a fiado: la deuda SIGUE contando mientras la reversa está «en proceso».
--         Se quita cuando la venta se cobra de nuevo en la Caja, o cuando el dueño la cierra a mano.
--       - Se puede «deshacer» una reversa: la venta vuelve a como estaba.
--   · Descuento a la deuda de un cliente (solo el dueño): baja lo que debe SIN contar como plata cobrada.
--       Queda en la tabla «descuentos_fiado» con quién, cuándo y para qué.
-- ============================================================

-- ---------- 1) Historial de reversas ----------
create table if not exists reversas (
  id              uuid not null default gen_random_uuid(),
  negocio_id      uuid not null references negocios(id),
  venta_id        uuid not null,
  tipo            text not null default 'reversa' check (tipo in ('reversa', 'anulacion')),
  estado          text not null check (estado in ('en_proceso', 'cerrada', 'deshecha')),
  cliente_id      uuid,
  numero          bigint,
  total           numeric,
  metodo          text,
  deuda           numeric not null default 0,                -- deuda que dejó la venta (suma de sus cargos)
  cargos          jsonb not null default '[]'::jsonb,        -- copia de esos cargos, para poder devolverlos
  motivo          text,
  creada_en       timestamptz not null default now(),
  creada_por      text,
  cerrada_en      timestamptz,
  cerrada_por     text,
  nueva_venta_id  uuid,
  deshecha_en     timestamptz,
  deshecha_por    text,
  primary key (negocio_id, id),
  foreign key (negocio_id, venta_id)       references ventas (negocio_id, id),
  foreign key (negocio_id, cliente_id)     references clientes (negocio_id, id),
  foreign key (negocio_id, nueva_venta_id) references ventas (negocio_id, id)
);
create index if not exists reversas_neg_cliente_idx on reversas (negocio_id, cliente_id, creada_en desc);
create index if not exists reversas_neg_venta_idx on reversas (negocio_id, venta_id);
create index if not exists reversas_neg_proceso_idx on reversas (negocio_id, creada_en desc) where estado = 'en_proceso';

-- ---------- 2) Historial de descuentos a la deuda ----------
create table if not exists descuentos_fiado (
  id          uuid not null default gen_random_uuid(),
  negocio_id  uuid not null references negocios(id),
  cliente_id  uuid not null,
  monto       numeric not null check (monto > 0),
  nota        text,
  detalle     jsonb not null default '[]'::jsonb,            -- [{cargo_id, antes, despues}]
  creada_en   timestamptz not null default now(),
  creada_por  text,
  primary key (negocio_id, id),
  foreign key (negocio_id, cliente_id) references clientes (negocio_id, id)
);
create index if not exists descuentos_neg_cliente_idx on descuentos_fiado (negocio_id, cliente_id, creada_en desc);

-- Las lee el personal del negocio; solo se escriben desde las funciones de abajo
select _aplicar_politicas('reversas',         'p', null, null, null);
select _aplicar_politicas('descuentos_fiado', 'p', null, null, null);
select _triggers_tabla('reversas');
select _triggers_tabla('descuentos_fiado');
revoke all on reversas, descuentos_fiado from anon;

-- ---------- 3) Reversar una venta: solo el dueño, y la deuda NO se borra ----------
create or replace function reversar_venta(p_negocio_id uuid, p_venta_id uuid, p_motivo text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v ventas%rowtype;
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_quien text := coalesce(v_claims->>'email', 'dueño');
  v_items jsonb; v_ropa boolean;
  v_cargos jsonb; v_deuda numeric; v_reversa uuid;
begin
  if not es_personal(p_negocio_id) then raise exception 'No autorizado'; end if;
  if not es_dueno(p_negocio_id) then raise exception 'Solo el dueño puede reversar ventas. Escribe el usuario y la contraseña del dueño.'; end if;
  perform exigir_modulo(p_negocio_id, 'caja');

  select * into v from ventas where negocio_id = p_negocio_id and id = p_venta_id for update;
  if not found then raise exception 'Venta no encontrada'; end if;
  if v.anulada then raise exception 'Esa venta ya estaba anulada o reversada'; end if;

  select exists (select 1 from venta_items where negocio_id = p_negocio_id and venta_id = p_venta_id and prenda_variante_id is not null) into v_ropa;
  select coalesce(jsonb_agg(jsonb_build_object('producto_id', producto_id, 'nombre', nombre, 'cantidad', cantidad,
                                               'descuento', coalesce(descuento_linea, 0), 'promo', promo) order by id), '[]'::jsonb)
    into v_items from venta_items where negocio_id = p_negocio_id and venta_id = p_venta_id;

  -- inventario y pedidos: igual que antes
  update productos p set stock = p.stock + x.cant
  from (
    select producto_id, sum(cant) as cant from (
      select vi.producto_id, vi.cantidad as cant
        from venta_items vi join productos pr on pr.negocio_id = vi.negocio_id and pr.id = vi.producto_id
       where vi.negocio_id = p_negocio_id and vi.venta_id = p_venta_id and not pr.es_kit
      union all
      select producto_id, cantidad from venta_consumos where negocio_id = p_negocio_id and venta_id = p_venta_id
    ) u group by producto_id
  ) x
  where p.negocio_id = p_negocio_id and p.id = x.producto_id;

  update prenda_variantes pv set stock = pv.stock + round(x.cant)::int
  from (select prenda_variante_id, sum(cantidad) as cant from venta_items
         where negocio_id = p_negocio_id and venta_id = p_venta_id and prenda_variante_id is not null group by prenda_variante_id) x
  where pv.negocio_id = p_negocio_id and pv.id = x.prenda_variante_id;

  update pedidos_ropa set estado = 'cancelado' where negocio_id = p_negocio_id and venta_id = p_venta_id;

  -- la deuda NO se borra: se guarda una copia y sigue contando hasta que la reversa se cierre
  select coalesce(jsonb_agg(to_jsonb(m) order by m.fecha, m.id), '[]'::jsonb), coalesce(sum(m.monto), 0)
    into v_cargos, v_deuda
    from fiado_movimientos m where m.negocio_id = p_negocio_id and m.venta_id = p_venta_id and m.tipo = 'cargo';

  update ventas
     set anulada = true, anulada_en = now(), reversada = true,
         motivo_anulacion = 'Reversada a la caja' || coalesce(': ' || nullif(btrim(p_motivo), ''), ''),
         anulada_por = v_quien,
         dom_estado = case when domicilio then 'cancelado' end
   where negocio_id = p_negocio_id and id = p_venta_id;

  insert into reversas (negocio_id, venta_id, tipo, estado, cliente_id, numero, total, metodo, deuda, cargos, motivo, creada_por, cerrada_en, cerrada_por)
  values (p_negocio_id, p_venta_id, 'reversa', case when v_deuda > 0 then 'en_proceso' else 'cerrada' end,
          v.cliente_id, v.numero, v.total, v.metodo, v_deuda, v_cargos, nullif(btrim(p_motivo), ''), v_quien,
          case when v_deuda > 0 then null else now() end, case when v_deuda > 0 then null else v_quien end)
  returning id into v_reversa;

  return jsonb_build_object('numero', v.numero, 'total', v.total, 'items', v_items, 'cliente_id', v.cliente_id, 'nota', v.nota,
                            'descuento', v.descuento, 'ropa', v_ropa, 'domicilio', v.domicilio, 'dom_direccion', v.dom_direccion,
                            'dom_telefono', v.dom_telefono, 'reversa_id', v_reversa, 'deuda', v_deuda);
end;
$$;

-- ---------- 4) Anular una venta (solo el dueño, como antes): ahora queda en el historial ----------
create or replace function anular_venta(p_negocio_id uuid, p_venta_id uuid, p_motivo text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v ventas%rowtype;
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_quien text := coalesce(v_claims->>'email', 'dueño');
  v_cargos jsonb; v_deuda numeric;
begin
  if not es_dueno(p_negocio_id) then
    raise exception 'Solo el dueño puede anular ventas';
  end if;
  perform exigir_modulo(p_negocio_id, 'caja');
  if p_motivo is null or length(trim(p_motivo)) < 3 then
    raise exception 'Escribe el motivo de la anulación';
  end if;

  select * into v from ventas where negocio_id = p_negocio_id and id = p_venta_id for update;
  if not found then raise exception 'Venta no encontrada'; end if;
  if v.anulada then raise exception 'Esa venta ya estaba anulada'; end if;

  update productos p set stock = p.stock + x.cant
  from (
    select producto_id, sum(cant) as cant from (
      select vi.producto_id, vi.cantidad as cant
        from venta_items vi join productos pr on pr.negocio_id = vi.negocio_id and pr.id = vi.producto_id
       where vi.negocio_id = p_negocio_id and vi.venta_id = p_venta_id and not pr.es_kit
      union all
      select producto_id, cantidad from venta_consumos where negocio_id = p_negocio_id and venta_id = p_venta_id
    ) u group by producto_id
  ) x
  where p.negocio_id = p_negocio_id and p.id = x.producto_id;

  update prenda_variantes pv set stock = pv.stock + round(x.cant)::int
  from (select prenda_variante_id, sum(cantidad) as cant from venta_items
         where negocio_id = p_negocio_id and venta_id = p_venta_id and prenda_variante_id is not null
         group by prenda_variante_id) x
  where pv.negocio_id = p_negocio_id and pv.id = x.prenda_variante_id;

  update pedidos_ropa set estado = 'cancelado' where negocio_id = p_negocio_id and venta_id = p_venta_id;

  select coalesce(jsonb_agg(to_jsonb(m) order by m.fecha, m.id), '[]'::jsonb), coalesce(sum(m.monto), 0)
    into v_cargos, v_deuda
    from fiado_movimientos m where m.negocio_id = p_negocio_id and m.venta_id = p_venta_id and m.tipo = 'cargo';
  delete from fiado_movimientos where negocio_id = p_negocio_id and venta_id = p_venta_id and tipo = 'cargo';

  update ventas
     set anulada = true, anulada_en = now(), motivo_anulacion = trim(p_motivo),
         anulada_por = v_quien,
         dom_estado = case when domicilio then 'cancelado' end
   where negocio_id = p_negocio_id and id = p_venta_id;

  insert into reversas (negocio_id, venta_id, tipo, estado, cliente_id, numero, total, metodo, deuda, cargos, motivo, creada_por, cerrada_en, cerrada_por)
  values (p_negocio_id, p_venta_id, 'anulacion', 'cerrada', v.cliente_id, v.numero, v.total, v.metodo, v_deuda, v_cargos, trim(p_motivo), v_quien, now(), v_quien);
end;
$$;

-- ---------- 5) Cerrar una reversa: se quita la deuda vieja ----------
-- El dueño puede cerrarla cuando quiera. Quien cobra en la Caja solo puede cerrarla indicando la venta nueva
-- que la reemplaza (mismo cliente, hecha por él después de la reversa).
create or replace function cerrar_reversa(p_negocio_id uuid, p_reversa_id uuid, p_nueva_venta uuid default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r reversas%rowtype; n ventas%rowtype;
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_quien text := coalesce(v_claims->>'email', 'personal');
begin
  if not es_personal(p_negocio_id) then raise exception 'No autorizado'; end if;

  select * into r from reversas where negocio_id = p_negocio_id and id = p_reversa_id for update;
  if not found then raise exception 'Reversa no encontrada'; end if;
  if r.estado <> 'en_proceso' then raise exception 'Esa reversa ya estaba %', replace(r.estado, '_', ' '); end if;

  if not es_dueno(p_negocio_id) then
    if p_nueva_venta is null then raise exception 'Solo el dueño puede cerrar una reversa sin volver a cobrarla'; end if;
    select * into n from ventas where negocio_id = p_negocio_id and id = p_nueva_venta;
    if not found or n.anulada or n.creada_por is distinct from auth.uid()
       or n.fecha < r.creada_en or n.cliente_id is distinct from r.cliente_id then
      raise exception 'Esa venta no corresponde a la reversa';
    end if;
  end if;

  delete from fiado_movimientos
   where negocio_id = p_negocio_id and tipo = 'cargo' and id in (select (c->>'id')::uuid from jsonb_array_elements(r.cargos) c);

  update reversas set estado = 'cerrada', cerrada_en = now(), cerrada_por = v_quien, nueva_venta_id = p_nueva_venta
   where negocio_id = p_negocio_id and id = p_reversa_id;

  return jsonb_build_object('ok', true, 'deuda', r.deuda);
end;
$$;

-- ---------- 6) Deshacer una reversa (solo el dueño): la venta vuelve a como estaba ----------
create or replace function deshacer_reversa(p_negocio_id uuid, p_reversa_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r reversas%rowtype; v ventas%rowtype; f record;
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_quien text := coalesce(v_claims->>'email', 'dueño');
begin
  if not es_personal(p_negocio_id) then raise exception 'No autorizado'; end if;
  if not es_dueno(p_negocio_id) then raise exception 'Solo el dueño puede deshacer una reversa. Escribe el usuario y la contraseña del dueño.'; end if;

  select * into r from reversas where negocio_id = p_negocio_id and id = p_reversa_id for update;
  if not found then raise exception 'Reversa no encontrada'; end if;
  if r.tipo <> 'reversa' then raise exception 'Una venta anulada no se puede deshacer'; end if;
  if r.estado = 'deshecha' then raise exception 'Esa reversa ya estaba deshecha'; end if;

  select * into v from ventas where negocio_id = p_negocio_id and id = r.venta_id for update;
  if not v.anulada or not v.reversada then raise exception 'Esa venta ya no está reversada'; end if;
  if v.domicilio then raise exception 'Era un domicilio: no se puede deshacer. Vuelve a registrarlo.'; end if;
  if exists (select 1 from venta_items where negocio_id = p_negocio_id and venta_id = r.venta_id and prenda_variante_id is not null) then
    raise exception 'Era una venta de ropa: no se puede deshacer. Vuelve a registrarla desde Ropa.';
  end if;
  if r.estado = 'cerrada' and r.nueva_venta_id is not null
     and exists (select 1 from ventas where negocio_id = p_negocio_id and id = r.nueva_venta_id and not anulada) then
    raise exception 'Esa venta ya se volvió a cobrar en otra factura. Reversa o anula esa primero.';
  end if;

  -- el stock tiene que alcanzar para volver a descontarlo
  select p.nombre, p.stock, x.cant into f
  from (
    select producto_id, sum(cant) as cant from (
      select vi.producto_id, vi.cantidad as cant
        from venta_items vi join productos pr on pr.negocio_id = vi.negocio_id and pr.id = vi.producto_id
       where vi.negocio_id = p_negocio_id and vi.venta_id = r.venta_id and not pr.es_kit
      union all
      select producto_id, cantidad from venta_consumos where negocio_id = p_negocio_id and venta_id = r.venta_id
    ) u group by producto_id
  ) x join productos p on p.negocio_id = p_negocio_id and p.id = x.producto_id
  where p.stock < x.cant
  limit 1;
  if found then
    raise exception 'No hay stock para deshacerla: de % quedan % y se necesitan %', f.nombre, f.stock, f.cant;
  end if;

  update productos p set stock = p.stock - x.cant
  from (
    select producto_id, sum(cant) as cant from (
      select vi.producto_id, vi.cantidad as cant
        from venta_items vi join productos pr on pr.negocio_id = vi.negocio_id and pr.id = vi.producto_id
       where vi.negocio_id = p_negocio_id and vi.venta_id = r.venta_id and not pr.es_kit
      union all
      select producto_id, cantidad from venta_consumos where negocio_id = p_negocio_id and venta_id = r.venta_id
    ) u group by producto_id
  ) x
  where p.negocio_id = p_negocio_id and p.id = x.producto_id;

  -- si la deuda ya se había quitado, se devuelve tal como estaba
  if r.estado = 'cerrada' and r.deuda > 0 then
    insert into fiado_movimientos
      select * from jsonb_populate_recordset(null::fiado_movimientos, r.cargos)
    on conflict (negocio_id, id) do nothing;
  end if;

  update ventas
     set anulada = false, anulada_en = null, anulada_por = null, motivo_anulacion = null, reversada = false
   where negocio_id = p_negocio_id and id = r.venta_id;

  update reversas set estado = 'deshecha', deshecha_en = now(), deshecha_por = v_quien
   where negocio_id = p_negocio_id and id = p_reversa_id;

  return jsonb_build_object('ok', true, 'numero', r.numero);
end;
$$;

-- ---------- 7) Descuento a la deuda de un cliente (solo el dueño) ----------
-- Baja lo que debe empezando por las facturas más viejas. NO es un abono: no cuenta como plata cobrada
-- en los reportes ni en el cierre de caja. Queda en «descuentos_fiado».
create or replace function registrar_descuento(p_negocio_id uuid, p_cliente_id uuid, p_monto numeric, p_nota text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_quien text := coalesce(v_claims->>'email', 'dueño');
  v_monto numeric := round(p_monto);
  v_saldo numeric; v_resta numeric; v_toma numeric;
  v_detalle jsonb := '[]'::jsonb;
  f record;
begin
  if not es_dueno(p_negocio_id) then raise exception 'Solo el dueño puede dar descuentos a una deuda. Escribe el usuario y la contraseña del dueño.'; end if;
  if v_monto is null or v_monto <= 0 then raise exception 'El descuento debe ser mayor que cero'; end if;

  perform 1 from clientes where negocio_id = p_negocio_id and id = p_cliente_id for update;
  if not found then raise exception 'Cliente no encontrado'; end if;

  select coalesce(sum(case tipo when 'cargo' then monto else -monto end), 0) into v_saldo
    from fiado_movimientos where negocio_id = p_negocio_id and cliente_id = p_cliente_id;
  if v_saldo <= 0 then raise exception 'Ese cliente no tiene deuda'; end if;
  if v_monto > v_saldo then raise exception 'El descuento (%) es mayor que la deuda (%)', v_monto, v_saldo; end if;

  v_resta := v_monto;
  for f in
    select p.cargo_id, p.pendiente, m.monto
      from fiado_pendiente p join fiado_movimientos m on m.negocio_id = p.negocio_id and m.id = p.cargo_id
     where p.negocio_id = p_negocio_id and p.cliente_id = p_cliente_id
     order by p.fecha, p.cargo_id
  loop
    exit when v_resta <= 0;
    v_toma := least(f.pendiente, v_resta);
    if f.monto - v_toma <= 0 then
      delete from fiado_movimientos where negocio_id = p_negocio_id and id = f.cargo_id;
    else
      update fiado_movimientos set monto = monto - v_toma where negocio_id = p_negocio_id and id = f.cargo_id;
    end if;
    v_detalle := v_detalle || jsonb_build_object('cargo_id', f.cargo_id, 'antes', f.monto, 'despues', f.monto - v_toma);
    v_resta := v_resta - v_toma;
  end loop;
  if v_resta > 0 then raise exception 'No se pudo aplicar todo el descuento. No se cambió nada.'; end if;

  insert into descuentos_fiado (negocio_id, cliente_id, monto, nota, detalle, creada_por)
  values (p_negocio_id, p_cliente_id, v_monto, nullif(btrim(coalesce(p_nota, '')), ''), v_detalle, v_quien);

  return jsonb_build_object('ok', true, 'monto', v_monto, 'saldo', v_saldo - v_monto);
end;
$$;

-- ---------- Permisos ----------
revoke all on function reversar_venta(uuid, uuid, text), anular_venta(uuid, uuid, text), cerrar_reversa(uuid, uuid, uuid),
  deshacer_reversa(uuid, uuid), registrar_descuento(uuid, uuid, numeric, text) from public, anon;
grant execute on function reversar_venta(uuid, uuid, text), anular_venta(uuid, uuid, text), cerrar_reversa(uuid, uuid, uuid),
  deshacer_reversa(uuid, uuid), registrar_descuento(uuid, uuid, numeric, text) to authenticated;

-- ---------- Verificación: deben salir 6 filas en true ----------
select 'tabla reversas' as pieza, to_regclass('public.reversas') is not null as listo
union all select 'tabla descuentos_fiado', to_regclass('public.descuentos_fiado') is not null
union all select 'reversar_venta', has_function_privilege('authenticated', 'reversar_venta(uuid, uuid, text)', 'execute') and not has_function_privilege('anon', 'reversar_venta(uuid, uuid, text)', 'execute')
union all select 'cerrar_reversa', has_function_privilege('authenticated', 'cerrar_reversa(uuid, uuid, uuid)', 'execute') and not has_function_privilege('anon', 'cerrar_reversa(uuid, uuid, uuid)', 'execute')
union all select 'deshacer_reversa', has_function_privilege('authenticated', 'deshacer_reversa(uuid, uuid)', 'execute') and not has_function_privilege('anon', 'deshacer_reversa(uuid, uuid)', 'execute')
union all select 'registrar_descuento', has_function_privilege('authenticated', 'registrar_descuento(uuid, uuid, numeric, text)', 'execute') and not has_function_privilege('anon', 'registrar_descuento(uuid, uuid, numeric, text)', 'execute');
