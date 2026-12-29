-- ============================================================
-- Plataforma multi-negocio — 71: tema visual de cada negocio
-- Se corre UNA vez en el SQL Editor de Supabase, DESPUÉS del 70. Aditivo e idempotente.
--
-- Cada negocio tiene un tema (neo, elegante, calido, taller, natural, artesanal, clasico).
-- Si el dueño no escoge ninguno (queda vacío), la tienda usa el que corresponde a su tipo de negocio.
-- ============================================================

alter table negocio_config add column if not exists tema text;
alter table negocio_config drop constraint if exists negocio_config_tema_check;
alter table negocio_config add constraint negocio_config_tema_check
  check (tema is null or tema in ('neo', 'clasico', 'elegante', 'calido', 'taller', 'natural', 'artesanal'));

-- Igual que la de siempre (11), pero ahora también entrega el tema
create or replace function negocio_publico(p_slug text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'slug', n.slug, 'tipo', n.tipo, 'tema', c.tema, 'vista_previa', not n.publicada,
    'nombre', c.nombre_comercial, 'eslogan', c.eslogan, 'logo', c.logo_path, 'icono', c.icono_path,
    'logo_auto', jsonb_build_object('inicial', upper(left(btrim(c.nombre_comercial), 1)), 'color', c.color_principal),
    'color_principal', c.color_principal, 'color_secundario', c.color_secundario, 'color_acento', c.color_acento,
    'nit', c.nit, 'razon_social', c.razon_social, 'direccion', c.direccion, 'ciudad', c.ciudad,
    'telefono', c.telefono, 'email', c.email, 'web', c.web, 'whatsapp', c.whatsapp,
    'instagram', c.instagram, 'facebook', c.facebook, 'tiktok', c.tiktok, 'horario', c.horario,
    'maps_url', c.maps_url, 'correo_datos', c.correo_datos,
    'domicilio_costo', r.domicilio_costo, 'envio_gratis_desde', r.envio_gratis_desde,
    'zona_domicilio', r.zona_domicilio, 'formas_pago_tienda', r.formas_pago_tienda,
    'domicilio_costo_ropa', r.domicilio_costo_ropa, 'envio_gratis_desde_ropa', r.envio_gratis_desde_ropa,
    'domicilio_modo', r.domicilio_modo, 'domicilio_km_incluidos', r.domicilio_km_incluidos,
    'domicilio_valor_km', r.domicilio_valor_km, 'domicilio_redondeo', r.domicilio_redondeo,
    'domicilio_radio_max_km', r.domicilio_radio_max_km,
    'modulos', coalesce((select jsonb_agg(m.modulo order by m.modulo) from negocio_modulos m
                          where m.negocio_id = n.id and m.activo), '[]'::jsonb))
    from negocios n
    join negocio_config c on c.negocio_id = n.id
    join negocio_reglas r on r.negocio_id = n.id
   where n.slug = lower(coalesce(p_slug, '')) and n.estado = 'activo'
     and (n.publicada or es_personal(n.id) or es_soporte(n.id))
$$;

revoke all on function negocio_publico(text) from public;
grant execute on function negocio_publico(text) to anon, authenticated;

-- Verificación: deben salir 2 filas en true
select 'columna tema' as pieza, exists (select 1 from information_schema.columns where table_name = 'negocio_config' and column_name = 'tema') as listo
union all select 'negocio_publico entrega el tema', pg_get_functiondef('negocio_publico(text)'::regprocedure) like '%''tema'', c.tema%';
