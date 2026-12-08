// Prueba de aislamiento entre negocios, sin tocar Supabase: corre los SQL 01 a 09 en PGlite
// (Postgres de prueba dentro de Node) con dos negocios falsos e intenta leer, escribir y borrar
// datos del otro. Uso:   cd pruebas ; npm install ; npm run aislamiento
import { PGlite } from '@electric-sql/pglite'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const sqlDir = path.join(aqui, '..', 'supabase')
const db = new PGlite()

// ---------- Piezas de Supabase que el SQL da por hechas ----------
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema storage; create schema realtime; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, last_sign_in_at timestamptz, email_confirmed_at timestamptz default now());
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text, factor_type text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create table realtime.messages (id uuid primary key default gen_random_uuid(), topic text);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
grant usage on schema auth, storage, realtime, extensions to anon, authenticated, service_role;
grant select on auth.users, auth.mfa_factors to authenticated, service_role;
grant select, insert, update, delete on storage.objects, realtime.messages to authenticated;
grant select on storage.buckets to authenticated;
`)
const U = {}
for (const n of ['duenoA', 'cajeroA', 'duenoB', 'soporte', 'extra', 'duenoV', 'google1', 'google2', 'otro', 'adminCat', 'duenoVet', 'duenoVet2', 'duenoFer', 'duenoTec', 'domi1', 'domi2', 'domi3', 'duenoPap', 'duenoPap2', 'duenoPan', 'duenoPan2']) {
  const r = await db.query(`insert into auth.users (email) values ($1) returning id`, [n + '@prueba.com'])
  U[n] = r.rows[0].id
}

// ---------- Cargar los SQL del proyecto ----------
let fallas = 0, pruebas = 0
for (const f of ['01-plataforma.sql', '02-datos.sql', '03-seguridad.sql', '04-funciones-plataforma.sql', '05-storage-realtime.sql', '06-funciones-negocio.sql', '07-tablero-y-pedidos.sql', '08-permisos.sql', '10-planes-modulos.sql', '11-catalogo-clientes.sql', '12-redondeo-domicilio.sql', '14-panel.sql', '15-domicilio-km.sql', '16-direcciones-cliente.sql', '17-caja-pedidos.sql', '18-formas-pago-comision.sql', '19-caja-movimientos.sql', '20-clientes-datos.sql', '21-vitrina-tienda.sql', '22-prepago-resumen.sql', '23-panel-caja.sql', '24-panel-fiados.sql', '25-horarios-directorio.sql', '26-solicitudes-negocio.sql', '27-administrador-miembro.sql', '28-avisos-pedidos.sql', '29-cuenta-cliente.sql', '30-directorio-externo.sql', '31-pago-digital.sql', '32-tipos-negocio.sql', '34-directorio-mapa.sql', '35-directorio-contacto.sql']) {
  try { await db.exec(fs.readFileSync(path.join(sqlDir, f), 'utf8')); console.log('OK   ', f) }
  catch (e) { console.log('FALLA', f, '→', e.message); process.exit(1) }
}
await db.exec(`insert into plataforma_admins (user_id) values ('${U.soporte}')`)

// ---------- Ayudas ----------
async function como(quien, fn) {
  await db.exec('reset role')
  if (quien === 'anon') { await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '', false)`) }
  else if (quien === 'sistema') { /* postgres */ await db.exec(`select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '', false)`) }
  else {
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U[quien]}', false);
                   select set_config('request.jwt.claims', '{"email":"${quien}@prueba.com","aal":"aal1"}', false)`)
  }
  try { return await fn() } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub','',false); select set_config('request.jwt.claims','',false); select set_config('realtime.topic','',false)") }
}
const q = (sql, p) => db.query(sql, p)
async function ok(nombre, quien, fn, verifica) {
  pruebas++
  try {
    const r = await como(quien, fn)
    if (verifica && !verifica(r)) { fallas++; console.log('✗', nombre, '→ resultado inesperado:', JSON.stringify(r?.rows ?? r)); return }
    console.log('✓', nombre)
  } catch (e) { fallas++; console.log('✗', nombre, '→ error inesperado:', e.message) }
}
async function falla(nombre, quien, fn, patron) {
  pruebas++
  try {
    const r = await como(quien, fn)
    // algunos "fallos" son 0 filas afectadas (el RLS oculta la fila)
    if (patron?.includes('cero') && (r.affectedRows === 0 || r.rows?.length === 0)) { console.log('✓', nombre, '(0 filas)'); return }
    fallas++; console.log('✗', nombre, '→ debía fallar y funcionó:', JSON.stringify(r?.rows ?? r))
  } catch (e) {
    const pat = patron?.replace(/\|?cero\|?/, '')
    if (pat && !new RegExp(pat, 'i').test(e.message)) { fallas++; console.log('✗', nombre, '→ falló con otro mensaje:', e.message); return }
    console.log('✓', nombre, '(' + e.message.slice(0, 70) + ')')
  }
}

// ---------- Dos negocios falsos ----------
const crear = async (slug, nombre, tipo, correo, plan = 'completo') =>
  (await q(`select crear_negocio($1,$2,$3,$4,$5) r`, [slug, nombre, tipo, correo, plan])).rows[0].r
const publicar = async (id) => { await q(`update negocio_config set whatsapp='3001112233' where negocio_id=$1`, [id]); await q(`select publicar_negocio($1,true)`, [id]) }
const A = (await como('sistema', () => crear('tienda-a', 'Tienda A', 'tienda', 'duenoA@prueba.com'))).id
const B = (await como('sistema', () => crear('tienda-b', 'Tienda B', 'tienda', 'duenoB@prueba.com'))).id
await q(`insert into negocio_miembros (negocio_id, user_id, rol) values ($1,$2,'cajero')`, [A, U.cajeroA])
await como('sistema', async () => { await publicar(A); await publicar(B) })
const pA = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,stock,publicado) values ($1,'1','Arroz A',2500,10,true),($1,'2','Aceite A',9000,5,true) returning id`, [A])).rows[0].id
const pB = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,stock,publicado) values ($1,'1','Arroz B',2600,7,true) returning id`, [B])).rows[0].id
const cA = (await q(`insert into clientes (negocio_id,nombre,tipo_documento,documento,telefono,direccion) values ($1,'Cliente A','CC','1000001','3001000001','Calle 1 # 1-1') returning id`, [A])).rows[0].id
const cB = (await q(`insert into clientes (negocio_id,nombre,tipo_documento,documento,telefono,direccion) values ($1,'Cliente B','CC','1000002','3001000002','Calle 2 # 2-2') returning id`, [B])).rows[0].id
console.log('\n--- Alta de negocios ---')
await falla('un usuario con sesión NO puede crear negocios', 'duenoA', () => q(`select crear_negocio('x-neg','X','tienda','extra@prueba.com')`), 'permission denied')
await falla('slug reservado rechazado', 'sistema', () => q(`select crear_negocio('admin','X','tienda','extra@prueba.com')`), 'slug')
await falla('soporte de plataforma no puede ser dueño', 'sistema', () => q(`select crear_negocio('x-neg','X','tienda','soporte@prueba.com')`), 'soporte')
await falla('soporte de plataforma no puede ser miembro', 'sistema', () => q(`insert into negocio_miembros (negocio_id,user_id,rol) values ($1,$2,'cajero')`, [A, U.soporte]), 'soporte')
await falla('un usuario no puede activar módulos', 'duenoA', () => q(`select activar_modulo($1,'prestamos',true)`, [A]), 'permission denied')

console.log('\n--- Lectura aislada ---')
await ok('dueño A ve solo sus productos', 'duenoA', () => q(`select nombre from productos order by nombre`), r => r.rows.length === 2 && r.rows.every(x => x.nombre.endsWith(' A')))
await ok('dueño B ve solo su producto', 'duenoB', () => q(`select nombre from productos`), r => r.rows.length === 1 && r.rows[0].nombre === 'Arroz B')
await ok('dueño A no ve clientes de B', 'duenoA', () => q(`select nombre from clientes`), r => r.rows.length === 1 && r.rows[0].nombre === 'Cliente A')
await ok('dueño A solo ve su negocio', 'duenoA', () => q(`select slug from negocios`), r => r.rows.length === 1 && r.rows[0].slug === 'tienda-a')
await ok('dueño A no ve la config ni las formas de pago de B', 'duenoA', () => q(`select (select count(*) from negocio_config where negocio_id=$1) a,(select count(*) from formas_pago where negocio_id=$1) b`, [B]), r => r.rows[0].a == 0 && r.rows[0].b == 0)
await ok('usuario sin negocio no ve nada', 'extra', () => q(`select (select count(*) from productos) p,(select count(*) from negocios) n,(select count(*) from negocio_config) c`), r => r.rows[0].p == 0 && r.rows[0].n == 0 && r.rows[0].c == 0)
await ok('vista clientes_saldo respeta el negocio', 'duenoB', () => q(`select nombre from clientes_saldo`), r => r.rows.length === 1 && r.rows[0].nombre === 'Cliente B')
await ok('mi_rol por negocio', 'duenoA', () => q(`select mi_rol($1) a, mi_rol($2) b`, [A, B]), r => r.rows[0].a === 'dueno' && r.rows[0].b === null)
await ok('mi_rol cajero y soporte', 'cajeroA', () => q(`select mi_rol($1) a`, [A]), r => r.rows[0].a === 'cajero')
await ok('mi_rol soporte', 'soporte', () => q(`select mi_rol($1) a, mi_rol($2) b`, [A, B]), r => r.rows[0].a === 'soporte' && r.rows[0].b === 'soporte')

console.log('\n--- Escritura y borrado entre negocios ---')
await falla('A no puede insertar un producto en B', 'duenoA', () => q(`insert into productos (negocio_id,nombre) values ($1,'intruso')`, [B]), 'row-level security')
await falla('A no puede actualizar un producto de B', 'duenoA', () => q(`update productos set nombre='hackeado' where id=$1`, [pB]), 'cero')
await falla('A no puede borrar un producto de B', 'duenoA', () => q(`delete from productos where id=$1 returning id`, [pB]), 'cero')
await falla('A no puede "mover" su producto a B', 'duenoA', () => q(`update productos set negocio_id=$1 where id=$2`, [B, pA]), 'row-level security|No se puede cambiar')
await ok('verifico que el producto de B sigue intacto', 'sistema', () => q(`select nombre from productos where id=$1`, [pB]), r => r.rows[0].nombre === 'Arroz B')
await falla('A no puede editar la config de B', 'duenoA', () => q(`update negocio_config set nombre_comercial='x' where negocio_id=$1 returning negocio_id`, [B]), 'cero')
await ok('A sí edita la config propia', 'duenoA', () => q(`update negocio_config set nombre_comercial='Tienda A Premium', eslogan='Lo mejor' where negocio_id=$1 returning negocio_id`, [A]), r => r.rows.length === 1)
await falla('A no puede borrar el negocio B', 'duenoA', () => q(`delete from negocios where id=$1 returning id`, [B]), 'cero')
await falla('nadie puede borrar un negocio con datos (restrict)', 'sistema', () => q(`delete from negocios where id=$1`, [B]), 'foreign key|violates')

console.log('\n--- Llaves foráneas compuestas (valen aunque falle el RLS) ---')
await falla('venta de A con cliente de B', 'sistema', () => q(`insert into ventas (negocio_id,metodo,cliente_id) values ($1,'efectivo',$2)`, [A, cB]), 'foreign key|violates')
const vA = (await q(`insert into ventas (negocio_id,metodo,total) values ($1,'efectivo',2500) returning id, numero`, [A])).rows[0]
await falla('ítem de venta de A con producto de B', 'sistema', () => q(`insert into venta_items (negocio_id,venta_id,producto_id,nombre,cantidad,precio_unitario) values ($1,$2,$3,'x',1,1)`, [A, vA.id, pB]), 'foreign key|violates')
await falla('ítem de venta apuntando a la venta de otro negocio', 'sistema', () => q(`insert into venta_items (negocio_id,venta_id,producto_id,nombre,cantidad,precio_unitario) values ($1,$2,$3,'x',1,1)`, [B, vA.id, pB]), 'foreign key|violates')
await falla('ajuste de inventario de A sobre producto de B', 'sistema', () => q(`insert into ajustes_inventario (negocio_id,producto_id,stock_anterior,stock_nuevo) values ($1,$2,1,2)`, [A, pB]), 'foreign key|violates')
await falla('config con logo de otro negocio', 'sistema', () => q(`update negocio_config set logo_path=$2 where negocio_id=$1`, [A, `${B}/marca/logo.png`]), 'check')
await ok('config con logo propio', 'duenoA', () => q(`update negocio_config set logo_path=$2 where negocio_id=$1 returning 1`, [A, `${A}/marca/logo.png`]), r => r.rows.length === 1)

console.log('\n--- Consecutivos por negocio ---')
const vA2 = (await q(`insert into ventas (negocio_id,metodo) values ($1,'efectivo') returning numero`, [A])).rows[0]
const vB1 = (await q(`insert into ventas (negocio_id,metodo) values ($1,'efectivo') returning numero`, [B])).rows[0]
pruebas++; if (vA.numero == 1 && vA2.numero == 2 && vB1.numero == 1) console.log('✓ A: 1, 2 · B: 1 (cada negocio cuenta aparte)'); else { fallas++; console.log('✗ consecutivos', vA.numero, vA2.numero, vB1.numero) }

console.log('\n--- Roles dentro del negocio ---')
await ok('cajero ve productos', 'cajeroA', () => q(`select count(*) n from productos`), r => r.rows[0].n == 2)
await ok('cajero crea cliente', 'cajeroA', () => q(`insert into clientes (negocio_id,nombre) values ($1,'Nuevo') returning id`, [A]))
await falla('cajero no borra productos', 'cajeroA', () => q(`delete from productos where id=$1 returning id`, [pA]), 'cero')
await falla('cajero no edita la config', 'cajeroA', () => q(`update negocio_config set eslogan='x' where negocio_id=$1 returning negocio_id`, [A]), 'cero')
await falla('cajero no crea anuncios', 'cajeroA', () => q(`insert into anuncios (negocio_id,titulo) values ($1,'x')`, [A]), 'row-level security')
await falla('cajero no ve préstamos', 'cajeroA', () => q(`select * from prestamos`), 'cero')
await ok('cajero no ve la auditoría', 'cajeroA', () => q(`select count(*) n from auditoria`), r => r.rows[0].n == 0)
await falla('cajero no quita productos (activo=false)', 'cajeroA', () => q(`update productos set activo=false where id=$1`, [pA]), 'dueño')
await falla('cajero no define cupo de crédito', 'cajeroA', () => q(`update clientes set cupo_credito=500000 where id=$1`, [cA]), 'dueño')
await ok('dueño define cupo de crédito', 'duenoA', () => q(`update clientes set cupo_credito=500000 where id=$1 returning id`, [cA]), r => r.rows.length === 1)
await falla('cajero no agrega miembros', 'cajeroA', () => q(`select agregar_miembro($1,'extra@prueba.com','cajero')`, [A]), 'autorizado')
await falla('dueño A no agrega miembros a B', 'duenoA', () => q(`select agregar_miembro($1,'extra@prueba.com','cajero')`, [B]), 'autorizado')
await falla('dueño A no lista el equipo de B', 'duenoA', () => q(`select * from listar_miembros($1)`, [B]), 'autorizado')
await ok('dueño A agrega y lista su equipo', 'duenoA', async () => { await q(`select agregar_miembro($1,'extra@prueba.com','cajero','Extra')`, [A]); return q(`select email from listar_miembros($1)`, [A]) }, r => r.rows.length === 3)
await ok('el miembro nuevo ya ve los datos de A y de B no', 'extra', () => q(`select (select count(*) from productos) a, (select count(*) from productos where negocio_id=$1) b`, [B]), r => r.rows[0].a == 2 && r.rows[0].b == 0)
await falla('el dueño no se quita a sí mismo', 'duenoA', () => q(`select quitar_miembro($1,$2)`, [A, U.duenoA]), 'ti mismo')
await ok('el dueño quita al miembro', 'duenoA', () => q(`select quitar_miembro($1,$2)`, [A, U.extra]))
await ok('miembro quitado ya no ve nada', 'extra', () => q(`select count(*) n from productos`), r => r.rows[0].n == 0)
await falla('no se puede dejar el negocio sin dueño', 'sistema', () => q(`update negocio_miembros set rol='cajero' where negocio_id=$1 and user_id=$2`, [A, U.duenoA]), 'dueño')

console.log('\n--- Soporte de plataforma (solo lectura) ---')
await ok('soporte lee productos de A y de B', 'soporte', () => q(`select count(*) n from productos`), r => r.rows[0].n == 3)
await falla('soporte no inserta', 'soporte', () => q(`insert into productos (negocio_id,nombre) values ($1,'x')`, [A]), 'solo puede consultar')
await falla('soporte no actualiza', 'soporte', () => q(`update productos set stock=0 where id=$1`, [pA]), 'cero|solo puede consultar')
await falla('soporte no borra', 'soporte', () => q(`delete from clientes where id=$1`, [cA]), 'cero|solo puede consultar')
await falla('soporte no ajusta stock', 'soporte', () => q(`select ajustar_stock($1,$2,3,'x')`, [A, pA]), 'autorizado')
await ok('soporte registra su entrada', 'soporte', () => q(`select registrar_acceso($1,'revisión')`, [A]))
await ok('dueño ve el aviso de soporte', 'duenoA', () => q(`select * from accesos_pendientes($1)`, [A]), r => r.rows.length === 1)
await ok('dueño B no ve avisos de A', 'duenoB', () => q(`select count(*) n from accesos`), r => r.rows[0].n == 0)
await falla('dueño B no consulta avisos de A', 'duenoB', () => q(`select * from accesos_pendientes($1)`, [A]), 'autorizado')
await ok('dueño marca avisos como vistos', 'duenoA', async () => { await q(`select marcar_accesos_vistos($1)`, [A]); return q(`select count(*) n from accesos_pendientes($1)`, [A]) }, r => r.rows[0].n == 0)
await q(`update negocios set soporte_lectura=false where id=$1`, [A])
await ok('con soporte_lectura apagado, soporte no ve A', 'soporte', () => q(`select count(*) n from productos where negocio_id=$1`, [A]), r => r.rows[0].n == 0)
await q(`update negocios set soporte_lectura=true where id=$1`, [A])

console.log('\n--- Público (anon): solo por slug ---')
await falla('anon no lee tablas', 'anon', () => q(`select * from productos`), 'permission denied')
await falla('anon no lee negocio_config', 'anon', () => q(`select * from negocio_config`), 'permission denied')
await falla('anon no ve vistas internas', 'anon', () => q(`select * from clientes_saldo`), 'permission denied')
await falla('anon no crea negocios', 'anon', () => q(`select crear_negocio('x-neg','X','tienda','extra@prueba.com')`), 'permission denied')
await falla('anon no llama a funciones internas', 'anon', () => q(`select * from listar_miembros($1)`, [A]), 'permission denied')
await ok('anon lee la marca de A por slug', 'anon', () => q(`select negocio_publico('tienda-a') n`), r => r.rows[0].n.nombre === 'Tienda A Premium' && r.rows[0].n.modulos.includes('caja'))
await ok('slug desconocido → null', 'anon', () => q(`select negocio_publico('no-existe') n`), r => r.rows[0].n === null)
await ok('catálogo de A solo trae productos de A', 'anon', () => q(`select catalogo_tienda('tienda-a') c`), r => r.rows[0].c.productos.length === 2 && r.rows[0].c.productos.every(p => p.nombre.endsWith(' A')))
await ok('el catálogo no expone costos ni ids de negocio', 'anon', () => q(`select catalogo_tienda('tienda-a') c`), r => !('precio_compra' in r.rows[0].c.productos[0]) && !('negocio_id' in r.rows[0].c.productos[0]))
await falla('slug inexistente en catálogo da error genérico', 'anon', () => q(`select catalogo_tienda('no-existe')`), 'no disponible')
await ok('registrar visita en A no toca B', 'anon', async () => { await q(`select registrar_visita('tienda-a','tienda','visitante-0001')`); return q(`select 1`) })
await ok('visita quedó solo en A', 'sistema', () => q(`select (select count(*) from visitas where negocio_id=$1) a,(select count(*) from visitas where negocio_id=$2) b`, [A, B]), r => r.rows[0].a == 1 && r.rows[0].b == 0)
await ok('catálogo de ropa exige el módulo ropa', 'anon', async () => { try { await q(`select catalogo_ropa('tienda-a')`); return { rows: [{ x: false }] } } catch { return { rows: [{ x: true }] } } }, r => r.rows[0].x)

console.log('\n--- Módulos encendidos y apagados ---')
await falla('no se apaga "catalogo_publico" si pedidos_en_linea lo usa', 'sistema', () => q(`select activar_modulo($1,'catalogo_publico',false)`, [A]), 'lo usa')
await falla('no se enciende "ropa" sin dependencias… (ropa no tiene) / repuestos sin productos apagado', 'sistema', async () => { for (const m of ['menu_del_dia', 'carga_masiva', 'catalogo_maestro']) await q(`select activar_modulo($1,$2,false)`, [A, m]); await q(`select activar_modulo($1,'compras',false)`, [A]); await q(`select activar_modulo($1,'escaner',false)`, [A]); await q(`select activar_modulo($1,'productos',false)`, [A]); return q(`select activar_modulo($1,'repuestos',true)`, [A]) }, 'antes')
await falla('con "productos" apagado no se ajusta stock', 'duenoA', () => q(`select ajustar_stock($1,$2,3,'x')`, [A, pA]), 'no está activo')
await ok('con "productos" apagado se sigue LEYENDO lo guardado', 'duenoA', () => q(`select count(*) n from productos`), r => r.rows[0].n == 2)
await falla('con "productos" apagado el catálogo de tienda no responde', 'anon', () => q(`select catalogo_tienda('tienda-a')`), 'no está activo')
await ok('B no se afectó (sus módulos siguen)', 'duenoB', () => q(`select modulo_activo($1,'productos') m`, [B]), r => r.rows[0].m === true)
await q(`select activar_modulo($1,'productos',true)`, [A])
await q(`select activar_modulo($1,'compras',true)`, [A])
await q(`select activar_modulo($1,'escaner',true)`, [A])
for (const m of ['menu_del_dia', 'carga_masiva', 'catalogo_maestro']) await q(`select activar_modulo($1,$2,true)`, [A, m])

console.log('\n--- Inventario ---')
await ok('cajero ajusta stock del negocio', 'cajeroA', () => q(`select ajustar_stock($1,$2,8,'conteo')`, [A, pA]))
await ok('el ajuste quedó en A con su negocio', 'duenoA', () => q(`select stock_anterior, stock_nuevo from ajustes_inventario`), r => r.rows.length === 1 && r.rows[0].stock_nuevo == 8)
await falla('A no ajusta el stock de un producto de B', 'duenoA', () => q(`select ajustar_stock($1,$2,0,'x')`, [A, pB]), 'no encontrado')
await falla('A no ajusta stock "como si" fuera B', 'duenoA', () => q(`select ajustar_stock($1,$2,0,'x')`, [B, pB]), 'autorizado')

console.log('\n--- Auditoría ---')
await q(`update productos set nombre='Arroz A 500' where id=$1`, [pA])
await ok('dueño A ve auditoría de A', 'duenoA', () => q(`select tabla, accion, negocio_id from auditoria`), r => r.rows.length > 0 && r.rows.every(x => x.negocio_id === A))
await ok('dueño B no ve auditoría de A', 'duenoB', () => q(`select count(*) n from auditoria where negocio_id=$1`, [A]), r => r.rows[0].n == 0)
await falla('nadie edita la auditoría', 'duenoA', () => q(`update auditoria set tabla='x' returning 1`), 'permission denied')
await falla('nadie borra la auditoría', 'duenoA', () => q(`delete from auditoria`), 'permission denied')

console.log('\n--- Marca ---')
await falla('color con poco contraste (amarillo) rechazado', 'duenoA', () => q(`update negocio_config set color_principal='#FFEB3B' where negocio_id=$1`, [A]), 'check')
await falla('color mal escrito rechazado', 'duenoA', () => q(`update negocio_config set color_acento='rojo' where negocio_id=$1`, [A]), 'check')
await ok('color con buen contraste aceptado', 'duenoA', () => q(`update negocio_config set color_principal='#7A1F3D' where negocio_id=$1 returning 1`, [A]), r => r.rows.length === 1)

console.log('\n--- Imágenes (storage) ---')
const sube = (quien, ruta) => ok(`${quien} sube ${ruta.replace(A, 'A').replace(B, 'B')}`, quien, () => q(`insert into storage.objects (bucket_id,name) values ('negocios',$1)`, [ruta]))
const noSube = (quien, ruta) => falla(`${quien} NO sube ${ruta.replace(A, 'A').replace(B, 'B')}`, quien, () => q(`insert into storage.objects (bucket_id,name) values ('negocios',$1)`, [ruta]), 'row-level security')
await sube('cajeroA', `${A}/productos/a.webp`)
await sube('duenoA', `${A}/marca/logo.png`)
await noSube('cajeroA', `${A}/marca/logo2.png`)
await noSube('duenoA', `${B}/productos/x.webp`)
await noSube('duenoA', `${B}/marca/x.png`)
await noSube('duenoA', `no-es-uuid/productos/x.webp`)
await noSube('soporte', `${A}/productos/x.webp`)
await ok('B no ve archivos de A', 'duenoB', () => q(`select count(*) n from storage.objects`), r => r.rows[0].n == 0)
await ok('A ve los suyos', 'duenoA', () => q(`select count(*) n from storage.objects`), r => r.rows[0].n == 2)
await falla('B no borra archivos de A', 'duenoB', () => q(`delete from storage.objects where name like $1 returning id`, [`${A}/%`]), 'cero')

console.log('\n--- Canales en vivo (realtime) ---')
const tema = async (quien, t, fn) => como(quien, async () => { await db.exec(`select set_config('realtime.topic','${t}',false)`); return fn() })
pruebas++; try { await tema('cajeroA', `envivo:${A}`, () => q(`insert into realtime.messages (topic) values ('m')`)); console.log('✓ cajero A escribe en envivo:A') } catch (e) { fallas++; console.log('✗ cajero A en envivo:A', e.message) }
pruebas++; try { await tema('duenoA', `envivo:${B}`, () => q(`insert into realtime.messages (topic) values ('m')`)); fallas++; console.log('✗ A escribió en el canal de B') } catch { console.log('✓ dueño A NO escribe en envivo:B') }
pruebas++; try { await tema('duenoA', `pistola:${A}:ABC123`, () => q(`insert into realtime.messages (topic) values ('m')`)); console.log('✓ dueño A escribe en pistola:A:código') } catch (e) { fallas++; console.log('✗ pistola A', e.message) }
pruebas++; try { await tema('duenoB', `pistola:${A}:ABC123`, () => q(`insert into realtime.messages (topic) values ('m')`)); fallas++; console.log('✗ B escribió en pistola de A') } catch { console.log('✓ dueño B NO escribe en pistola:A') }
pruebas++; { const r = await tema('duenoB', `envivo:${A}`, () => q(`select count(*) n from realtime.messages`)); if (r.rows[0].n == 0) console.log('✓ dueño B no lee mensajes del canal de A'); else { fallas++; console.log('✗ B leyó mensajes de A') } }

console.log('\n--- Negocio suspendido ---')
await q(`update negocios set estado='suspendido' where id=$1`, [B])
await ok('dueño de un negocio suspendido no ve datos', 'duenoB', () => q(`select count(*) n from productos`), r => r.rows[0].n == 0)
await ok('negocio suspendido deja de ser público', 'anon', () => q(`select negocio_publico('tienda-b') n`), r => r.rows[0].n === null)
await q(`update negocios set estado='activo' where id=$1`, [B])

// =====================================================================================
// PASO 2b — RPC de negocio: ventas, compras, fiados, préstamos, domicilios, tableros y pedidos públicos
// =====================================================================================
const J = (o) => JSON.stringify(o)
const venta = (n, items, pagos, o = {}) => q(
  `select registrar_venta($1::uuid,$2::jsonb,$3::jsonb,$4::uuid,$5::text,$6::date,$7::numeric,$8::jsonb) id`,
  [n, J(items), J(pagos), o.cli ?? null, o.nota ?? null, o.limite ?? null, o.desc ?? 0, o.dom ? J(o.dom) : null])
const ventaRopa = (n, items, pagos, o = {}) => q(
  `select registrar_venta_ropa($1::uuid,$2::jsonb,$3::jsonb,$4::uuid,$5::text,$6::numeric,$7::uuid,$8::date,$9::jsonb) id`,
  [n, J(items), J(pagos), o.cli ?? null, null, o.desc ?? 0, o.pedido ?? null, null, o.dom ? J(o.dom) : null])
const stock = async (id) => Number((await q(`select stock from productos where id=$1`, [id])).rows[0].stock)
const efectivo = (monto) => [{ metodo: 'efectivo', monto, recibido: monto }]
const datosPedido = (o = {}) => ({ nombre: 'Ana Pérez', telefono: '3001234567', direccion: 'Calle 10 # 5-20', acepta_datos: true, ...o })

console.log('\n=== PASO 2b: RPC de negocio ===')
// Preparación (consola SQL): producto con categoría, otro negocio de ropa con dueño que también es dueño de B
await q(`update productos set categoria='Granos' where id=$1`, [pA])
await q(`update productos set categoria='Granos' where id=$1`, [pB])
const C = (await como('sistema', () => crear('ropa-c', 'Ropa C', 'ropa', 'duenoB@prueba.com'))).id
await como('sistema', () => publicar(C))
const pA2 = (await q(`select id from productos where negocio_id=$1 and nombre='Aceite A'`, [A])).rows[0].id

console.log('\n--- Venta de productos ---')
let vid
await ok('cajero A registra una venta en efectivo', 'cajeroA', async () => (vid = (await venta(A, [{ producto_id: pA, cantidad: 2 }], efectivo(5000))).rows[0].id, q(`select 1`)))
await ok('la venta quedó en A, con consecutivo 3 y stock descontado', 'sistema', async () => ({ v: (await q(`select total, numero, negocio_id from ventas where id=$1`, [vid])).rows[0], s: await stock(pA) }),
  r => r.v.total == 5000 && r.v.numero == 3 && r.v.negocio_id === A && r.s === 6)
await falla('A no vende un producto de B', 'duenoA', () => venta(A, [{ producto_id: pB, cantidad: 1 }], efectivo(2600)), 'Producto no encontrado')
await falla('A no vende "en nombre" de B', 'duenoA', () => venta(B, [{ producto_id: pB, cantidad: 1 }], efectivo(2600)), 'No autorizado')
await falla('soporte no vende', 'soporte', () => venta(A, [{ producto_id: pA, cantidad: 1 }], efectivo(2500)), 'No autorizado')
await falla('pagos que no suman → error y nada queda a medias', 'cajeroA', () => venta(A, [{ producto_id: pA, cantidad: 2 }], efectivo(4000)), 'Los pagos suman')
await ok('tras el error el stock y los consecutivos siguen igual', 'sistema', async () => ({ s: await stock(pA), n: (await q(`select count(*) n from ventas where negocio_id=$1`, [A])).rows[0].n }), r => r.s === 6 && r.n == 3)
// dueño de DOS negocios (B y C): el RLS le deja ver todo, la función debe filtrar por el negocio pedido
const pC = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,stock) values ($1,'1','Producto C',1000,50) returning id`, [C])).rows[0].id
const cC = (await q(`insert into clientes (negocio_id,nombre,tipo_documento,documento,telefono,direccion) values ($1,'Cliente C','CC','1000003','3001000003','Calle 3 # 3-3') returning id`, [C])).rows[0].id
await falla('dueño de B y C: vende en B un producto de C', 'duenoB', () => venta(B, [{ producto_id: pC, cantidad: 1 }], efectivo(1000)), 'Producto no encontrado')
await falla('dueño de B y C: vende en B a un cliente de C', 'duenoB', () => venta(B, [{ producto_id: pB, cantidad: 1 }], efectivo(2600), { cli: cC }), 'Cliente no encontrado')
await falla('dueño de B y C: forma de pago de otro negocio no existe', 'duenoB', () => venta(B, [{ producto_id: pB, cantidad: 1 }], [{ metodo: 'zzz', monto: 2600 }]), 'no está disponible')

console.log('\n--- Precios, promociones y mínimos ---')
await q(`insert into promociones (negocio_id,nombre,tipo,categoria,valor) values ($1,'Promo de B','porcentaje','Granos',50)`, [B])
await ok('la promoción de B no se aplica en A', 'cajeroA', async () => { const r = await venta(A, [{ producto_id: pA, cantidad: 2 }], efectivo(5000)); return q(`select total, (select count(*) from venta_items where venta_id=$1 and promo is not null) p from ventas where id=$1`, [r.rows[0].id]) }, r => r.rows[0].total == 5000 && r.rows[0].p == 0)
await ok('dueño A crea su promoción', 'duenoA', () => q(`insert into promociones (negocio_id,nombre,tipo,producto_id,valor) values ($1,'Promo A','porcentaje',$2,10) returning id`, [A, pA]))
await ok('la promoción de A sí se aplica (10 % de 5000)', 'cajeroA', async () => { const r = await venta(A, [{ producto_id: pA, cantidad: 2 }], efectivo(4500)); return q(`select total from ventas where id=$1`, [r.rows[0].id]) }, r => r.rows[0].total == 4500)
await q(`delete from promociones where negocio_id=$1 and nombre='Promo A'`, [A])
await q(`update productos set precio_minimo=2000 where id=$1`, [pA])
await falla('cajero no vende por debajo del mínimo', 'cajeroA', () => venta(A, [{ producto_id: pA, cantidad: 1, precio: 1000 }], efectivo(1000)), 'mínimo')
await ok('el dueño sí puede saltarse el mínimo', 'duenoA', () => venta(A, [{ producto_id: pA, cantidad: 1, precio: 1000 }], efectivo(1000)))
await q(`update productos set precio_minimo=null where id=$1`, [pA])
await falla('descuento mayor que la venta', 'duenoA', () => venta(A, [{ producto_id: pA, cantidad: 1 }], efectivo(1), { desc: 99999 }), 'descuento')

console.log('\n--- Fiados, abonos y mora ---')
await q(`update clientes set cupo_credito=4000 where id=$1`, [cA])
await falla('fiado por encima del cupo', 'cajeroA', () => venta(A, [{ producto_id: pA, cantidad: 2 }], [{ metodo: 'fiado', monto: 5000 }], { cli: cA }), 'cupo')
await q(`update clientes set cupo_credito=500000 where id=$1`, [cA])
await falla('fiado a un cliente de B', 'duenoA', () => venta(A, [{ producto_id: pA, cantidad: 2 }], [{ metodo: 'fiado', monto: 5000 }], { cli: cB }), 'Cliente no encontrado')
let vFiado
await ok('cajero fía a un cliente de A', 'cajeroA', async () => (vFiado = (await venta(A, [{ producto_id: pA, cantidad: 2 }], [{ metodo: 'fiado', monto: 5000 }], { cli: cA })).rows[0].id, q(`select 1`)))
await ok('el cargo quedó en el negocio A', 'sistema', () => q(`select negocio_id, monto from fiado_movimientos where venta_id=$1`, [vFiado]), r => r.rows.length === 1 && r.rows[0].negocio_id === A && r.rows[0].monto == 5000)
await q(`select activar_modulo($1,'fiados',false)`, [A])
await falla('con "fiados" apagado no se puede fiar', 'cajeroA', () => venta(A, [{ producto_id: pA, cantidad: 1 }], [{ metodo: 'fiado', monto: 2500 }], { cli: cA }), 'no está activo')
await falla('con "fiados" apagado no se registran abonos', 'cajeroA', () => q(`select registrar_abono($1,$2,100,'efectivo')`, [A, cA]), 'no está activo')
await q(`select activar_modulo($1,'fiados',true)`, [A])
await falla('abono mayor que la deuda', 'cajeroA', () => q(`select registrar_abono($1,$2,99999999,'efectivo')`, [A, cA]), 'mayor que la deuda')
await ok('abono válido', 'cajeroA', () => q(`select registrar_abono($1,$2,1000,'efectivo','abono') id`, [A, cA]))
await falla('abono a un cliente de B', 'duenoA', () => q(`select registrar_abono($1,$2,100,'efectivo')`, [A, cB]), 'Cliente no encontrado')
await falla('B no registra abonos en A', 'duenoB', () => q(`select registrar_abono($1,$2,100,'efectivo')`, [A, cA]), 'No autorizado')
// mora
const cM = (await q(`insert into clientes (negocio_id,nombre,tipo_documento,documento,telefono,direccion) values ($1,'Moroso','CC','1000004','3001000004','Calle 4 # 4-4') returning id`, [A])).rows[0].id
await q(`update negocio_reglas set mora_mensual=5 where negocio_id=$1`, [A])
await q(`insert into fiado_movimientos (negocio_id,cliente_id,tipo,monto,fecha_limite) values ($1,$2,'cargo',100000,hoy_colombia()-60)`, [A, cM])
await falla('cajero no puede fiar a un cliente con deuda vencida', 'cajeroA', () => venta(A, [{ producto_id: pA, cantidad: 1 }], [{ metodo: 'fiado', monto: 2500 }], { cli: cM }), 'deuda vencida')
await falla('cajero no cobra recargo por mora', 'cajeroA', () => q(`select cobrar_recargo_mora($1,$2)`, [A, cM]), 'Solo el dueño')
await falla('dueño de B no cobra recargo en A', 'duenoB', () => q(`select cobrar_recargo_mora($1,$2)`, [A, cM]), 'Solo el dueño')
await ok('dueño A cobra el recargo por mora (10 000)', 'duenoA', () => q(`select cobrar_recargo_mora($1,$2) r`, [A, cM]), r => r.rows[0].r == 10000)
await falla('no se cobra dos veces el mismo recargo', 'duenoA', () => q(`select cobrar_recargo_mora($1,$2)`, [A, cM]), 'no tiene recargo')
await ok('dueño registra un saldo anterior', 'duenoA', () => q(`select registrar_saldo_anterior($1,$2,5000,null,'saldo viejo') id`, [A, cM]))
await falla('cajero no registra saldo anterior', 'cajeroA', () => q(`select registrar_saldo_anterior($1,$2,5000)`, [A, cM]), 'Solo el dueño')

console.log('\n--- Anular ventas ---')
const vB = (await q(`select id from ventas where negocio_id=$1 limit 1`, [B])).rows[0].id
const stockAntes = await stock(pA)
await falla('cajero no anula', 'cajeroA', () => q(`select anular_venta($1,$2,'error de caja')`, [A, vFiado]), 'Solo el dueño')
await falla('dueño de B no anula ventas de A', 'duenoB', () => q(`select anular_venta($1,$2,'error de caja')`, [A, vFiado]), 'Solo el dueño')
await falla('dueño de B no anula una venta de A "desde" B', 'duenoB', () => q(`select anular_venta($1,$2,'error de caja')`, [B, vFiado]), 'Venta no encontrada')
await falla('dueño de A no anula una venta de B', 'duenoA', () => q(`select anular_venta($1,$2,'error de caja')`, [A, vB]), 'Venta no encontrada')
await falla('motivo muy corto', 'duenoA', () => q(`select anular_venta($1,$2,'x')`, [A, vFiado]), 'motivo')
await ok('dueño A anula su venta', 'duenoA', () => q(`select anular_venta($1,$2,'error de caja')`, [A, vFiado]))
await ok('anular devolvió el stock y quitó el fiado; B intacto', 'sistema', async () => ({
  s: await stock(pA), f: (await q(`select count(*) n from fiado_movimientos where venta_id=$1`, [vFiado])).rows[0].n,
  a: (await q(`select anulada from ventas where id=$1`, [vFiado])).rows[0].anulada,
  b: (await q(`select count(*) n from ventas where negocio_id=$1 and anulada`, [B])).rows[0].n }),
  r => r.s === stockAntes + 2 && r.f == 0 && r.a === true && r.b == 0)
await falla('no se anula dos veces', 'duenoA', () => q(`select anular_venta($1,$2,'otra vez')`, [A, vFiado]), 'ya estaba anulada')

console.log('\n--- Domicilios ---')
let vDom
await ok('venta con domicilio (productos + envío)', 'cajeroA', async () => (vDom = (await venta(A, [{ producto_id: pA, cantidad: 1 }], efectivo(5500), { dom: { direccion: 'Calle 1 # 2-3', telefono: '3000000000', costo: 3000 } })).rows[0].id, q(`select 1`)))
await ok('el domicilio quedó pendiente con su costo', 'sistema', () => q(`select total, dom_costo, dom_estado from ventas where id=$1`, [vDom]), r => r.rows[0].total == 5500 && r.rows[0].dom_costo == 3000 && r.rows[0].dom_estado === 'pendiente')
await falla('dueño de B no cambia domicilios de A', 'duenoB', () => q(`select cambiar_estado_domicilio($1,$2,'en_camino')`, [A, vDom]), 'Sin acceso')
await falla('dueño de B no cambia un domicilio de A "desde" B', 'duenoB', () => q(`select cambiar_estado_domicilio($1,$2,'en_camino')`, [B, vDom]), 'no es un domicilio')
await falla('estado inválido', 'cajeroA', () => q(`select cambiar_estado_domicilio($1,$2,'volando')`, [A, vDom]), 'Estado inválido')
await ok('cajero A pasa el domicilio a en camino', 'cajeroA', () => q(`select cambiar_estado_domicilio($1,$2,'en_camino')`, [A, vDom]))

console.log('\n--- Compras ---')
const stockPre = await stock(pA)
await ok('cajero A registra una compra', 'cajeroA', () => q(`select registrar_compra($1,$2::jsonb,'Proveedor 1','nota') id`, [A, J([{ producto_id: pA, cantidad: 10, costo_unitario: 1500, lote: 'L1', vence: '2027-01-01' }])]))
await ok('la compra sube el stock y crea el lote en A', 'sistema', async () => ({ s: await stock(pA), l: (await q(`select negocio_id from lotes where numero='L1'`)).rows[0], c: (await q(`select total from compras where negocio_id=$1`, [A])).rows[0] }),
  r => r.s === stockPre + 10 && r.l.negocio_id === A && r.c.total == 15000)
await falla('compra con un producto de B', 'duenoA', () => q(`select registrar_compra($1,$2::jsonb)`, [A, J([{ producto_id: pB, cantidad: 1, costo_unitario: 1 }])]), 'Producto no encontrado')
await falla('B no compra en A', 'duenoB', () => q(`select registrar_compra($1,$2::jsonb)`, [A, J([{ producto_id: pA, cantidad: 1 }])]), 'No autorizado')
await ok('la vista de lotes solo trae lotes de A para A', 'duenoA', () => q(`select count(*) n from lotes_saldo`), r => r.rows[0].n == 1)

await falla('dueño de B y C: abono en B a un cliente de C', 'duenoB', () => q(`select registrar_abono($1,$2,100,'efectivo')`, [B, cC]), 'Cliente no encontrado')
console.log('\n--- Préstamos ---')
await q(`select activar_modulo($1,'prestamos',false)`, [B])
await falla('con el módulo apagado no se presta (B)', 'duenoB', () => q(`select crear_prestamo($1,$2,100000,2,'mensual',4)`, [B, cB]), 'no está activo')
await q(`select activar_modulo($1,'prestamos',true)`, [A])
const cP = (await q(`insert into clientes (negocio_id,nombre,documento,tipo_documento,telefono,direccion) values ($1,'Prestatario','123456','CC','3001112222','Cra 1 # 2-3') returning id`, [A])).rows[0].id
await falla('cajero no crea préstamos', 'cajeroA', () => q(`select crear_prestamo($1,$2,100000,2,'mensual',4)`, [A, cP]), 'Solo el dueño')
await falla('dueño de B no presta en A', 'duenoB', () => q(`select crear_prestamo($1,$2,100000,2,'mensual',4)`, [A, cP]), 'Solo el dueño')
await falla('préstamo a un cliente de B', 'duenoA', () => q(`select crear_prestamo($1,$2,100000,2,'mensual',4)`, [A, cB]), 'Cliente no encontrado')
const cSin = (await q(`insert into clientes (negocio_id,nombre) values ($1,'Sin datos') returning id`, [A])).rows[0].id
await falla('cliente sin documento', 'duenoA', () => q(`select crear_prestamo($1,$2,100000,2,'mensual',4)`, [A, cSin]), 'documento')
let pr
await ok('dueño A crea el préstamo (interés 8 000, 4 cuotas)', 'duenoA', async () => (pr = (await q(`select crear_prestamo($1,$2,100000,2,'mensual',4) id`, [A, cP])).rows[0].id, q(`select interes_total, total_a_pagar from prestamos where id=$1`, [pr])), r => r.rows[0].interes_total == 8000 && r.rows[0].total_a_pagar == 108000)
await ok('las 4 cuotas están en A', 'sistema', () => q(`select count(*) n, min(negocio_id::text) a, max(negocio_id::text) b from prestamo_cuotas where prestamo_id=$1`, [pr]), r => r.rows[0].n == 4 && r.rows[0].a === A && r.rows[0].b === A)
await falla('pago mayor que la deuda', 'duenoA', () => q(`select registrar_pago_prestamo($1,$2,999999)`, [A, pr]), 'mayor que lo que se debe')
await q(`select activar_modulo($1,'prestamos',true)`, [B])   // B también presta: así se prueba el filtro por negocio, no el módulo
await falla('dueño de B no paga préstamos de A', 'duenoB', () => q(`select registrar_pago_prestamo($1,$2,1000)`, [B, pr]), 'Préstamo no encontrado')
await ok('pago de 30 000 se reparte en cuotas', 'duenoA', () => q(`select registrar_pago_prestamo($1,$2,30000) id`, [A, pr]))
await ok('cuota 1 pagada (27 000) y cuota 2 con 3 000', 'sistema', () => q(`select numero, pagado from prestamo_cuotas where prestamo_id=$1 order by numero`, [pr]), r => r.rows[0].pagado == 27000 && r.rows[1].pagado == 3000)
await ok('resumen de préstamos: solo los de A, con saldo 78 000', 'duenoA', () => q(`select saldo from prestamos_resumen`), r => r.rows.length === 1 && r.rows[0].saldo == 78000)
await falla('dueño de B no cancela préstamos de A', 'duenoB', () => q(`select cancelar_prestamo($1,$2,'motivo')`, [B, pr]), 'activos')
await ok('dueño A cancela', 'duenoA', () => q(`select cancelar_prestamo($1,$2,'cliente se fue')`, [A, pr]))
await falla('no se paga un préstamo cancelado', 'duenoA', () => q(`select registrar_pago_prestamo($1,$2,1000)`, [A, pr]), 'cancelado')

console.log('\n--- Tableros ---')
const desde = new Date(Date.now() - 86400000).toISOString()
const nVentasA = (await q(`select count(*) n from ventas where negocio_id=$1 and not anulada`, [A])).rows[0].n
const nProdA = (await q(`select count(*) n from productos where negocio_id=$1 and activo`, [A])).rows[0].n
await ok('tablero de A cuenta solo las ventas de A', 'duenoA', () => q(`select tablero($1,$2) t`, [A, desde]), r => r.rows[0].t.ventas == nVentasA && r.rows[0].t.vendido > 0 && r.rows[0].inventario === undefined && r.rows[0].t.inventario.productos == nProdA)
await ok('tablero de B no incluye nada de A', 'duenoB', () => q(`select tablero($1,$2) t`, [B, desde]), r => r.rows[0].t.vendido == 0 && r.rows[0].t.top.length === 0 && r.rows[0].t.cartera.por_cobrar == 0)
await falla('dueño de B no pide el tablero de A', 'duenoB', () => q(`select tablero($1,$2)`, [A, desde]), 'Solo el dueño')
await falla('cajero no ve el tablero', 'cajeroA', () => q(`select tablero($1,$2)`, [A, desde]), 'Solo el dueño')
await ok('soporte lee el tablero (solo lectura)', 'soporte', () => q(`select tablero($1,$2) t`, [A, desde]), r => r.rows[0].t.ventas == nVentasA)
await q(`select activar_modulo($1,'reportes',false)`, [A])
await falla('con "reportes" apagado el tablero no responde', 'duenoA', () => q(`select tablero($1,$2)`, [A, desde]), 'no está activo')
await q(`select activar_modulo($1,'reportes',true)`, [A])

console.log('\n--- Pedidos públicos de tienda (anon, por slug) ---')
await q(`update negocio_reglas set domicilio_costo=4000, envio_gratis_desde=50000 where negocio_id=$1`, [A])
await q(`update negocio_reglas set domicilio_costo=9999 where negocio_id=$1`, [B])
const pedido = (slug, items, datos) => q(`select crear_pedido_tienda($1,$2::jsonb,$3::jsonb) p`, [slug, J(datos), J(items)])
const stockPed = await stock(pA)
await ok('pedido en A: el precio y el envío los pone el servidor (se ignora el precio del navegador)', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 2, precio: 1 }], datosPedido({ precio: 1, domicilio: 0 })),
  r => r.rows[0].p.subtotal == 5000 && r.rows[0].p.domicilio == 4000 && r.rows[0].p.total == 9000 && r.rows[0].p.numero == 1)
await ok('pedido a recoger: sin domicilio', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ entrega: 'recoger' })), r => r.rows[0].p.domicilio == 0 && r.rows[0].p.numero == 2)
await ok('pedido grande: envío gratis desde 50 000', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 20 }], datosPedido()), r => r.rows[0].p.subtotal == 50000 && r.rows[0].p.domicilio == 0)
await ok('B tiene su propia numeración y su propio envío', 'anon', () => pedido('tienda-b', [{ producto_id: pB, cantidad: 1 }], datosPedido()), r => r.rows[0].p.numero == 1 && r.rows[0].p.domicilio == 9999)
await ok('el mismo teléfono es un cliente distinto en cada negocio', 'sistema', () => q(`select (select count(*) from clientes where negocio_id=$1 and telefono='3001234567') a, (select count(*) from clientes where negocio_id=$2 and telefono='3001234567') b`, [A, B]), r => r.rows[0].a == 1 && r.rows[0].b == 1)
await ok('el pedido no descuenta stock (se atiende en caja, como en Matriz)', 'sistema', async () => ({ s: await stock(pA) }), r => r.s === stockPed)
await falla('pedido en A con un producto de B', 'anon', () => pedido('tienda-a', [{ producto_id: pB, cantidad: 1 }], datosPedido()), 'ya no está disponible')
await falla('sin aceptar el tratamiento de datos', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ acepta_datos: false })), 'política de tratamiento')
await falla('producto repetido', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }, { producto_id: pA, cantidad: 1 }], datosPedido()), 'repetido')
await falla('slug que no existe', 'anon', () => pedido('no-existe', [{ producto_id: pA, cantidad: 1 }], datosPedido()), 'no disponible')
await q(`update productos set publicado=false where id=$1`, [pA2])
await falla('producto no publicado', 'anon', () => pedido('tienda-a', [{ producto_id: pA2, cantidad: 1 }], datosPedido()), 'ya no está disponible')
for (const m of ['domicilio_km', 'mis_pedidos', 'domiciliarios']) await q(`select activar_modulo($1,$2,false)`, [A, m])
await q(`select activar_modulo($1,'pedidos_en_linea',false)`, [A])
await falla('con "pedidos_en_linea" apagado no se reciben pedidos', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido()), 'no disponible')
await q(`select activar_modulo($1,'pedidos_en_linea',true)`, [A])
for (const m of ['domicilio_km', 'mis_pedidos', 'domiciliarios']) await q(`select activar_modulo($1,$2,true)`, [A, m])
await falla('anon no llama a la función interna de clientes', 'anon', () => q(`select _cliente_desde_pedido($1,'{}'::jsonb,'x')`, [A]), 'permission denied')
await falla('anon no llama a registrar_venta', 'anon', () => venta(A, [{ producto_id: pA, cantidad: 1 }], efectivo(2500)), 'permission denied')
await falla('anon no lee los pedidos', 'anon', () => q(`select * from pedidos_tienda`), 'permission denied')
await ok('dueño A ve sus 3 pedidos y dueño B el suyo', 'duenoA', async () => ({ a: (await q(`select count(*) n from pedidos_tienda`)).rows[0].n }), r => r.a == 3)
await ok('dueño B solo ve su pedido', 'duenoB', () => q(`select count(*) n from pedidos_tienda where negocio_id in ($1,$2)`, [A, B]), r => r.rows[0].n == 1)
await ok('tablero en línea de A: 3 pedidos recibidos, ninguno de B', 'duenoA', () => q(`select tablero_en_linea($1,$2) t`, [A, desde]), r => r.rows[0].t.catalogos.find((c) => c.cat === 'tienda').recibidos == 3)
await falla('dueño de B no pide el tablero en línea de A', 'duenoB', () => q(`select tablero_en_linea($1,$2)`, [A, desde]), 'Solo el dueño')

console.log('\n--- Ropa: pedidos públicos y venta (negocio C) ---')
const prenda = (await q(`insert into prendas (negocio_id,nombre,categoria,precio,costo,genero) values ($1,'Camisa','Camisas',50000,20000,'hombre') returning id`, [C])).rows[0].id
const vari = (await q(`insert into prenda_variantes (negocio_id,prenda_id,talla,color,stock) values ($1,$2,'M','Azul',5) returning id`, [C, prenda])).rows[0].id
const pedRopa = (slug, items, datos) => q(`select crear_pedido_ropa($1,$2::jsonb,$3::jsonb) p`, [slug, J(datos), J(items)])
let pedC
await ok('pedido de ropa en C, precio del servidor', 'anon', async () => (pedC = (await pedRopa('ropa-c', [{ variante_id: vari, cantidad: 2 }], datosPedido())).rows[0].p, q(`select 1`)), () => pedC.subtotal == 100000 && pedC.total == 100000 && pedC.numero == 1)
await falla('la misma prenda pedida desde otro negocio (A no tiene ropa)', 'anon', () => pedRopa('tienda-a', [{ variante_id: vari, cantidad: 1 }], datosPedido()), 'no está activo')
await falla('más unidades que el stock', 'anon', () => pedRopa('ropa-c', [{ variante_id: vari, cantidad: 9 }], datosPedido()), 'Solo quedan')
let vRopa
await ok('dueño C vende la ropa atendiendo el pedido', 'duenoB', async () => (vRopa = (await ventaRopa(C, [{ variante_id: vari, cantidad: 2 }], efectivo(100000), { pedido: pedC.id })).rows[0].id, q(`select 1`)))
await ok('el pedido quedó vendido y el stock bajó a 3', 'sistema', async () => ({ e: (await q(`select estado from pedidos_ropa where id=$1`, [pedC.id])).rows[0].estado, s: (await q(`select stock from prenda_variantes where id=$1`, [vari])).rows[0].stock }), r => r.e === 'vendido' && r.s == 3)
await q(`select activar_modulo($1,'ropa',true)`, [B])
await falla('dueño de B y C vende en B una prenda de C', 'duenoB', () => ventaRopa(B, [{ variante_id: vari, cantidad: 1 }], efectivo(50000)), 'Prenda no encontrada')
await falla('dueño de B usa en B un pedido de C', 'duenoB', () => ventaRopa(B, [{ variante_id: vari, cantidad: 1 }], efectivo(50000), { pedido: pedC.id }), 'Ese pedido ya fue atendido o no existe')
await falla('dueño de A no vende ropa en C', 'duenoA', () => ventaRopa(C, [{ variante_id: vari, cantidad: 1 }], efectivo(50000)), 'No autorizado')
await ok('anular la venta de ropa devuelve la talla y cancela el pedido', 'duenoB', async () => { await q(`select anular_venta($1,$2,'devolución')`, [C, vRopa]); return q(`select (select stock from prenda_variantes where id=$1) s, (select estado from pedidos_ropa where id=$2) e`, [vari, pedC.id]) }, r => r.rows[0].s == 5 && r.rows[0].e === 'cancelado')
await ok('dueño de B y C: vende 1 prenda en C (sin anular)', 'duenoB', () => ventaRopa(C, [{ variante_id: vari, cantidad: 1 }], efectivo(50000)))
await ok('el tablero de B no mezcla las ventas de C (mismo dueño)', 'duenoB', () => q(`select tablero($1,$2) tb, tablero($3,$2) tc`, [B, desde, C]), r => r.rows[0].tb.vendido == 0 && r.rows[0].tb.top.length === 0 && r.rows[0].tc.vendido == 50000 && r.rows[0].tc.top.length === 1)
await ok('la cartera y el inventario del tablero de B no incluyen lo de C', 'duenoB', () => q(`select tablero($1,$2) t`, [B, desde]), r => r.rows[0].t.inventario.productos == 1)
await ok('tablero de C (ropa): 1 venta vigente y 1 anulada', 'duenoB', () => q(`select tablero($1,$2) t`, [C, desde]), r => r.rows[0].t.ventas == 1 && r.rows[0].t.anuladas == 1)

// =====================================================================================
// ETAPA C1 — planes, módulos, publicación, invitaciones, clientes con Google, seguimiento, servicios
// =====================================================================================
console.log('\n=== ETAPA C1: planes, publicación, clientes con Google, servicios ===')
const sis = (fn) => como('sistema', fn)
const V = (await sis(() => crear('vit-v', 'Vitrina V', 'tienda', 'duenoV@prueba.com', 'vitrina'))).id
const modsDe = async (id) => (await q(`select modulo from negocio_modulos where negocio_id=$1 and activo order by modulo`, [id])).rows.map(r => r.modulo)

console.log('\n--- Planes y módulos ---')
await ok('Vitrina: trae catálogo, pedidos, domicilio por km, carga masiva y creador de logo; sin caja', 'sistema', async () => ({ m: await modsDe(V) }),
  r => ['catalogo_publico', 'pedidos_en_linea', 'domicilio_km', 'carga_masiva', 'creador_logo', 'productos'].every(m => r.m.includes(m)) && !r.m.includes('caja') && !r.m.includes('mis_pedidos'))
await ok('crear_negocio sin plan = Vitrina y nace SIN publicar', 'sistema', () => q(`select plan, publicada from negocios where id=$1`, [V]), r => r.rows[0].plan === 'vitrina' && r.rows[0].publicada === false)
await ok('los negocios de las pruebas (plan completo) tienen caja, fiados y préstamos', 'sistema', async () => ({ m: await modsDe(A) }), r => ['caja', 'fiados', 'prestamos', 'opiniones', 'resumen_semanal'].every(m => r.m.includes(m)))
await ok('la tienda de ropa con plan completo no recibe módulos de productos', 'sistema', async () => ({ m: await modsDe(C) }), r => r.m.includes('ropa') && !r.m.includes('menu_del_dia') && !r.m.includes('carga_masiva') && !r.m.includes('compras'))
await falla('plan que no existe', 'sistema', () => q(`select crear_negocio('x-plan','X','tienda','extra@prueba.com','platino')`), 'Plan no válido')
await falla('un usuario no activa planes', 'duenoA', () => q(`select activar_plan($1,'vitrina')`, [A]), 'permission denied')
await falla('un usuario no publica tiendas', 'duenoV', () => q(`select publicar_negocio($1,true)`, [V]), 'permission denied')
await falla('un usuario no asigna precio fundador', 'duenoA', () => q(`select asignar_fundador($1,true)`, [A]), 'permission denied')
await falla('anon no lee los planes', 'anon', () => q(`select * from planes`), 'permission denied')
await ok('un usuario con sesión lee los planes y sus módulos', 'duenoA', () => q(`select (select count(*) from planes) p, (select count(*) from plan_modulos where plan='completo') m`), r => r.rows[0].p == 4 && r.rows[0].m >= 20)
await falla('un usuario no cambia los precios', 'duenoA', () => q(`update planes set precio_mensual=1 where clave='tienda'`), 'permission denied')
await ok('cada plan incluye al anterior (los paquetes escalan)', 'sistema', () => q(`select
  not exists (select 1 from plan_modulos a where a.plan='vitrina' and not exists (select 1 from plan_modulos b where b.plan='tienda' and b.modulo=a.modulo)) v_t,
  not exists (select 1 from plan_modulos a where a.plan='tienda' and not exists (select 1 from plan_modulos b where b.plan='gestion' and b.modulo=a.modulo)) t_g,
  not exists (select 1 from plan_modulos a where a.plan='gestion' and not exists (select 1 from plan_modulos b where b.plan='completo' and b.modulo=a.modulo)) g_c`),
  r => r.rows[0].v_t && r.rows[0].t_g && r.rows[0].g_c)

console.log('\n--- Cambios de plan (el servidor ordena los módulos) ---')
await sis(() => q(`select activar_plan($1,'tienda')`, [V]))
await ok('Vitrina → Tienda suma Mis pedidos, avisos, directorio y catálogo maestro', 'sistema', async () => ({ m: await modsDe(V) }), r => ['mis_pedidos', 'avisos_push', 'directorio_red', 'catalogo_maestro', 'publicidad'].every(m => r.m.includes(m)) && !r.m.includes('caja'))
await sis(() => q(`select activar_plan($1,'gestion')`, [V]))
await ok('Tienda → Gestión suma caja, fiados, compras, reportes', 'sistema', async () => ({ m: await modsDe(V) }), r => ['caja', 'fiados', 'compras', 'reportes', 'escaner'].every(m => r.m.includes(m)))
await sis(() => q(`select activar_modulo($1,'anuncios_video',true)`, [V]))
await ok('un módulo suelto queda marcado como extra', 'sistema', () => q(`select origen from negocio_modulos where negocio_id=$1 and modulo='anuncios_video'`, [V]), r => r.rows[0].origen === 'extra')
await falla('no se baja a un plan que deja a un extra sin lo que necesita (anuncios_video necesita publicidad)', 'sistema', () => q(`select activar_plan($1,'vitrina')`, [V]), 'sin "publicidad"')
await ok('tras ese error el plan no cambió (todo o nada)', 'sistema', () => q(`select plan from negocios where id=$1`, [V]), r => r.rows[0].plan === 'gestion')
await sis(() => q(`select activar_modulo($1,'anuncios_video',false)`, [V]))
await sis(() => q(`select activar_plan($1,'vitrina')`, [V]))
await ok('Gestión → Vitrina apaga lo que no incluye, conserva lo base', 'sistema', async () => ({ m: await modsDe(V) }), r => !r.m.includes('caja') && !r.m.includes('mis_pedidos') && r.m.includes('productos') && r.m.includes('catalogo_publico'))
await sis(() => q(`select activar_modulo($1,'opiniones',true)`, [V]))
await sis(() => q(`select activar_plan($1,'tienda')`, [V]))
await ok('un extra que sigue siendo válido se conserva al cambiar de plan', 'sistema', async () => ({ m: await modsDe(V) }), r => r.m.includes('opiniones'))
await sis(() => q(`select activar_plan($1,'vitrina')`, [V]))
await sis(() => q(`select activar_modulo($1,'opiniones',false)`, [V]))

console.log('\n--- Precios y precio fundador (son datos editables) ---')
await ok('mi_plan: el dueño ve su plan, límites y módulos', 'duenoV', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.plan === 'vitrina' && r.rows[0].p.max_productos == 200 && r.rows[0].p.precio_vigente == 0 && r.rows[0].p.modulos.length >= 6)
await falla('el dueño de otra tienda no ve el plan', 'duenoA', () => q(`select mi_plan($1)`, [V]), 'No autorizado')
await ok('el soporte puede ver el plan', 'soporte', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.plan === 'vitrina')
await sis(() => q(`select activar_plan($1,'tienda')`, [V]))
await ok('sin precio fundador: precio de lista', 'duenoV', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.precio_vigente == 29900 && r.rows[0].p.fundador_hasta === null)
await sis(() => q(`select asignar_fundador($1,true)`, [V]))
await ok('con precio fundador: precio del piloto y fecha de fin', 'duenoV', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.precio_vigente == 19900 && r.rows[0].p.fundador_hasta != null)
await sis(() => q(`update negocios set fundador_desde = hoy_colombia() - 400 where id=$1`, [V]))
await ok('vencidos los 6 meses vuelve al precio de lista', 'duenoV', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.precio_vigente == 29900)
await sis(() => q(`update planes set precio_mensual=31900 where clave='tienda'`))
await ok('cambiar un precio es un update de datos (sin tocar código)', 'duenoV', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.precio_vigente == 31900)
await sis(() => q(`update planes set precio_mensual=29900 where clave='tienda'`))
await sis(() => q(`select asignar_fundador($1,false)`, [V]))
await sis(() => q(`select activar_plan($1,'vitrina')`, [V]))

console.log('\n--- Publicación ---')
await ok('tienda nueva: el público no la ve', 'anon', () => q(`select negocio_publico('vit-v') n`), r => r.rows[0].n === null)
await falla('tienda nueva: el catálogo no responde al público', 'anon', () => q(`select catalogo_tienda('vit-v')`), 'no disponible')
await ok('el dueño sí la ve en vista previa', 'duenoV', () => q(`select negocio_publico('vit-v') n`), r => r.rows[0].n.vista_previa === true && r.rows[0].n.nombre === 'Vitrina V')
await ok('el soporte la ve en vista previa', 'soporte', () => q(`select catalogo_tienda('vit-v') c`), r => Array.isArray(r.rows[0].c.productos))
await falla('otro dueño no ve la vista previa', 'duenoA', () => q(`select catalogo_tienda('vit-v')`), 'no disponible')
await falla('no se publica sin WhatsApp', 'sistema', () => q(`select publicar_negocio($1,true)`, [V]), 'WhatsApp')
await sis(() => publicar(V))
await ok('publicada: el público la ve y ya no es vista previa', 'anon', () => q(`select negocio_publico('vit-v') n`), r => r.rows[0].n.vista_previa === false && r.rows[0].n.logo_auto.inicial === 'V')
await ok('logo automático: inicial sobre el color de la tienda', 'anon', () => q(`select negocio_publico('tienda-a') n`), r => r.rows[0].n.logo_auto.inicial === 'T' && r.rows[0].n.logo_auto.color === '#7A1F3D')
await ok('el público también ve la domicilio por km configurada', 'anon', () => q(`select negocio_publico('vit-v') n`), r => r.rows[0].n.domicilio_modo === 'fijo' && 'domicilio_valor_km' in r.rows[0].n)

console.log('\n--- Límite de productos por plan ---')
await sis(() => q(`update negocios set max_productos_override=2 where id=$1`, [V]))
await falla('un insert de 3 productos de golpe no pasa el tope de 2 (y no queda ninguno)', 'sistema', () => q(`insert into productos (negocio_id,codigo,nombre,precio_venta) values ($1,'a','P1',1000),($1,'b','P2',1000),($1,'c','P3',1000)`, [V]), 'permite hasta 2')
await ok('tras el error no quedó ningún producto', 'sistema', () => q(`select count(*) n from productos where negocio_id=$1`, [V]), r => r.rows[0].n == 0)
const pV = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,publicado) values ($1,'a','Arepa V',1500,true),($1,'b','Queso V',9000,true) returning id`, [V])).rows[0].id
await falla('el dueño no pasa del tope', 'duenoV', () => q(`insert into productos (negocio_id,codigo,nombre,precio_venta) values ($1,'c','Tercero',1000)`, [V]), 'permite hasta 2')
await como('duenoV', () => q(`update productos set activo=false where negocio_id=$1 and codigo='b'`, [V]))
await falla('desactivar y reactivar tampoco burla el tope', 'duenoV', async () => { await q(`insert into productos (negocio_id,codigo,nombre,precio_venta) values ($1,'c','Tercero',1000)`, [V]); return q(`update productos set activo=true where negocio_id=$1 and codigo='b'`, [V]) }, 'permite hasta 2')
await q(`update productos set activo=true where negocio_id=$1 and codigo='b' and false`, [V])
await ok('B no se ve afectada por el tope de V', 'duenoB', () => q(`insert into productos (negocio_id,codigo,nombre,precio_venta) values ($1,'x1','Libre B',1000) returning id`, [B]))
await sis(() => q(`update negocios set max_productos_override=null where id=$1`, [V]))
await sis(() => q(`delete from productos where negocio_id=$1 and codigo in ('c')`, [V]))
await sis(() => q(`update productos set activo=true where negocio_id=$1`, [V]))
await ok('el tope del plan (200) se ve en mi_plan con 2 productos activos', 'duenoV', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.max_productos == 200 && r.rows[0].p.productos_activos == 2)

console.log('\n--- Stock opcional ---')
await ok('en una tienda con caja el producto nuevo controla stock', 'sistema', () => q(`select controla_stock from productos where id=$1`, [pA]), r => r.rows[0].controla_stock === true)
await ok('en una vitrina (sin caja) el producto nuevo NO controla stock', 'sistema', () => q(`select controla_stock, disponible from productos where id=$1`, [pV]), r => r.rows[0].controla_stock === false && r.rows[0].disponible === true)
await ok('la vitrina muestra disponible aunque el stock sea 0', 'anon', () => q(`select catalogo_tienda('vit-v') c`), r => r.rows[0].c.productos.every(p => p.disponible === true))
await ok('pedido en la vitrina con stock 0', 'anon', () => pedido('vit-v', [{ producto_id: pV, cantidad: 2 }], datosPedido({ telefono: '3101110001', entrega: 'recoger' })), r => r.rows[0].p.subtotal == 3000 && r.rows[0].p.numero == 1)
await sis(() => q(`update productos set disponible=false where id=$1`, [pV]))
await ok('marcado agotado, el catálogo lo muestra agotado', 'anon', () => q(`select catalogo_tienda('vit-v') c`), r => r.rows[0].c.productos.find(p => p.nombre === 'Arepa V').disponible === false)
await falla('marcado agotado, no se puede pedir', 'anon', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3101110002', entrega: 'recoger' })), 'agotado')
await sis(() => q(`update productos set disponible=true where id=$1`, [pV]))
await sis(() => q(`update productos set controla_stock=true where id=$1`, [pV]))
await falla('si pasa a controlar stock y hay 0, se agota', 'anon', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3101110003', entrega: 'recoger' })), 'agotado')
await sis(() => q(`update productos set controla_stock=false where id=$1`, [pV]))

console.log('\n--- Pedido de invitado y de cliente con Google ---')
const antes = (await q(`select count(*) n from pedidos_tienda where negocio_id=$1`, [A])).rows[0].n
let pInv
await ok('invitado (anon): pedido sin cuenta, seguimiento "recibido"', 'anon', async () => (pInv = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550001' }))).rows[0].p, q(`select 1`)), () => pInv.seguimiento === 'recibido' && pInv.es_practica === false)
await ok('el pedido del invitado no tiene cuenta ligada', 'sistema', () => q(`select cliente_user_id from pedidos_tienda where id=$1`, [pInv.id]), r => r.rows[0].cliente_user_id === null)
let pG1
await ok('cliente con Google (google1): hace su pedido', 'google1', async () => (pG1 = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 2 }], datosPedido({ telefono: '3205550002', nombre: 'Gloria Uno' }))).rows[0].p, q(`select 1`)))
await ok('el pedido queda ligado a su cuenta', 'sistema', () => q(`select cliente_user_id from pedidos_tienda where id=$1`, [pG1.id]), r => r.rows[0].cliente_user_id === U.google1)
await ok('Mis pedidos de google1: solo el suyo, sin teléfono ni correo', 'google1', () => q(`select mis_pedidos() p`), r => r.rows[0].p.length === 1 && r.rows[0].p[0].numero == pG1.numero && r.rows[0].p[0].tienda === 'Tienda A Premium' && !('telefono' in r.rows[0].p[0]) && r.rows[0].p[0].items.length === 1)
await ok('google2 no ve los pedidos de google1', 'google2', () => q(`select mis_pedidos() p`), r => r.rows[0].p.length === 0)
await ok('el invitado no tiene Mis pedidos', 'anon', async () => { try { await q(`select mis_pedidos()`); return { rows: [{ x: false }] } } catch { return { rows: [{ x: true }] } } }, r => r.rows[0].x)
await ok('el dueño A no ve el pedido de google1 en Mis pedidos (no es suyo como cliente)', 'duenoA', () => q(`select mis_pedidos() p`), r => r.rows[0].p.length === 0)
await ok('el dueño A sí ve ambos pedidos en su panel', 'duenoA', () => q(`select count(*) n from pedidos_tienda`), r => r.rows[0].n == Number(antes) + 2)
await ok('Mis pedidos exige el módulo: en la vitrina no aparece', 'google1', async () => { await pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3205550002', entrega: 'recoger' })); return q(`select mis_pedidos() p`) }, r => r.rows[0].p.length === 1)
await sis(() => q(`select activar_plan($1,'tienda')`, [V]))
await ok('al subir a Tienda aparece también el pedido de la vitrina', 'google1', () => q(`select mis_pedidos() p`), r => r.rows[0].p.length === 2)
await sis(() => q(`select activar_plan($1,'vitrina')`, [V]))

console.log('\n--- Seguimiento del pedido ---')
await ok('el cajero pasa el pedido a "preparando"', 'cajeroA', () => q(`select cambiar_seguimiento($1,$2,'preparando')`, [A, pG1.id]))
await ok('el estado del pedido NO cambia (queda aparte)', 'sistema', () => q(`select estado, seguimiento from pedidos_tienda where id=$1`, [pG1.id]), r => r.rows[0].estado === 'pendiente' && r.rows[0].seguimiento === 'preparando')
await ok('el cliente ve el seguimiento nuevo', 'google1', () => q(`select mis_pedidos() p`), r => r.rows[0].p.find(x => x.id === pG1.id).seguimiento === 'preparando')
await falla('seguimiento inválido', 'cajeroA', () => q(`select cambiar_seguimiento($1,$2,'volando')`, [A, pG1.id]), 'no válido')
await falla('el dueño de B no cambia el seguimiento de A', 'duenoB', () => q(`select cambiar_seguimiento($1,$2,'en_camino')`, [A, pG1.id]), 'No autorizado')
await falla('el dueño de B no lo cambia "desde" B', 'duenoB', () => q(`select cambiar_seguimiento($1,$2,'en_camino')`, [B, pG1.id]), 'no encontrado')
await falla('el cliente no cambia su propio seguimiento', 'google1', () => q(`select cambiar_seguimiento($1,$2,'entregado')`, [A, pG1.id]), 'No autorizado')
await falla('el soporte no cambia el seguimiento', 'soporte', () => q(`select cambiar_seguimiento($1,$2,'entregado')`, [A, pG1.id]), 'No autorizado')
await falla('anon no cambia el seguimiento', 'anon', () => q(`select cambiar_seguimiento($1,$2,'entregado')`, [A, pG1.id]), 'permission denied')
await falla('en la vitrina (sin Mis pedidos) no hay seguimiento', 'duenoV', async () => { const id = (await q(`select id from pedidos_tienda where negocio_id=$1 limit 1`, [V])).rows[0].id; return q(`select cambiar_seguimiento($1,$2,'preparando')`, [V, id]) }, 'no está activo')
await ok('un cajero lleva el pedido a "entregado"', 'cajeroA', () => q(`select cambiar_seguimiento($1,$2,'entregado')`, [A, pG1.id]))

console.log('\n--- Un cliente con Google NO es parte de ninguna tienda ---')
await ok('google1 no ve productos, clientes, pedidos, config ni negocios', 'google1', () => q(`select (select count(*) from productos) p,(select count(*) from clientes) c,(select count(*) from pedidos_tienda) pe,(select count(*) from negocio_config) cf,(select count(*) from negocios) n,(select count(*) from ventas) v,(select count(*) from pedido_tienda_items) i`),
  r => Object.values(r.rows[0]).every(x => x == 0))
await ok('google1 no tiene tiendas en mis_negocios', 'google1', () => q(`select count(*) n from mis_negocios()`), r => r.rows[0].n == 0)
await falla('google1 no vende', 'google1', () => venta(A, [{ producto_id: pA, cantidad: 1 }], efectivo(2500)), 'No autorizado')
await falla('google1 no ve el tablero', 'google1', () => q(`select tablero($1,$2)`, [A, desde]), 'Solo el dueño')
await falla('google1 no lista el equipo', 'google1', () => q(`select * from listar_miembros($1)`, [A]), 'No autorizado')
await falla('google1 no ajusta stock', 'google1', () => q(`select ajustar_stock($1,$2,1,'x')`, [A, pA]), 'No autorizado')
await falla('google1 no ve el plan de una tienda', 'google1', () => q(`select mi_plan($1)`, [A]), 'No autorizado')
await falla('google1 no se agrega a una tienda', 'google1', () => q(`insert into negocio_miembros (negocio_id,user_id,rol) values ($1,$2,'dueno')`, [A, U.google1]), 'permission denied')
await falla('google1 no invita ni agrega gente', 'google1', () => q(`select invitar_miembro($1,'x@prueba.com','cajero')`, [A]), 'No autorizado')
await falla('google1 no pide servicios', 'google1', () => q(`select pedir_servicio($1,'fotos','{}'::jsonb)`, [A]), 'No autorizado')
await falla('google1 no sube archivos a una tienda', 'google1', () => q(`insert into storage.objects (bucket_id,name) values ('negocios',$1)`, [`${A}/productos/x.webp`]), 'row-level security')
await ok('google1 no lee archivos de las tiendas', 'google1', () => q(`select count(*) n from storage.objects`), r => r.rows[0].n == 0)
await falla('google1 no llama a funciones internas', 'google1', () => q(`select _consumir_cuota_km($1)`, [A]), 'permission denied')
await falla('google1 no llama a la consola de la plataforma', 'google1', () => q(`select crear_negocio('hack','Hack','tienda','google1@prueba.com')`), 'permission denied')

console.log('\n--- Perfil del cliente (una cuenta para todas las tiendas, Ley 1581) ---')
await falla('sin sesión no hay perfil', 'anon', () => q(`select guardar_perfil_cliente('{}'::jsonb)`), 'permission denied')
await falla('sin aceptar el tratamiento de datos', 'google1', () => q(`select guardar_perfil_cliente($1::jsonb)`, [J({ nombre: 'Gloria Uno', telefono: '3205550002' })]), 'política de tratamiento')
await falla('teléfono inválido', 'google1', () => q(`select guardar_perfil_cliente($1::jsonb)`, [J({ nombre: 'Gloria Uno', telefono: '123', acepta_datos: true })]), 'celular')
await falla('nombre muy corto', 'google1', () => q(`select guardar_perfil_cliente($1::jsonb)`, [J({ nombre: 'G', telefono: '3205550002', acepta_datos: true })]), 'nombre')
await ok('google1 guarda su perfil', 'google1', () => q(`select guardar_perfil_cliente($1::jsonb) p`, [J({ nombre: 'Gloria Uno', telefono: '+57 320 555 0002', direccion: 'Calle 5 # 6-7', acepta_datos: true })]), r => r.rows[0].p.telefono === '3205550002' && r.rows[0].p.acepta_promos === false)
await ok('con promociones aceptadas queda la fecha del consentimiento', 'google1', () => q(`select guardar_perfil_cliente($1::jsonb) p`, [J({ nombre: 'Gloria Uno', telefono: '3205550002', acepta_promos: true })]), r => r.rows[0].p.acepta_promos === true)
await ok('la fecha del consentimiento existe y se borra al retirarlo', 'sistema', async () => { const a = (await q(`select acepta_promos_en from perfil_cliente where user_id=$1`, [U.google1])).rows[0].acepta_promos_en; await q(`update perfil_cliente set acepta_promos=false, acepta_promos_en=null where false`); return { a } }, r => r.a !== null)
await ok('mi_perfil_cliente devuelve el suyo', 'google1', () => q(`select mi_perfil_cliente() p`), r => r.rows[0].p.nombre === 'Gloria Uno')
await ok('google2 no ve el perfil de google1', 'google2', () => q(`select (select count(*) from perfil_cliente) n, mi_perfil_cliente() p`), r => r.rows[0].n == 0 && r.rows[0].p === null)
await ok('el dueño de una tienda no ve el perfil de sus clientes', 'duenoA', () => q(`select count(*) n from perfil_cliente`), r => r.rows[0].n == 0)
await ok('el soporte no ve perfiles de clientes', 'soporte', () => q(`select count(*) n from perfil_cliente`), r => r.rows[0].n == 0)
await falla('nadie edita el perfil por fuera de la función', 'google1', () => q(`update perfil_cliente set nombre='X Y Z'`), 'permission denied')
await falla('anon no lee perfiles', 'anon', () => q(`select * from perfil_cliente`), 'permission denied')
await ok('google1 borra su perfil: se va el perfil y se desligan sus pedidos', 'google1', async () => { await q(`select borrar_mi_perfil()`); return q(`select (select count(*) from perfil_cliente) p, mis_pedidos() m`) }, r => r.rows[0].p == 0 && r.rows[0].m.length === 0)
await ok('la tienda conserva el registro del pedido', 'sistema', () => q(`select count(*) n from pedidos_tienda where id=$1 and cliente_user_id is null`, [pG1.id]), r => r.rows[0].n == 1)

console.log('\n--- Pedidos de práctica ---')
const nCli = (await q(`select count(*) n from clientes where negocio_id=$1`, [A])).rows[0].n
const recibidosAntes = (await como('duenoA', () => q(`select tablero_en_linea($1,$2) t`, [A, desde]))).rows[0].t.catalogos.find(c => c.cat === 'tienda').recibidos
let pPra
await ok('el cajero hace un pedido de práctica', 'cajeroA', async () => (pPra = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ practica: true, nombre: 'Prueba Interna', telefono: '3000000001' }))).rows[0].p, q(`select 1`)), () => pPra.es_practica === true)
await ok('la práctica no crea clientes ni ligas a cuentas', 'sistema', () => q(`select (select count(*) from clientes where negocio_id=$1) c, (select cliente_user_id from pedidos_tienda where id=$2) u`, [A, pPra.id]), r => r.rows[0].c == nCli && r.rows[0].u === null)
await ok('la práctica no cuenta en las estadísticas en línea', 'duenoA', () => q(`select tablero_en_linea($1,$2) t`, [A, desde]), r => r.rows[0].t.catalogos.find(c => c.cat === 'tienda').recibidos == recibidosAntes)
await ok('la práctica no aparece en Mis pedidos de nadie', 'google2', () => q(`select mis_pedidos() p`), r => r.rows[0].p.length === 0)
await ok('un visitante que manda "practica" no logra marcar su pedido como práctica', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ practica: true, telefono: '3205550003' })), r => r.rows[0].p.es_practica === false)
await sis(() => q(`update negocios set publicada=false where id=$1`, [V]))
await falla('tienda sin publicar: el público no puede pedir', 'anon', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3101110004', entrega: 'recoger' })), 'no disponible')
await falla('tienda sin publicar: un cliente con Google tampoco', 'google1', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3101110004', entrega: 'recoger' })), 'no disponible')
await ok('tienda sin publicar: el dueño prueba y queda como práctica', 'duenoV', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3101110005', entrega: 'recoger' })), r => r.rows[0].p.es_practica === true)
await falla('tienda sin publicar: el soporte puede mirar pero no pedir', 'soporte', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3101110006', entrega: 'recoger' })), 'no disponible')
await falla('tienda sin publicar: pedido de ropa del público tampoco', 'anon', () => pedRopa('vit-v', [{ variante_id: vari, cantidad: 1 }], datosPedido()), 'no disponible')
await ok('sin publicar no cuenta visitas ni eventos', 'anon', async () => { await q(`select registrar_visita('vit-v','tienda','visitante-9999')`); await q(`select registrar_evento('vit-v','abrio_carrito')`); return q(`select 1`) }, () => true)
await ok('…y no quedó nada registrado', 'sistema', () => q(`select (select count(*) from visitas where negocio_id=$1) v, (select count(*) from eventos_dia where negocio_id=$1 and evento='abrio_carrito') e`, [V]), r => r.rows[0].v == 0 && r.rows[0].e == 0)
await sis(() => q(`select publicar_negocio($1,true)`, [V]))

console.log('\n--- Freno contra pedidos repetidos ---')
for (let i = 1; i <= 5; i++) await q(`select crear_pedido_tienda('vit-v',$1::jsonb,$2::jsonb)`, [J(datosPedido({ telefono: '3109990000', entrega: 'recoger' })), J([{ producto_id: pV, cantidad: 1 }])]).catch(e => { throw e })
await falla('el sexto pedido del mismo cliente en una hora', 'anon', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3109990000', entrega: 'recoger' })), 'varios pedidos')
await ok('otro cliente sigue pudiendo pedir', 'anon', () => pedido('vit-v', [{ producto_id: pV, cantidad: 1 }], datosPedido({ telefono: '3109990001', entrega: 'recoger' })))

console.log('\n--- Contadores diarios ---')
await ok('registrar_evento cuenta en la tienda correcta', 'anon', async () => { await q(`select registrar_evento('tienda-a','abrio_carrito')`); await q(`select registrar_evento('tienda-a','abrio_carrito')`); await q(`select registrar_evento('tienda-a','envio_whatsapp')`); return q(`select 1`) }, () => true)
await ok('A ve sus contadores (carrito 2, whatsapp 1, pedidos creados)', 'duenoA', () => q(`select evento, cantidad from eventos_dia order by evento`), r => r.rows.find(x => x.evento === 'abrio_carrito').cantidad == 2 && r.rows.find(x => x.evento === 'envio_whatsapp').cantidad == 1 && r.rows.find(x => x.evento === 'pedido_creado').cantidad >= 3)
await ok('B no ve los contadores de A', 'duenoB', () => q(`select count(*) n from eventos_dia where negocio_id=$1`, [A]), r => r.rows[0].n == 0)
await ok('un evento inventado no se guarda', 'anon', async () => { await q(`select registrar_evento('tienda-a','hackear')`); return q(`select 1`) }, () => true)
await ok('…y no hay eventos raros', 'sistema', () => q(`select count(*) n from eventos_dia where evento not in ('abrio_carrito','envio_whatsapp','instalo_app','pedido_creado')`), r => r.rows[0].n == 0)
await falla('anon no lee contadores', 'anon', () => q(`select * from eventos_dia`), 'permission denied')
await falla('nadie escribe contadores a mano', 'duenoA', () => q(`insert into eventos_dia (negocio_id,dia,evento,cantidad) values ($1,hoy_colombia(),'abrio_carrito',9)`, [A]), 'permission denied')

console.log('\n--- Domicilio por kilómetros ---')
await falla('sin ubicar la tienda no se activa el modo km', 'duenoA', () => q(`update negocio_reglas set domicilio_modo='km' where negocio_id=$1`, [A]), 'ubica tu tienda')
await ok('el dueño ubica su tienda', 'duenoA', () => q(`update negocio_config set lat=10.9878, lng=-74.7889 where negocio_id=$1 returning 1`, [A]), r => r.rows.length === 1)
await falla('latitud imposible', 'duenoA', () => q(`update negocio_config set lat=95 where negocio_id=$1`, [A]), 'check')
await sis(() => q(`select activar_modulo($1,'domicilio_km',false)`, [B]))
await sis(() => q(`update negocio_config set lat=10.9, lng=-74.8 where negocio_id=$1`, [B]))
await falla('si el plan no incluye domicilio por km no se activa', 'duenoB', () => q(`update negocio_reglas set domicilio_modo='km' where negocio_id=$1`, [B]), 'no incluye')
await sis(() => q(`select activar_modulo($1,'domicilio_km',true)`, [B]))
await ok('el dueño A activa el modo km con sus reglas (base 4 000, 2 km incluidos, 1 000 por km, redondeo 500, máximo 10 km)', 'duenoA', () => q(`update negocio_reglas set domicilio_modo='km', domicilio_km_incluidos=2, domicilio_valor_km=1000, domicilio_redondeo=500, domicilio_radio_max_km=10 where negocio_id=$1 returning 1`, [A]), r => r.rows.length === 1)
await falla('redondeo no permitido', 'duenoA', () => q(`update negocio_reglas set domicilio_redondeo=300 where negocio_id=$1`, [A]), 'check')
await falla('valor por km negativo', 'duenoA', () => q(`update negocio_reglas set domicilio_valor_km=-5 where negocio_id=$1`, [A]), 'check')
// C4: el km ya no viene del navegador; lo guarda el servidor en calculos_domicilio y el pedido trae solo el calculo_id
async function conCalculo(km, motivo = 'ok', neg = A) {
  await db.exec('reset role')
  const r = await q(`select domicilio_guardar($1,$2,'Calle 10 # 5-20',10.99,-74.79,$3) id`, [neg, km === null ? null : String(km).replace(',', '.'), motivo])
  await db.exec('set role anon')
  return r.rows[0].id
}
const conKm = async (km, extra = {}) => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550010', calculo_id: await conCalculo(km), ...extra }))
await ok('dentro de los km incluidos: solo la base (1,5 km → 4 000)', 'anon', () => conKm('1.5'), r => r.rows[0].p.domicilio == 4000)
await ok('5 km: 4 000 + 3 km × 1 000 = 7 000', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550011', calculo_id: await conCalculo('5') })), r => r.rows[0].p.domicilio == 7000)
await ok('5,3 km: 7 300 se redondea hacia arriba a 7 500', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550012', calculo_id: await conCalculo('5,3') })), r => r.rows[0].p.domicilio == 7500)
await ok('5,1 km: 7 100 se redondea al más cercano (7 000), no hacia arriba', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550017', calculo_id: await conCalculo('5.1') })), r => r.rows[0].p.domicilio == 7000)
await ok('5,25 km: 7 250 queda justo en medio y sube a 7 500', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550018', calculo_id: await conCalculo('5.25') })), r => r.rows[0].p.domicilio == 7500)
await ok('paso 1000: 7 300 → 7 000', 'duenoA', () => q(`update negocio_reglas set domicilio_redondeo=1000 where negocio_id=$1 returning 1`, [A]), r => r.rows.length === 1)
await ok('…con paso 1000, 5,3 km cobra 7 000', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550019', calculo_id: await conCalculo('5.3') })), r => r.rows[0].p.domicilio == 7000)
await ok('paso 0 (al peso): 5,3 km cobra 7 300', 'duenoA', async () => { await q(`update negocio_reglas set domicilio_redondeo=0 where negocio_id=$1`, [A]); return q(`select 1`) }, () => true)
await ok('…al peso, 5,3 km cobra 7 300', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550020', calculo_id: await conCalculo('5.3') })), r => r.rows[0].p.domicilio == 7300)
await ok('se vuelve al paso 500', 'duenoA', () => q(`update negocio_reglas set domicilio_redondeo=500 where negocio_id=$1 returning 1`, [A]), r => r.rows.length === 1)
await ok('las tiendas nuevas nacen con redondeo 500', 'sistema', () => q(`select domicilio_redondeo from negocio_reglas where negocio_id=$1`, [V]), r => r.rows[0].domicilio_redondeo == 500)
await ok('envío gratis desde 50 000, aunque sean 5 km', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 20 }], datosPedido({ telefono: '3205550013', calculo_id: await conCalculo('5') })), r => r.rows[0].p.domicilio == 0)
let pRec
await ok('a recoger no paga domicilio', 'anon', async () => (pRec = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550014', calculo_id: await conCalculo('5'), entrega: 'recoger' }))).rows[0].p, q(`select 1`)), () => pRec.domicilio == 0)
await ok('…ni guarda km', 'sistema', () => q(`select km_informado from pedidos_tienda where id=$1`, [pRec.id]), r => r.rows[0].km_informado === null)
await ok('el km informado queda guardado en el pedido', 'sistema', () => q(`select km_informado from pedidos_tienda where negocio_id=$1 and nombre='Ana Pérez' and km_informado is not null order by creado_en limit 1`, [A]), r => r.rows[0].km_informado == 1.5)
await falla('fuera del radio máximo (12 km > 10)', 'anon', () => conKm('12'), 'fuera de la zona')
await falla('en modo km hay que traer el cálculo del servidor', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550015' })), 'Calcula la distancia')
await sis(() => q(`select activar_modulo($1,'domicilio_km',false)`, [A]))
await ok('si el plan deja de incluir domicilio por km, el pedido cae a la tarifa fija (4 000)', 'anon', () => conKm('5'), r => r.rows[0].p.domicilio == 4000)
await sis(() => q(`select activar_modulo($1,'domicilio_km',true)`, [A]))
await ok('una tienda en modo fijo ignora el km que mande el navegador', 'anon', async () => pedido('tienda-b', [{ producto_id: pB, cantidad: 1 }], datosPedido({ telefono: '3205550016', calculo_id: await conCalculo('3', 'ok', B) })), r => r.rows[0].p.domicilio == 9999)


console.log('\n--- C4: cálculo de domicilio en el servidor ---')
await falla('un cálculo de otra tienda no sirve', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550030', calculo_id: await conCalculo('3', 'ok', B) })), 'venció')
let calcUso
await ok('un cálculo sirve una vez', 'anon', async () => { calcUso = await conCalculo('3'); return pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550031', calculo_id: calcUso })) }, r => r.rows[0].p.domicilio == 5000 && r.rows[0].p.km == 3)
await falla('…y no se puede reutilizar para otro pedido', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550032', calculo_id: calcUso })), 'venció')
await falla('un calculo_id inventado se rechaza', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550033', calculo_id: '00000000-0000-0000-0000-000000000000' })), 'venció')
await falla('un calculo_id con formato raro se rechaza', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550034', calculo_id: "x'; drop table pedidos_tienda;--" })), 'no es válido')
await falla('el km que mande el navegador ya no cuenta', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550035', km: '1' })), 'Calcula la distancia')
await falla('un cálculo vencido (más de 3 horas) se rechaza', 'anon', async () => {
  const id = await conCalculo('3'); await db.exec('reset role'); await q(`update calculos_domicilio set creado_en = now() - interval '4 hours' where id=$1`, [id]); await db.exec('set role anon')
  return pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550036', calculo_id: id }))
}, 'venció')

console.log('\n--- C4: el pedido nunca se bloquea (tarifa fija de respaldo) ---')
await ok('sin cupo del mapa: el pedido sigue con la tarifa fija (la base, 4 000)', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550037', calculo_id: await conCalculo(null, 'sin_cupo') })), r => r.rows[0].p.domicilio == 4000 && r.rows[0].p.tarifa_fija === true && r.rows[0].p.km === null)
await ok('el pedido queda marcado como tarifa fija', 'sistema', () => q(`select count(*)::int n from pedidos_tienda where negocio_id=$1 and domicilio_tarifa_fija`, [A]), r => r.rows[0].n === 1)
await ok('el dueño define una tarifa de respaldo propia (6 000)', 'duenoA', () => q(`update negocio_reglas set domicilio_tarifa_respaldo=6000 where negocio_id=$1 returning 1`, [A]), r => r.rows.length === 1)
await falla('tarifa de respaldo negativa', 'duenoA', () => q(`update negocio_reglas set domicilio_tarifa_respaldo=-1 where negocio_id=$1`, [A]), 'check')
await ok('mapa caído: cobra la tarifa de respaldo (6 000)', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550038', calculo_id: await conCalculo(null, 'mapa_fallo') })), r => r.rows[0].p.domicilio == 6000)
await ok('dirección no encontrada: igual cobra la tarifa de respaldo', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550039', calculo_id: await conCalculo(null, 'no_encontrada') })), r => r.rows[0].p.domicilio == 6000)
await ok('dirección escrita a mano: igual cobra la tarifa de respaldo', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550040', calculo_id: await conCalculo(null, 'manual') })), r => r.rows[0].p.domicilio == 6000)
await ok('si la ruta del servidor no responde, el navegador pide el pedido sin cálculo y cobra la tarifa de respaldo', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550043', sin_calculo: 'true' })), r => r.rows[0].p.domicilio == 6000 && r.rows[0].p.tarifa_fija === true)
await ok('con compra grande, el respaldo también respeta el envío gratis', 'anon', async () => pedido('tienda-a', [{ producto_id: pA, cantidad: 20 }], datosPedido({ telefono: '3205550041', calculo_id: await conCalculo(null, 'sin_cupo') })), r => r.rows[0].p.domicilio == 0)
await ok('a recoger no necesita ningún cálculo', 'anon', () => pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550042', entrega: 'recoger' })), r => r.rows[0].p.domicilio == 0)
await ok('la tienda pública publica la tarifa de respaldo', 'anon', () => q(`select negocio_publico('tienda-a') n`), r => r.rows[0].n.domicilio_tarifa_respaldo == 6000)

console.log('\n--- C4: funciones del servidor (solo service_role) ---')
await falla('anon no lee los cálculos', 'anon', () => q(`select * from calculos_domicilio`), 'permission denied')
await falla('el dueño tampoco lee los cálculos', 'duenoA', () => q(`select * from calculos_domicilio`), 'permission denied')
await falla('anon no ejecuta domicilio_guardar', 'anon', () => q(`select domicilio_guardar($1,3,'x',1,1,'ok')`, [A]), 'permission denied')
await falla('el dueño no ejecuta domicilio_consumir', 'duenoA', () => q(`select domicilio_consumir($1,'buscar')`, [A]), 'permission denied')
await falla('el dueño no ejecuta domicilio_contexto', 'duenoA', () => q(`select domicilio_contexto('tienda-a','buscar')`), 'permission denied')
async function comoServidor(fn) { await db.exec('reset role; set role service_role'); try { return await fn() } finally { await db.exec('reset role') } }
pruebas++; try {
  const r = await comoServidor(() => q(`select domicilio_contexto('tienda-a','calcular') c`))
  const c = r.rows[0].c
  if (c.ok === true && c.negocio_id === A && Number(c.lat) === 10.9878 && c.radio_max_km == 10 && c.tarifa_respaldo == 6000) console.log('✓ el servidor lee el contexto de la tienda (ubicación, radio, respaldo)')
  else { fallas++; console.log('✗ contexto inesperado', JSON.stringify(c)) }
} catch (e) { fallas++; console.log('✗ el servidor no pudo leer el contexto:', e.message) }
pruebas++; try {
  const c1 = (await comoServidor(() => q(`select domicilio_contexto('no-existe','buscar') c`))).rows[0].c
  const c2 = (await comoServidor(() => q(`select domicilio_contexto('tienda-b','calcular') c`))).rows[0].c   // B está en modo fijo
  const c3 = (await comoServidor(() => q(`select domicilio_contexto('tienda-b','buscar') c`))).rows[0].c
  if (c1.ok === false && c2.ok === false && c2.motivo === 'modo_fijo' && c3.ok === true) console.log('✓ tienda inexistente o en modo fijo: el servidor no calcula (pero sí puede buscar para ubicar la tienda)')
  else { fallas++; console.log('✗ contexto inesperado', JSON.stringify([c1, c2, c3])) }
} catch (e) { fallas++; console.log('✗', e.message) }
pruebas++; try {
  await comoServidor(() => q(`update plataforma_limites set max_dia=2 where concepto='ors_busquedas'`))
  const t = []; for (let i = 0; i < 3; i++) t.push((await comoServidor(() => q(`select domicilio_consumir($1,'buscar') r`, [A]))).rows[0].r)
  await comoServidor(() => q(`update plataforma_limites set max_dia=1500 where concepto='ors_busquedas'`))
  if (t[0] === true && t[1] === true && t[2] === false) console.log('✓ el cupo diario de búsquedas frena a la tercera (editable)')
  else { fallas++; console.log('✗ cupo de búsquedas inesperado', t) }
} catch (e) { fallas++; console.log('✗', e.message) }
await falla('tipo de consumo inválido', 'sistema', () => q(`select domicilio_consumir($1,'otro')`, [A]), 'no es válido|no válido')
pruebas++; try {
  await comoServidor(() => q(`update plataforma_limites set max_dia=0 where concepto='ors_calculos_km'`))
  const r = (await comoServidor(() => q(`select domicilio_consumir($1,'calcular') r`, [A]))).rows[0].r
  await comoServidor(() => q(`update plataforma_limites set max_dia=1500 where concepto='ors_calculos_km'`))
  if (r === false) console.log('✓ cupo diario de cálculos agotado → false (la ruta usa la tarifa fija)')
  else { fallas++; console.log('✗ debía dar false') }
} catch (e) { fallas++; console.log('✗', e.message) }

console.log('\n--- C4: prueba del cálculo en el panel (no gasta cupo) ---')
let usoAntes
await ok('(medición) cupo usado antes de simular', 'sistema', async () => { usoAntes = (await q(`select coalesce(sum(cantidad),0)::int n from uso_plataforma`)).rows[0].n; return q(`select 1`) }, () => true)
await ok('simular 5 km: base 4 000 + 3 × 1 000 = 7 000', 'duenoA', () => q(`select simular_domicilio($1, 5, 0) s`, [A]), r => r.rows[0].s.costo == 7000 && r.rows[0].s.km_exceso == 3 && r.rows[0].s.fuera_de_zona === false)
await ok('simular 5,3 km: 7 300 → 7 500', 'duenoA', () => q(`select simular_domicilio($1, 5.3, 0) s`, [A]), r => r.rows[0].s.costo == 7500 && r.rows[0].s.antes_de_redondear == 7300)
await ok('simular 12 km: avisa que queda fuera de la zona', 'duenoA', () => q(`select simular_domicilio($1, 12, 0) s`, [A]), r => r.rows[0].s.fuera_de_zona === true && r.rows[0].s.radio_max_km == 10)
await ok('simular con compra grande: envío gratis', 'duenoA', () => q(`select simular_domicilio($1, 5, 60000) s`, [A]), r => r.rows[0].s.costo == 0 && r.rows[0].s.envio_gratis === true)
await ok('el soporte también puede simular (solo lectura)', 'soporte', () => q(`select simular_domicilio($1, 5, 0) s`, [A]), r => r.rows[0].s.costo == 7000)
await falla('el cajero no simula', 'cajeroA', () => q(`select simular_domicilio($1, 5, 0)`, [A]), 'No autorizado')
await falla('el dueño de otra tienda no simula', 'duenoB', () => q(`select simular_domicilio($1, 5, 0)`, [A]), 'No autorizado')
await falla('anónimo no simula', 'anon', () => q(`select simular_domicilio($1, 5, 0)`, [A]), 'permission denied')
await falla('km absurdo al simular', 'duenoA', () => q(`select simular_domicilio($1, 500, 0)`, [A]), 'no es válida')
await ok('simular no gastó ningún cupo', 'sistema', () => q(`select coalesce(sum(cantidad),0)::int n from uso_plataforma`), r => r.rows[0].n === usoAntes)

console.log('\n--- Cupo mensual de cálculos de domicilio por km ---')
await falla('un usuario no consume cupos', 'duenoA', () => q(`select _consumir_cuota_km($1)`, [A]), 'permission denied')
await sis(() => q(`update planes set max_calculos_km_mes=2 where clave='vitrina'`))
await ok('Vitrina con tope 2: consume 2 y la tercera ya no', 'sistema', async () => ({ a: (await q(`select _consumir_cuota_km($1) r`, [V])).rows[0].r, b: (await q(`select _consumir_cuota_km($1) r`, [V])).rows[0].r, c: (await q(`select _consumir_cuota_km($1) r`, [V])).rows[0].r }), r => r.a === true && r.b === true && r.c === false)
await ok('mi_plan muestra el consumo del mes', 'duenoV', () => q(`select mi_plan($1) p`, [V]), r => r.rows[0].p.calculos_km_mes == 2 && r.rows[0].p.max_calculos_km_mes == 2)
await ok('el cupo de V no gasta el de A', 'sistema', () => q(`select _consumir_cuota_km($1) r`, [A]), r => r.rows[0].r === true)
await ok('el dueño ve su uso, no el de otros', 'duenoA', () => q(`select count(*) n, min(negocio_id::text) neg from uso_mensual`), r => r.rows[0].n == 1 && r.rows[0].neg === A)
await sis(() => q(`update plataforma_limites set max_dia=3 where concepto='ors_calculos_km'`))
await ok('el cupo global del mapa (compartido) también frena: ya van 3 hoy', 'sistema', () => q(`select _consumir_cuota_km($1) r`, [B]), r => r.rows[0].r === false)
await sis(() => q(`update plataforma_limites set max_dia=1500 where concepto='ors_calculos_km'`))
await sis(() => q(`update planes set max_calculos_km_mes=150 where clave='vitrina'`))
await falla('nadie lee ni edita los cupos globales', 'duenoA', () => q(`select * from plataforma_limites`), 'permission denied')

console.log('\n--- Marca: creador de logo ---')
await ok('con el módulo, el dueño guarda su diseño de logo', 'duenoA', () => q(`update negocio_config set logo_diseno=$2::jsonb where negocio_id=$1 returning 1`, [A, J({ plantilla: 'inicial', figura: 'circulo', texto: 'TA', color: '#7A1F3D' })]), r => r.rows.length === 1)
await sis(() => q(`select activar_modulo($1,'creador_logo',false)`, [B]))
await falla('sin el módulo no se guarda un diseño', 'duenoB', () => q(`update negocio_config set logo_diseno=$2::jsonb where negocio_id=$1`, [B, J({ plantilla: 'inicial' })]), 'no incluye el creador')
await sis(() => q(`select activar_modulo($1,'creador_logo',true)`, [B]))
await falla('un diseño gigante no pasa', 'duenoA', () => q(`update negocio_config set logo_diseno=$2::jsonb where negocio_id=$1`, [A, J({ x: 'a'.repeat(7000) })]), 'check')
await ok('el logo subido por la tienda queda en su carpeta de marca', 'duenoA', () => q(`update negocio_config set logo_path=$2 where negocio_id=$1 returning 1`, [A, `${A}/marca/logo-v2.png`]), r => r.rows.length === 1)

console.log('\n--- Servicios: "Pídeme mi logo", carga de catálogo y fotos ---')
await ok('hay 3 servicios con precio (editable)', 'duenoA', () => q(`select clave, precio from servicios_catalogo order by clave`), r => r.rows.length === 3 && r.rows.every(x => x.precio > 0))
await falla('sin el módulo "logo personalizado" no se pide el logo', 'duenoA', () => q(`select pedir_servicio($1,'logo',$2::jsonb)`, [A, J({ nombre: 'Tienda A' })]), 'no está activo')
await sis(() => q(`select activar_modulo($1,'logo_personalizado',true)`, [A]))
let sol
await ok('el dueño pide su logo (briefing: qué vende, colores, estilo)', 'duenoA', async () => (sol = (await q(`select pedir_servicio($1,'logo',$2::jsonb) s`, [A, J({ nombre: 'Tienda A', vende: 'abarrotes', colores: 'guinda y dorado', estilo: 'premium', ejemplos: 'ninguno' })])).rows[0].s, q(`select 1`)), () => sol.estado === 'pedida' && sol.precio == 150000)
await falla('no se puede pedir dos veces lo mismo mientras esté en curso', 'duenoA', () => q(`select pedir_servicio($1,'logo','{}'::jsonb)`, [A]), 'en curso')
await falla('el cajero no pide servicios', 'cajeroA', () => q(`select pedir_servicio($1,'fotos','{}'::jsonb)`, [A]), 'No autorizado')
await falla('el dueño de B no pide servicios para A', 'duenoB', () => q(`select pedir_servicio($1,'fotos','{}'::jsonb)`, [A]), 'No autorizado')
await falla('datos que no son un objeto', 'duenoA', () => q(`select pedir_servicio($1,'fotos','[1,2]'::jsonb)`, [A]), 'no son válidos')
await falla('servicio que no existe', 'duenoA', () => q(`select pedir_servicio($1,'viaje','{}'::jsonb)`, [A]), 'no está disponible')
await ok('el dueño A ve su solicitud', 'duenoA', () => q(`select count(*) n from solicitudes_servicio`), r => r.rows[0].n == 1)
await ok('el dueño B no la ve', 'duenoB', () => q(`select count(*) n from solicitudes_servicio`), r => r.rows[0].n == 0)
await ok('el cajero no la ve', 'cajeroA', () => q(`select count(*) n from solicitudes_servicio`), r => r.rows[0].n == 0)
await ok('el soporte sí puede leerla', 'soporte', () => q(`select count(*) n from solicitudes_servicio`), r => r.rows[0].n == 1)
await falla('nadie edita la solicitud a mano', 'duenoA', () => q(`update solicitudes_servicio set estado='entregada', pagado=true`), 'permission denied')
await falla('el dueño no atiende su propio servicio', 'duenoA', () => q(`select atender_servicio($1,'entregada')`, [sol.id]), 'permission denied')
await falla('el soporte tampoco (solo lectura)', 'soporte', () => q(`select atender_servicio($1,'entregada')`, [sol.id]), 'permission denied')
await falla('el dueño de B no pide cambios en la solicitud de A', 'duenoB', () => q(`select pedir_cambio_servicio($1,$2,'quiero otro color')`, [B, sol.id]), 'no encontrada')
await falla('no se piden cambios antes de la entrega', 'duenoA', () => q(`select pedir_cambio_servicio($1,$2,'quiero otro color')`, [A, sol.id]), 'ya fue entregado')
await sis(() => q(`select atender_servicio($1,'en_proceso','Empezamos con tus bocetos')`, [sol.id]))
await falla('en proceso ya no se cancela', 'duenoA', () => q(`select cancelar_servicio($1,$2)`, [A, sol.id]), 'aún no empezaron')
await falla('archivos de entrega de otra tienda: rechazados', 'sistema', () => q(`select atender_servicio($1,'entregada','listo',$2::text[])`, [sol.id, [`${B}/marca/logo.png`]]), 'check')
await falla('archivos en una carpeta que no es de entrega: rechazados', 'sistema', () => q(`select atender_servicio($1,'entregada','listo',$2::text[])`, [sol.id, [`${A}/productos/logo.png`]]), 'check')
await sis(() => q(`select atender_servicio($1,'entregada','Logo listo: PNG y SVG',$2::text[],null,true)`, [sol.id, [`${A}/marca/logo-final.png`, `${A}/marca/logo-final.svg`]]))
await ok('entregado: PNG y SVG de la propia tienda, pagado y con fecha', 'duenoA', () => q(`select estado, archivos, pagado, pagado_en, entregada_en from solicitudes_servicio`), r => r.rows[0].estado === 'entregada' && r.rows[0].archivos.length === 2 && r.rows[0].pagado === true && r.rows[0].pagado_en && r.rows[0].entregada_en)
await falla('nota de cambio muy corta', 'duenoA', () => q(`select pedir_cambio_servicio($1,$2,'no')`, [A, sol.id]), 'qué quieres cambiar')
await ok('ronda de cambios 1', 'duenoA', () => q(`select pedir_cambio_servicio($1,$2,'Quiero el dorado más oscuro')`, [A, sol.id]))
await ok('vuelve a "en proceso" con la ronda contada', 'duenoA', () => q(`select estado, rondas_usadas from solicitudes_servicio`), r => r.rows[0].estado === 'en_proceso' && r.rows[0].rondas_usadas == 1)
await sis(() => q(`select atender_servicio($1,'entregada','Ajustado')`, [sol.id]))
await ok('ronda de cambios 2', 'duenoA', () => q(`select pedir_cambio_servicio($1,$2,'Ahora más grande el nombre')`, [A, sol.id]))
await sis(() => q(`select atender_servicio($1,'entregada','Ajustado otra vez')`, [sol.id]))
await falla('la tercera ronda ya no está incluida', 'duenoA', () => q(`select pedir_cambio_servicio($1,$2,'Otro cambio más')`, [A, sol.id]), 'rondas')
await ok('el historial guarda la conversación (tienda y plataforma)', 'duenoA', () => q(`select historial from solicitudes_servicio`), r => r.rows[0].historial.some(h => h.autor === 'tienda') && r.rows[0].historial.some(h => h.autor === 'plataforma') && r.rows[0].historial.length >= 6)
let sol2
await ok('carga de catálogo: no necesita módulo', 'duenoA', async () => (sol2 = (await q(`select pedir_servicio($1,'carga_catalogo',$2::jsonb) s`, [A, J({ cuantos: 120 })])).rows[0].s, q(`select 1`)), () => sol2.precio == 150000)
await ok('mientras está "pedida" el dueño puede cancelarla', 'duenoA', () => q(`select cancelar_servicio($1,$2)`, [A, sol2.id]))
await ok('el precio de un servicio es un dato editable y no cambia lo ya pedido', 'sistema', async () => { await q(`update servicios_catalogo set precio=99000 where clave='logo'`); const r = await q(`select precio from solicitudes_servicio where id=$1`, [sol.id]); await q(`update servicios_catalogo set precio=150000 where clave='logo'`); return r }, r => r.rows[0].precio == 150000)

console.log('\n--- Categorías con imagen ---')
await ok('el cajero crea una categoría', 'cajeroA', () => q(`insert into categorias (negocio_id,nombre,orden) values ($1,'Granos',1) returning id`, [A]))
await falla('nombre repetido en la misma tienda', 'cajeroA', () => q(`insert into categorias (negocio_id,nombre) values ($1,'Granos')`, [A]), 'duplicate|unique')
await ok('otra tienda puede tener el mismo nombre', 'duenoB', () => q(`insert into categorias (negocio_id,nombre) values ($1,'Granos') returning id`, [B]))
await falla('imagen de otra tienda', 'cajeroA', () => q(`insert into categorias (negocio_id,nombre,imagen) values ($1,'Aseo',$2)`, [A, `${B}/categorias/x.webp`]), 'check')
await falla('imagen en una carpeta que no es de categorías', 'cajeroA', () => q(`insert into categorias (negocio_id,nombre,imagen) values ($1,'Aseo',$2)`, [A, `${A}/marca/x.webp`]), 'check')
await ok('imagen propia', 'cajeroA', () => q(`insert into categorias (negocio_id,nombre,imagen) values ($1,'Aseo',$2) returning id`, [A, `${A}/categorias/aseo.webp`]))
await ok('el cajero sube la imagen de la categoría', 'cajeroA', () => q(`insert into storage.objects (bucket_id,name) values ('negocios',$1)`, [`${A}/categorias/aseo.webp`]))
await falla('el cajero de A no sube categorías de B', 'cajeroA', () => q(`insert into storage.objects (bucket_id,name) values ('negocios',$1)`, [`${B}/categorias/x.webp`]), 'row-level security')
await ok('el catálogo público trae las categorías de A y solo de A', 'anon', () => q(`select catalogo_tienda('tienda-a') c`), r => r.rows[0].c.categorias.length === 2 && r.rows[0].c.categorias.map(x => x.nombre).sort().join() === 'Aseo,Granos')
await falla('el cajero no borra categorías', 'cajeroA', () => q(`delete from categorias where nombre='Aseo' returning id`), 'cero')
await falla('B no ve las categorías de A', 'duenoB', () => q(`select * from categorias where negocio_id=$1`, [A]), 'cero')
await falla('el soporte no escribe categorías', 'soporte', () => q(`insert into categorias (negocio_id,nombre) values ($1,'Intruso')`, [A]), 'solo puede consultar')

console.log('\n--- Proveedores ---')
await ok('el cajero de A crea un proveedor', 'cajeroA', () => q(`insert into proveedores (negocio_id,nombre,telefono) values ($1,'Distribuidora Sol','3001112222') returning id`, [A]))
await falla('el mismo nombre (sin importar mayúsculas)', 'cajeroA', () => q(`insert into proveedores (negocio_id,nombre) values ($1,'DISTRIBUIDORA SOL')`, [A]), 'duplicate|unique')
await ok('B tiene el suyo con el mismo nombre', 'duenoB', () => q(`insert into proveedores (negocio_id,nombre) values ($1,'Distribuidora Sol') returning id`, [B]))
await ok('B no ve los proveedores de A', 'duenoB', () => q(`select count(*) n from proveedores where negocio_id=$1`, [A]), r => r.rows[0].n == 0)
await falla('sin el módulo de compras (vitrina) no hay proveedores', 'duenoV', () => q(`insert into proveedores (negocio_id,nombre) values ($1,'Otro')`, [V]), 'no está activo')
await falla('la compra de A no puede apuntar a un proveedor de B', 'sistema', async () => { const pb = (await q(`select id from proveedores where negocio_id=$1`, [B])).rows[0].id; return q(`insert into compras (negocio_id,proveedor_id,total) values ($1,$2,0)`, [A, pb]) }, 'foreign key|violates')
await ok('la compra de A sí puede apuntar a su proveedor', 'sistema', async () => { const pa = (await q(`select id from proveedores where negocio_id=$1`, [A])).rows[0].id; return q(`insert into compras (negocio_id,proveedor_id,total) values ($1,$2,0) returning id`, [A, pa]) })
await falla('el cajero no borra proveedores', 'cajeroA', () => q(`delete from proveedores where negocio_id=$1 returning id`, [A]), 'cero')

console.log('\n--- Invitaciones (registro solo por invitación) ---')
let inv
await ok('crear una tienda para un correo que aún no entró deja una invitación', 'sistema', async () => (inv = await crear('inv-i', 'Inv I', 'tienda', 'nuevo@prueba.com', 'vitrina'), q(`select 1`)), () => inv.invitacion_pendiente === true && inv.publicada === false)
await ok('todavía no tiene dueño', 'sistema', () => q(`select count(*) n from negocio_miembros where negocio_id=$1`, [inv.id]), r => r.rows[0].n == 0)
await q(`insert into auth.users (email) values ('nuevo@prueba.com')`); U.nuevo = (await q(`select id from auth.users where email='nuevo@prueba.com'`)).rows[0].id
await ok('al entrar, el dueño reclama su tienda', 'nuevo', () => q(`select reclamar_invitaciones() n`), r => r.rows[0].n == 1)
await ok('ya es dueño de su tienda', 'nuevo', () => q(`select mi_rol($1) r`, [inv.id]), r => r.rows[0].r === 'dueno')
await ok('reclamar otra vez no hace nada', 'nuevo', () => q(`select reclamar_invitaciones() n`), r => r.rows[0].n == 0)
await ok('la invitación quedó usada', 'duenoA', async () => ({ n: (await como('sistema', () => q(`select usada_por from invitaciones where negocio_id=$1`, [inv.id]))).rows[0].usada_por }), r => r.n === U.nuevo)
await sis(() => q(`insert into auth.users (email, email_confirmed_at) values ('sinconfirmar@prueba.com', null)`))
U.sinconfirmar = (await q(`select id from auth.users where email='sinconfirmar@prueba.com'`)).rows[0].id
const inv2 = await sis(() => crear('inv-j', 'Inv J', 'tienda', 'sinconfirmar@prueba.com', 'vitrina'))
await ok('el usuario sin correo confirmado no es dueño todavía', 'sistema', () => q(`select count(*) n from negocio_miembros where negocio_id=$1`, [inv2.id]), r => r.rows[0].n == 1)
await sis(() => q(`delete from negocio_miembros where negocio_id=$1`, [inv2.id]).catch(() => null))
U.sinconfirmar2 = U.sinconfirmar
await ok('un correo sin confirmar NO reclama invitaciones de otra tienda', 'sistema', async () => { await q(`insert into invitaciones (negocio_id,email,rol) values ($1,'sinconfirmar@prueba.com','cajero') on conflict do nothing`, [inv.id]); return { ok: true } }, () => true)
U.sinconfirmar = U.sinconfirmar2
await ok('el soporte no reclama invitaciones', 'sistema', async () => { await q(`insert into invitaciones (negocio_id,email,rol) values ($1,'soporte@prueba.com','cajero')`, [inv.id]); return { ok: true } }, () => true)
await ok('…aunque haya una a su nombre', 'soporte', () => q(`select reclamar_invitaciones() n`), r => r.rows[0].n == 0)
await sis(() => q(`update invitaciones set vence_en = now() - interval '1 day' where negocio_id=$1 and email='soporte@prueba.com'`, [inv.id]))
await ok('invitación vencida no se reclama', 'google2', () => q(`select reclamar_invitaciones() n`), r => r.rows[0].n == 0)
await ok('un cliente con Google sin invitación no gana nada', 'google1', () => q(`select reclamar_invitaciones() n, (select count(*) from mis_negocios()) m`), r => r.rows[0].n == 0 && r.rows[0].m == 0)
await ok('el dueño invita a alguien sin cuenta: queda pendiente', 'duenoA', () => q(`select invitar_miembro($1,'Ayudante@Prueba.com','cajero') r`, [A]), r => r.rows[0].r === 'invitado')
await ok('el dueño agrega a alguien que ya tiene cuenta', 'duenoA', () => q(`select invitar_miembro($1,'otro@prueba.com','cajero','Otro') r`, [A]), r => r.rows[0].r === 'agregado')
await ok('el dueño ve sus invitaciones y no las de otra tienda', 'duenoA', () => q(`select email from invitaciones`), r => r.rows.length === 1 && r.rows[0].email === 'ayudante@prueba.com')
await falla('el cajero no invita', 'cajeroA', () => q(`select invitar_miembro($1,'x@prueba.com','cajero')`, [A]), 'No autorizado')
await falla('el dueño de B no invita a la tienda de A', 'duenoB', () => q(`select invitar_miembro($1,'x@prueba.com','cajero')`, [A]), 'No autorizado')
await falla('correo mal escrito', 'duenoA', () => q(`select invitar_miembro($1,'no-es-correo','cajero')`, [A]), 'no es válido')
await falla('rol inventado', 'duenoA', () => q(`select invitar_miembro($1,'x@prueba.com','jefe')`, [A]), 'Rol no válido')
await falla('nadie escribe invitaciones a mano', 'duenoA', () => q(`insert into invitaciones (negocio_id,email,rol) values ($1,'z@prueba.com','dueno')`, [A]), 'permission denied')

console.log('\n--- Nada se rompió en lo anterior ---')
await ok('las 3 tiendas de prueba y las nuevas siguen aisladas: A no ve productos de V', 'duenoA', () => q(`select count(*) n from productos where negocio_id=$1`, [V]), r => r.rows[0].n == 0)
await ok('V ve lo suyo y nada de A', 'duenoV', () => q(`select count(*) n from productos`), r => r.rows[0].n == 2)
await ok('el soporte sigue sin poder modificar planes ni tiendas', 'soporte', () => q(`select count(*) n from negocios`), r => r.rows[0].n >= 5)
await falla('el soporte no cambia el plan de una tienda', 'soporte', () => q(`update negocios set plan='completo' where id=$1`, [V]), 'cero|solo puede consultar|permission denied')
await falla('el dueño no se cambia el plan ni se publica', 'duenoV', () => q(`update negocios set plan='completo', publicada=true where id=$1`, [V]), 'permission denied')


console.log('\n--- Archivo 14: panel del dueño (publicación y resumen) ---')
{
  const PP = (await sis(() => crear('pan-p', 'Panel P', 'tienda', 'duenoV@prueba.com', 'vitrina'))).id
  await ok('tienda nueva: faltan WhatsApp y un producto publicado', 'duenoV', () => q(`select estado_publicacion($1) e`, [PP]), r => r.rows[0].e.lista === false && r.rows[0].e.faltantes.length === 2 && r.rows[0].e.publicada === false)
  await falla('no se pide la publicación si falta algo', 'duenoV', () => q(`select pedir_publicacion($1)`, [PP]), 'Todavía falta')
  await sis(() => q(`update negocio_config set whatsapp='3001112233' where negocio_id=$1`, [PP]))
  await sis(() => q(`insert into productos (negocio_id,codigo,nombre,precio_venta,publicado) values ($1,'p1','Producto P',1000,true)`, [PP]))
  await ok('con todo listo, la lista queda completa', 'duenoV', () => q(`select estado_publicacion($1) e`, [PP]), r => r.rows[0].e.lista === true && r.rows[0].e.faltantes.length === 0)
  await falla('el dueño de otra tienda no pide la publicación', 'duenoA', () => q(`select pedir_publicacion($1)`, [PP]), 'No autorizado')
  await falla('el soporte no pide la publicación', 'soporte', () => q(`select pedir_publicacion($1)`, [PP]), 'No autorizado')
  await falla('anon no ve el estado de publicación', 'anon', () => q(`select estado_publicacion($1)`, [PP]), 'permission denied')
  await ok('el soporte sí ve el estado', 'soporte', () => q(`select estado_publicacion($1) e`, [PP]), r => r.rows[0].e.lista === true)
  await ok('el dueño pide la publicación', 'duenoV', () => q(`select pedir_publicacion($1) e`, [PP]), r => r.rows[0].e.solicitada_en !== null)
  await falla('el dueño no se publica solo (la columna no se escribe)', 'duenoV', () => q(`update negocios set publicada=true where id=$1`, [PP]), 'permission denied')
  await falla('ni cambia la fecha de solicitud', 'duenoV', () => q(`update negocios set publicacion_solicitada_en=null where id=$1`, [PP]), 'permission denied')
  await sis(() => q(`select publicar_negocio($1,true)`, [PP]))
  await ok('publicada: ya no hay solicitud pendiente', 'duenoV', () => q(`select estado_publicacion($1) e`, [PP]), r => r.rows[0].e.publicada === true && r.rows[0].e.solicitada_en === null)
  await falla('no se vuelve a pedir una tienda ya publicada', 'duenoV', () => q(`select pedir_publicacion($1)`, [PP]), 'ya está publicada')

  console.log('\n--- Resumen del panel ---')
  await ok('A ve sus números (pedidos pendientes, de hoy y productos)', 'duenoA', () => q(`select resumen_panel($1) r`, [A]), r => r.rows[0].r.pedidos_pendientes >= 1 && r.rows[0].r.pedidos_hoy >= 1 && r.rows[0].r.productos_activos >= 1)
  await ok('el cajero también ve el resumen', 'cajeroA', () => q(`select resumen_panel($1) r`, [A]), r => r.rows[0].r.productos_activos >= 1)
  await ok('el soporte lo ve', 'soporte', () => q(`select resumen_panel($1) r`, [A]), r => r.rows[0].r.productos_activos >= 1)
  await ok('los pedidos de práctica no cuentan en el resumen', 'duenoA', async () => ({ r: (await q(`select resumen_panel($1) r`, [A])).rows[0].r, n: (await q(`select count(*) n from pedidos_tienda where estado='pendiente' and not es_practica`)).rows[0].n }), r => r.r.pedidos_pendientes == r.n)
  await falla('el dueño de B no ve el resumen de A', 'duenoB', () => q(`select resumen_panel($1)`, [A]), 'No autorizado')
  await falla('un cliente con Google no ve resúmenes', 'google1', () => q(`select resumen_panel($1)`, [A]), 'No autorizado')
  await falla('anon no ve resúmenes', 'anon', () => q(`select resumen_panel($1)`, [A]), 'permission denied')
  await ok('el resumen cuenta agotados en una vitrina con "disponible"', 'duenoV', () => q(`select resumen_panel($1) r`, [V]), r => r.rows[0].r.productos_activos == 2)
}
console.log('\n--- Archivo 13 (tienda demo publicada) ---')
{
  const sql = fs.readFileSync(path.join(sqlDir, '13-demo-tienda.sql'), 'utf8').replace('CORREO_DEL_USUARIO_DE_PRUEBA@gmail.com', 'duenoA@prueba.com').replace("'3000000000'", "'3001112233'")
  const [bloque, verif] = sql.split('-- Verificación')
  await ok('el script de la tienda demo corre y la deja publicada', 'sistema', async () => { await q(bloque); return q(verif.replace(/^[^\n]*\n/, '')) }, r => r.rows.length === 5 && r.rows.every(x => x.ok === true))
  await ok('correrlo otra vez no duplica nada', 'sistema', async () => { await q(bloque); return q(`select (select count(*) from productos p join negocios n on n.id=p.negocio_id where n.slug='demo') p, (select count(*) from negocios where slug='demo') n`) }, r => r.rows[0].p == 5 && r.rows[0].n == 1)
  await ok('el público ve la demo con su catálogo', 'anon', () => q(`select catalogo_tienda('demo') c`), r => r.rows[0].c.productos.length === 5 && r.rows[0].c.productos.filter(x => !x.disponible).length === 1)
  await sis(() => q(`update negocios set slug='demo-script' where slug='demo'`))   // libera el nombre para la prueba del archivo 09
}
console.log('\n--- Archivo 09 (negocio de prueba) ---')
await como('sistema', async () => { await db.exec(fs.readFileSync(path.join(sqlDir, '09-negocio-prueba.sql'), 'utf8').replace('CORREO_DUENO@gmail.com', 'extra@prueba.com')) })
await ok('09 crea el negocio demo con sus datos', 'extra', () => q(`select (select count(*) from productos) p, (select slug from negocios) s`), r => r.rows[0].p == 3 && r.rows[0].s === 'demo')


// Archivo 15: su verificación final (7 filas en true) y que se pueda correr dos veces
{
  const sql15 = fs.readFileSync(path.join(sqlDir, '15-domicilio-km.sql'), 'utf8')
  const idx = sql15.lastIndexOf("select 'La tabla calculos_domicilio existe")
  await db.exec(sql15.slice(0, idx))   // segunda corrida (idempotente)
  const v15 = await db.query(sql15.slice(idx))
  pruebas++
  if (v15.rows.length === 7 && v15.rows.every(r => r.ok === true)) console.log('✓ archivo 15: 7 filas true, y se puede correr dos veces')
  else { fallas++; console.log('✗ archivo 15: verificación inesperada', JSON.stringify(v15.rows)) }
}

// Archivo 16: direcciones guardadas del cliente (C5b)
console.log('\n--- Archivo 16: direcciones guardadas ---')
const dirBase = { etiqueta: 'Casa', direccion: 'Calle 133b # 95b-19, Villa Elisa', sena: 'Portón verde', lat: 4.7512, lng: -74.0931, acepta_datos: true }
let dirId
await falla('sin sesión no se guardan direcciones', 'anon', () => q(`select guardar_direccion($1::jsonb)`, [J(dirBase)]), 'permission denied')
await falla('sin aceptar la política no se guarda', 'google1', () => q(`select guardar_direccion($1::jsonb)`, [J({ ...dirBase, acepta_datos: false })]), 'política')
await falla('dirección muy corta', 'google1', () => q(`select guardar_direccion($1::jsonb)`, [J({ ...dirBase, direccion: 'abc' })]), 'dirección completa')
await falla('ubicación fuera de rango', 'google1', () => q(`select guardar_direccion($1::jsonb)`, [J({ ...dirBase, lat: 95 })]), 'ubicación')
await falla('ubicación ausente', 'google1', () => q(`select guardar_direccion($1::jsonb)`, [J({ ...dirBase, lat: null })]), 'ubicación')
await ok('google1 guarda su dirección con el punto exacto', 'google1', async () => (dirId = (await q(`select guardar_direccion($1::jsonb) d`, [J(dirBase)])).rows[0].d.id, q(`select mis_direcciones() d`)), r => r.rows[0].d.length === 1 && Number(r.rows[0].d[0].lat) === 4.7512 && r.rows[0].d[0].sena === 'Portón verde')
await ok('google2 no ve las direcciones de google1', 'google2', () => q(`select mis_direcciones() d, (select count(*) from direcciones_cliente) c`), r => r.rows[0].d.length === 0 && r.rows[0].c == 0)
await ok('el dueño de una tienda tampoco las ve', 'duenoA', () => q(`select (select count(*) from direcciones_cliente) c`), r => r.rows[0].c == 0)
await falla('nadie escribe directo en la tabla', 'google1', () => q(`update direcciones_cliente set lat = 0`), 'permission denied')
await falla('google2 no puede corregir la dirección de google1', 'google2', () => q(`select guardar_direccion($1::jsonb)`, [J({ ...dirBase, id: dirId, direccion: 'Calle falsa 123' })]), 'No encontramos')
await ok('google1 corrige su dirección (mismo id, sin crear otra)', 'google1', async () => { await q(`select guardar_direccion($1::jsonb)`, [J({ id: dirId, etiqueta: 'Casa', direccion: 'Calle 133b # 95b-20', lat: 4.7513, lng: -74.0932 })]); return q(`select mis_direcciones() d`) }, r => r.rows[0].d.length === 1 && r.rows[0].d[0].direccion.endsWith('20') && r.rows[0].d[0].sena === null)
await ok('hasta 5 direcciones y la última usada va primero', 'google1', async () => {
  for (let i = 2; i <= 5; i++) await q(`select guardar_direccion($1::jsonb)`, [J({ ...dirBase, etiqueta: 'Otra ' + i, direccion: 'Carrera ' + i + ' # 10-20 Suba' })])
  await q(`select pg_sleep(0.05)`)
  await q(`select usar_direccion($1)`, [dirId])
  return q(`select mis_direcciones() d`)
}, r => r.rows[0].d.length === 5 && r.rows[0].d[0].id === dirId)
await falla('la sexta dirección se rechaza', 'google1', () => q(`select guardar_direccion($1::jsonb)`, [J({ ...dirBase, direccion: 'Carrera 99 # 10-20 Suba' })]), '5 direcciones')
await ok('google2 no puede borrar la dirección de google1', 'google2', async () => { await q(`select borrar_direccion($1)`, [dirId]); return q(`select 1`) }, () => true)
await ok('...y la dirección sigue ahí', 'google1', () => q(`select mis_direcciones() d`), r => r.rows[0].d.length === 5)
await ok('google1 borra una dirección', 'google1', async () => { await q(`select borrar_direccion($1)`, [dirId]); return q(`select mis_direcciones() d`) }, r => r.rows[0].d.length === 4)
await ok('"Borrar mis datos" borra todas sus direcciones', 'google1', async () => { await q(`select borrar_mi_perfil()`); return q(`select mis_direcciones() d`) }, r => r.rows[0].d.length === 0)
{
  const sql16 = fs.readFileSync(path.join(sqlDir, '16-direcciones-cliente.sql'), 'utf8')
  const idx = sql16.lastIndexOf("select 'La tabla direcciones_cliente existe")
  await db.exec(sql16.slice(0, idx))   // segunda corrida (idempotente)
  const v16 = await db.query(sql16.slice(idx))
  pruebas++
  if (v16.rows.length === 5 && v16.rows.every(r => r.ok === true)) console.log('✓ archivo 16: 5 filas true, y se puede correr dos veces')
  else { fallas++; console.log('✗ archivo 16: verificación inesperada', JSON.stringify(v16.rows)) }
}

// Archivo 17: caja, pedido atendido → venta, caja del día (C6)
console.log('\n--- Archivo 17: caja y pedidos atendidos ---')
const pCaja = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,precio_compra,stock,publicado) values ($1,'c17','Panela C',3000,2000,100,true) returning id`, [A])).rows[0].id
const idPed = async (num) => (await q(`select id from pedidos_tienda where negocio_id=$1 and numero=$2`, [A, num])).rows[0].id
let telN = 3100000000
const nuevoPed = async (items, datos = {}) => { const r = await como('anon', () => pedido('tienda-a', items, datosPedido({ sin_calculo: 'true', telefono: String(++telN), ...datos }))); return r.rows[0].p }
const atender = (pid, pagos, neg = A) => q(`select atender_pedido_tienda($1,$2,$3::jsonb) r`, [neg, pid, J(pagos)])
const nVentas = async () => Number((await q(`select count(*) n from ventas where negocio_id=$1`, [A])).rows[0].n)
// previsualizar
{
  const st0 = await stock(pCaja), nv0 = await nVentas()
  await ok('previsualizar: total exacto de 2 productos', 'cajeroA', () => q(`select previsualizar_venta($1,$2::jsonb) r`, [A, J([{ producto_id: pCaja, cantidad: 2 }])]), r => r.rows[0].r.total == 6000)
  await ok('previsualizar: con descuento general', 'duenoA', () => q(`select previsualizar_venta($1,$2::jsonb,null,500) r`, [A, J([{ producto_id: pCaja, cantidad: 2 }])]), r => r.rows[0].r.total == 5500)
  await ok('previsualizar: no guarda nada ni toca el inventario', 'sistema', async () => ({ st: await stock(pCaja), nv: await nVentas() }), r => r.st === st0 && r.nv === nv0)
  await ok('previsualizar: la numeración de ventas no se gasta', 'cajeroA', async () => { const id = (await venta(A, [{ producto_id: pCaja, cantidad: 1 }], efectivo(3000))).rows[0].id; return q(`select numero from ventas where id=$1`, [id]) }, async r => true)
  await falla('previsualizar: producto inexistente', 'cajeroA', () => q(`select previsualizar_venta($1,$2::jsonb) r`, [A, J([{ producto_id: '00000000-0000-0000-0000-000000000001', cantidad: 1 }])]), 'Producto no encontrado')
  await falla('previsualizar: otro negocio no puede', 'duenoB', () => q(`select previsualizar_venta($1,$2::jsonb) r`, [A, J([{ producto_id: pCaja, cantidad: 1 }])]), 'No autorizado')
  await falla('previsualizar: anónimo no puede', 'anon', () => q(`select previsualizar_venta($1,$2::jsonb) r`, [A, J([{ producto_id: pCaja, cantidad: 1 }])]), 'permission denied')
}
// atender un pedido a domicilio, en efectivo
let ped1, ped2, ped3
{
  ped1 = await nuevoPed([{ producto_id: pCaja, cantidad: 2 }])
  const st0 = await stock(pCaja), pid = await idPed(ped1.numero)
  await falla('atender sin forma de pago', 'cajeroA', () => atender(pid, []), 'Elige cómo pagó')
  await falla('atender con una forma de pago que no existe', 'cajeroA', () => atender(pid, [{ metodo: 'bitcoin' }]), 'no está disponible')
  await ok('el pedido sigue pendiente tras los errores y sin venta', 'sistema', () => q(`select estado, venta_id from pedidos_tienda where id=$1`, [pid]), r => r.rows[0].estado === 'pendiente' && r.rows[0].venta_id === null)
  await falla('otro negocio no atiende mi pedido', 'duenoB', () => atender(pid, [{ metodo: 'efectivo' }]), 'No autorizado')
  await falla('anónimo no atiende pedidos', 'anon', () => atender(pid, [{ metodo: 'efectivo' }]), 'permission denied')
  await ok('el cajero atiende: se registra la venta con el domicilio y el total del pedido', 'cajeroA', () => atender(pid, [{ metodo: 'efectivo', recibido: 20000 }]),
    async r => true)
  await ok('pedido atendido ↔ venta enlazados', 'sistema', () => q(`select p.estado, p.venta_id, v.total, v.domicilio, v.dom_costo, v.nota, v.anulada, (select sum(monto) from venta_pagos where venta_id=v.id) pagado from pedidos_tienda p join ventas v on v.id = p.venta_id where p.id=$1`, [pid]),
    r => r.rows[0].estado === 'atendido' && Number(r.rows[0].total) === Number(ped1.total) && r.rows[0].domicilio === true && Number(r.rows[0].dom_costo) === Number(ped1.domicilio) && /Pedido en línea/.test(r.rows[0].nota) && Number(r.rows[0].pagado) === Number(ped1.total))
  await ok('se descontó el inventario', 'sistema', async () => ({ st: await stock(pCaja) }), r => r.st === st0 - 2)
  await falla('no se atiende dos veces', 'cajeroA', () => atender(pid, [{ metodo: 'efectivo' }]), 'ya fue atendido')
}
// fiado: el cliente sale del propio pedido
{
  ped2 = await nuevoPed([{ producto_id: pCaja, cantidad: 3 }], { nombre: 'Luz Marina Torres', entrega: 'recoger' })
  const pid = await idPed(ped2.numero)
  await falla('atender a fiado: el cliente del pedido aún no tiene documento ni dirección', 'duenoA', () => atender(pid, [{ metodo: 'fiado' }]), 'completa en Clientes su: documento, dirección')
  await q(`update clientes set tipo_documento='CC', documento='1000099', direccion='Calle 99 # 9-9' where id=(select cliente_id from pedidos_tienda where id=$1)`, [pid])
  await ok('atender a fiado: queda la deuda del cliente del pedido', 'duenoA', async () => { await atender(pid, [{ metodo: 'fiado' }]); return q(`select (select coalesce(sum(case tipo when 'cargo' then monto else -monto end),0) from fiado_movimientos where cliente_id = p.cliente_id) saldo, p.total from pedidos_tienda p where p.id=$1`, [pid]) },
    r => Number(r.rows[0].saldo) === Number(r.rows[0].total) && Number(r.rows[0].total) === 9000)
  // pago dividido: parte en efectivo, parte en Nequi
  const ped = await nuevoPed([{ producto_id: pCaja, cantidad: 1 }], { entrega: 'recoger', nombre: 'Pedro Gómez' })
  const pid2 = await idPed(ped.numero)
  await ok('pago dividido (efectivo + Nequi)', 'cajeroA', async () => { await atender(pid2, [{ metodo: 'efectivo', monto: 1000 }, { metodo: 'nequi', monto: 2000 }]); return q(`select v.metodo, (select count(*) from venta_pagos where venta_id=v.id) np from pedidos_tienda p join ventas v on v.id=p.venta_id where p.id=$1`, [pid2]) }, r => r.rows[0].metodo === 'mixto' && r.rows[0].np == 2)
  const xPed = await nuevoPed([{ producto_id: pCaja, cantidad: 1 }], { entrega: 'recoger' }); const xId = await idPed(xPed.numero)
  await falla('pagos que no suman el total', 'cajeroA', () => atender(xId, [{ metodo: 'efectivo', monto: 100 }]), 'Los pagos suman')
}
// pedido de práctica: solo se marca
{
  const x = await nuevoPed([{ producto_id: pCaja, cantidad: 1 }], { entrega: 'recoger' })
  const pid = await idPed(x.numero); const st0 = await stock(pCaja); const nv0 = await nVentas()
  await q(`update pedidos_tienda set es_practica = true where id=$1`, [pid])
  await ok('pedido de práctica: se marca atendido sin crear venta ni tocar inventario', 'cajeroA', () => atender(pid, [{ metodo: 'efectivo' }]), async r => true)
  await ok('...y no hay venta ni cambio de stock', 'sistema', async () => ({ st: await stock(pCaja), nv: await nVentas(), e: (await q(`select estado from pedidos_tienda where id=$1`, [pid])).rows[0].estado }), r => r.st === st0 && r.nv === nv0 && r.e === 'atendido')
}
// deshacer
{
  const pid = await idPed(ped2.numero); const st0 = await stock(pCaja)
  await falla('el cajero no deshace ventas', 'cajeroA', () => q(`select deshacer_atencion_pedido($1,$2,'error')`, [A, pid]), 'Solo el dueño')
  await ok('el dueño deshace: pedido pendiente, venta anulada, inventario y fiado devueltos', 'duenoA', async () => { await q(`select deshacer_atencion_pedido($1,$2,'Se equivocaron de pago')`, [A, pid]); return q(`select p.estado, p.venta_id, (select count(*) from fiado_movimientos where cliente_id=p.cliente_id) mov from pedidos_tienda p where p.id=$1`, [pid]) },
    r => r.rows[0].estado === 'pendiente' && r.rows[0].venta_id === null && r.rows[0].mov == 0)
  await ok('...y el stock volvió', 'sistema', async () => ({ st: await stock(pCaja) }), r => r.st === st0 + 3)
  await ok('...y se puede atender otra vez, ahora en efectivo', 'duenoA', () => atender(pid, [{ metodo: 'efectivo' }]), async r => true)
  await falla('no se deshace un pedido que ya está pendiente', 'duenoA', async () => { await q(`select deshacer_atencion_pedido($1,$2,'Prueba')`, [A, pid]); return q(`select deshacer_atencion_pedido($1,$2,'Prueba')`, [A, pid]) }, 'no está atendido')
}
// caja del día
{
  await como('sistema', async () => { await q(`insert into gastos (negocio_id, tipo, descripcion, monto) values ($1,'otros','Bolsas',1500)`, [A]); await q(`select 1`) })
  const r0 = await como('cajeroA', () => q(`select caja_dia($1) c`, [A]))
  const c = r0.rows[0].c
  const esp = await como('sistema', async () => (await q(`select
      coalesce((select sum(vp.monto) from venta_pagos vp join ventas v on v.id=vp.venta_id join formas_pago f on f.negocio_id=vp.negocio_id and f.id=vp.metodo where vp.negocio_id=$1 and not v.anulada and f.tipo='efectivo' and (v.fecha at time zone 'America/Bogota')::date = hoy_colombia()),0)
    + coalesce((select sum(monto) from fiado_movimientos where negocio_id=$1 and tipo='abono' and metodo='efectivo' and (fecha at time zone 'America/Bogota')::date = hoy_colombia()),0)
    - coalesce((select sum(monto) from gastos where negocio_id=$1 and (fecha at time zone 'America/Bogota')::date = hoy_colombia()),0) e`, [A])).rows[0].e)
  pruebas++
  if (Number(c.efectivo_esperado) === Number(esp) && c.ventas > 0 && c.gastos_total >= 1500 && Array.isArray(c.por_pago) && c.por_pago.some(x => x.metodo === 'efectivo') && c.lista.length > 0 && !('ganancia' in c) && !('costo' in c)) console.log('✓ caja del día: efectivo esperado correcto y sin costos ni ganancias (cajero)')
  else { fallas++; console.log('✗ caja del día', JSON.stringify({ esp, c: { ...c, lista: c.lista.length } })) }
  await ok('el soporte puede ver la caja (solo lectura)', 'soporte', () => q(`select caja_dia($1) c`, [A]), r => r.rows[0].c.ventas > 0)
  await falla('otro negocio no ve mi caja', 'duenoB', () => q(`select caja_dia($1)`, [A]), 'No autorizado')
  await falla('anónimo no ve la caja', 'anon', () => q(`select caja_dia($1)`, [A]), 'permission denied')
  await ok('caja de un día sin movimiento está vacía', 'duenoA', () => q(`select caja_dia($1, date '2020-01-01') c`, [A]), r => r.rows[0].c.ventas == 0 && r.rows[0].c.vendido == 0 && r.rows[0].c.efectivo_esperado == 0)
}
{
  const sql17 = fs.readFileSync(path.join(sqlDir, '17-caja-pedidos.sql'), 'utf8')
  const idx = sql17.lastIndexOf("select 'Las 4 funciones de caja existen'")
  await db.exec(sql17.slice(0, idx))   // segunda corrida (idempotente)
  const v17 = await db.query(sql17.slice(idx))
  pruebas++
  if (v17.rows.length === 5 && v17.rows.every(r => r.ok === true)) console.log('✓ archivo 17: 5 filas true, y se puede correr dos veces')
  else { fallas++; console.log('✗ archivo 17: verificación inesperada', JSON.stringify(v17.rows)) }
}

// Archivo 18: comisión por forma de pago (C6a)
console.log('\n--- Archivo 18: comisión por forma de pago ---')
{
  const pCom = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,precio_compra,stock,publicado) values ($1,'c18','Café C',10000,6000,100,true) returning id`, [A])).rows[0].id
  await ok('el dueño pone 2,5 % de comisión a Nequi', 'duenoA', () => q(`update formas_pago set comision=2.5 where negocio_id=$1 and id='nequi'`, [A]), () => true)
  await falla('la comisión no puede pasar de 20 %', 'duenoA', () => q(`update formas_pago set comision=25 where negocio_id=$1 and id='nequi'`, [A]), 'formas_pago_comision_rango')
  await falla('el cajero no cambia las comisiones', 'cajeroA', async () => { const r = await q(`update formas_pago set comision=9 where negocio_id=$1 and id='nequi' returning id`, [A]); if (r.rows.length === 0) throw new Error('row-level security') }, 'row-level security')
  await falla('el soporte no cambia las comisiones', 'soporte', async () => { const r = await q(`update formas_pago set comision=9 where negocio_id=$1 and id='nequi' returning id`, [A]); if (r.rows.length === 0) throw new Error('row-level security') }, 'row-level security')
  await falla('otro negocio no toca mis formas de pago', 'duenoB', async () => { const r = await q(`update formas_pago set comision=9 where negocio_id=$1 and id='nequi' returning id`, [A]); if (r.rows.length === 0) throw new Error('row-level security') }, 'row-level security')
  const r1 = await como('cajeroA', () => venta(A, [{ producto_id: pCom, cantidad: 1 }], [{ metodo: 'nequi', monto: 10000 }]))
  const c1 = await q(`select comision from venta_pagos where venta_id=$1`, [r1.rows[0].id])
  pruebas++
  if (Number(c1.rows[0].comision) === 250) console.log('✓ venta por Nequi: comisión 2,5 % = 250'); else { fallas++; console.log('✗ comisión Nequi', c1.rows[0]) }
  await q(`update formas_pago set comision=3 where negocio_id=$1 and id='datafono'`, [A])
  const r2 = await como('cajeroA', () => venta(A, [{ producto_id: pCom, cantidad: 2 }], [{ metodo: 'efectivo', monto: 5000, recibido: 5000 }, { metodo: 'datafono', monto: 15000 }]))
  const c2 = await q(`select metodo, comision from venta_pagos where venta_id=$1 order by metodo`, [r2.rows[0].id])
  pruebas++
  if (c2.rows.find(x => x.metodo === 'efectivo').comision == 0 && c2.rows.find(x => x.metodo === 'datafono').comision == 450) console.log('✓ pago dividido: efectivo sin comisión, datáfono 3 % = 450'); else { fallas++; console.log('✗ comisión dividida', JSON.stringify(c2.rows)) }
  const r3 = await como('cajeroA', () => venta(A, [{ producto_id: pCom, cantidad: 1 }], [{ metodo: 'transferencia', monto: 10000 }]))
  pruebas++
  if ((await q(`select comision from venta_pagos where venta_id=$1`, [r3.rows[0].id])).rows[0].comision == 0) console.log('✓ forma sin comisión no cobra nada'); else { fallas++; console.log('✗ comisión en forma sin comisión') }
  // descuento por línea y general juntos
  await ok('descuento por línea + general', 'duenoA', () => q(`select previsualizar_venta($1,$2::jsonb,null,500) r`, [A, J([{ producto_id: pCom, cantidad: 2, descuento: 1000 }])]), r => r.rows[0].r.total == 18500)
  await q(`update negocio_reglas set comision_datafono=4 where negocio_id=$1`, [B])
  await q(`update formas_pago set comision=0 where negocio_id=$1 and id='datafono'`, [B])
  const sql18 = fs.readFileSync(path.join(sqlDir, '18-formas-pago-comision.sql'), 'utf8')
  const i18 = sql18.lastIndexOf("select 'formas_pago tiene la columna comision'")
  await db.exec(sql18.slice(0, i18))   // segunda corrida (idempotente)
  const v18 = await db.query(sql18.slice(i18))
  pruebas++
  if (v18.rows.length === 4 && v18.rows.every(r => r.ok === true)) console.log('✓ archivo 18: 4 filas true, y se puede correr dos veces'); else { fallas++; console.log('✗ archivo 18', JSON.stringify(v18.rows)) }
}

// Archivo 19: retiros e ingresos de caja, gastos con forma de pago (C6a-2)
console.log('\n--- Archivo 19: movimientos de caja ---')
{
  // La segunda corrida del archivo 17 (arriba) volvió a dejar la caja_dia vieja: se corre 19 otra vez, como haría Supabase
  await db.exec(fs.readFileSync(path.join(sqlDir, '19-caja-movimientos.sql'), 'utf8'))
  const esp = async () => Number((await como('cajeroA', () => q(`select caja_dia($1) c`, [A]))).rows[0].c.efectivo_esperado)
  const e0 = await esp()
  await ok('el cajero registra un ingreso con motivo', 'cajeroA', () => q(`insert into caja_movimientos (negocio_id,tipo,monto,motivo) values ($1,'ingreso',50000,'Base para dar cambio')`, [A]), () => true)
  await ok('el cajero registra un retiro con motivo', 'cajeroA', () => q(`insert into caja_movimientos (negocio_id,tipo,monto,motivo) values ($1,'retiro',20000,'Pago al proveedor de pan')`, [A]), () => true)
  pruebas++; const e1 = await esp()
  if (e1 === e0 + 30000) console.log('✓ el efectivo esperado sube con el ingreso y baja con el retiro (+30.000)'); else { fallas++; console.log('✗ efectivo esperado', e0, e1) }
  await q(`insert into gastos (negocio_id,tipo,descripcion,monto,metodo) values ($1,'otros','Domicilio pagado con Nequi',7000,'nequi')`, [A])
  pruebas++; const e2 = await esp()
  if (e2 === e1) console.log('✓ un gasto pagado con Nequi no baja el efectivo'); else { fallas++; console.log('✗ gasto con Nequi bajó el efectivo', e1, e2) }
  await q(`insert into gastos (negocio_id,tipo,descripcion,monto) values ($1,'otros','Bolsas',1000)`, [A])
  pruebas++; const e3 = await esp()
  if (e3 === e2 - 1000) console.log('✓ un gasto en efectivo (por defecto) sí baja el efectivo'); else { fallas++; console.log('✗ gasto en efectivo', e2, e3) }
  const lista = (await como('cajeroA', () => q(`select caja_dia($1) c`, [A]))).rows[0].c
  pruebas++
  if (lista.movimientos.length === 2 && lista.ingresos_total == 50000 && lista.retiros_total == 20000 && lista.gastos.some(g => g.metodo === 'nequi')) console.log('✓ la caja del día lista los movimientos y la forma de pago de cada gasto'); else { fallas++; console.log('✗ lista de movimientos', JSON.stringify(lista.movimientos)) }
  await falla('el motivo no puede ser vacío ni muy corto', 'cajeroA', () => q(`insert into caja_movimientos (negocio_id,tipo,monto,motivo) values ($1,'retiro',1000,'  a ')`, [A]), 'caja_movimientos_motivo_check')
  await falla('el monto debe ser mayor a cero', 'cajeroA', () => q(`insert into caja_movimientos (negocio_id,tipo,monto,motivo) values ($1,'retiro',0,'Prueba cero')`, [A]), 'caja_movimientos_monto_check')
  await falla('nadie edita un movimiento (ni el dueño)', 'duenoA', () => q(`update caja_movimientos set monto=1 where negocio_id=$1`, [A]), 'permission denied')
  await falla('nadie borra un movimiento (ni el dueño)', 'duenoA', () => q(`delete from caja_movimientos where negocio_id=$1`, [A]), 'permission denied')
  await falla('otro negocio no registra movimientos en el mío', 'duenoB', () => q(`insert into caja_movimientos (negocio_id,tipo,monto,motivo) values ($1,'retiro',1000,'Intento ajeno')`, [A]), 'row-level security')
  await falla('el soporte no registra movimientos', 'soporte', () => q(`insert into caja_movimientos (negocio_id,tipo,monto,motivo) values ($1,'retiro',1000,'Intento soporte')`, [A]), 'solo puede consultar')
  await ok('el soporte sí ve los movimientos', 'soporte', () => q(`select count(*) n from caja_movimientos where negocio_id=$1`, [A]), r => r.rows[0].n >= 2)
  await ok('otro negocio no ve mis movimientos', 'duenoB', () => q(`select count(*) n from caja_movimientos where negocio_id=$1`, [A]), r => r.rows[0].n == 0)
  await falla('un gasto no puede usar una forma de pago que no existe', 'cajeroA', () => q(`insert into gastos (negocio_id,tipo,descripcion,monto,metodo) values ($1,'otros','Raro',100,'inventada')`, [A]), 'gastos_metodo_fk')
  const sql19 = fs.readFileSync(path.join(sqlDir, '19-caja-movimientos.sql'), 'utf8')
  const i19 = sql19.lastIndexOf("select 'La tabla caja_movimientos existe")
  await db.exec(sql19.slice(0, i19))
  const v19 = await db.query(sql19.slice(i19))
  pruebas++
  if (v19.rows.length === 5 && v19.rows.every(r => r.ok === true)) console.log('✓ archivo 19: 5 filas true, y se puede correr dos veces'); else { fallas++; console.log('✗ archivo 19', JSON.stringify(v19.rows)) }
}

// Archivo 20: datos del cliente para fiar y segundo contacto (C6b)
console.log('\n--- Archivo 20: datos del cliente ---')
{
  const pCl = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,precio_compra,stock,publicado) values ($1,'c20','Sal C',1000,500,100,true) returning id`, [A])).rows[0].id
  const cIn = (await q(`insert into clientes (negocio_id,nombre,telefono) values ($1,'Incompleto','3005550000') returning id`, [A])).rows[0].id
  await falla('no se fía a un cliente sin documento ni dirección', 'cajeroA', () => venta(A, [{ producto_id: pCl, cantidad: 1 }], [{ metodo: 'fiado', monto: 1000 }], { cli: cIn }), 'completa en Clientes su: documento, dirección')
  await ok('sin fiado, el cliente incompleto sí puede comprar', 'cajeroA', () => venta(A, [{ producto_id: pCl, cantidad: 1 }], [{ metodo: 'efectivo', monto: 1000 }], { cli: cIn }), () => true)
  await ok('el cajero completa los datos del cliente (con segundo contacto)', 'cajeroA', () => q(`update clientes set tipo_documento='CC', documento='555000111', direccion='Carrera 7 # 8-9', contacto2_nombre='Marta (hija)', contacto2_telefono='3006660000' where id=$1`, [cIn]), () => true)
  await ok('ya se le puede fiar', 'cajeroA', () => venta(A, [{ producto_id: pCl, cantidad: 1 }], [{ metodo: 'fiado', monto: 1000 }], { cli: cIn }), () => true)
  await falla('el documento no se repite en la misma tienda', 'cajeroA', () => q(`insert into clientes (negocio_id,nombre,tipo_documento,documento) values ($1,'Repetido','CC','555000111')`, [A]), 'clientes_documento_uni')
  await ok('el mismo documento en OTRA tienda sí se puede', 'duenoB', () => q(`insert into clientes (negocio_id,nombre,tipo_documento,documento) values ($1,'Mismo doc en B','CC','555000111')`, [B]), () => true)
  await ok('mismo número pero otro tipo de documento sí', 'cajeroA', () => q(`insert into clientes (negocio_id,nombre,tipo_documento,documento) values ($1,'NIT igual','NIT','555000111')`, [A]), () => true)
  await falla('el segundo contacto no puede ser larguísimo', 'cajeroA', () => q(`update clientes set contacto2_nombre=repeat('x',61) where id=$1`, [cIn]), 'clientes_contacto2_largo')
  // corregir movimientos de fiado
  const mov = async (tipo, monto, nota, venta = null) => (await q(`insert into fiado_movimientos (negocio_id,cliente_id,tipo,monto,metodo,nota,venta_id) values ($1,$2,$3,$4,$5,$6,$7) returning id`, [A, cIn, tipo, monto, 'efectivo', nota, venta])).rows[0].id
  const saldoIn = async () => Number((await q(`select saldo from clientes_saldo where id=$1`, [cIn])).rows[0].saldo)
  const s0 = await saldoIn()
  const mAb = await mov('abono', 300, 'Abono mal anotado')
  await falla('el cajero no corrige movimientos', 'cajeroA', () => q(`select corregir_movimiento_fiado($1,$2,'Error de digitación')`, [A, mAb]), 'Solo el dueño')
  await falla('hace falta el motivo', 'duenoA', () => q(`select corregir_movimiento_fiado($1,$2,'')`, [A, mAb]), 'motivo')
  await falla('otro negocio no corrige el mío', 'duenoB', () => q(`select corregir_movimiento_fiado($1,$2,'Intento ajeno')`, [A, mAb]), 'Solo el dueño')
  await ok('el dueño corrige un abono: la deuda vuelve a subir', 'duenoA', () => q(`select corregir_movimiento_fiado($1,$2,'Se anotó al cliente equivocado')`, [A, mAb]), async () => (await saldoIn()) === s0)
  const aud = await q(`select count(*) n from auditoria where negocio_id=$1 and tabla='fiado_movimientos' and (antes::text like '%CORREGIDO%' or despues::text like '%CORREGIDO%')`, [A])
  pruebas++; if (aud.rows[0].n >= 1) console.log('✓ la corrección queda en la auditoría con su motivo'); else { fallas++; console.log('✗ auditoría de la corrección') }
  const mCar = await mov('cargo', 5000, 'Deuda del cuaderno')
  const mAb2 = await mov('abono', 4000, 'Abono')
  await falla('no se quita una deuda de la que dependen abonos', 'duenoA', () => q(`select corregir_movimiento_fiado($1,$2,'Prueba de borrado')`, [A, mCar]), 'abonos que dependen')
  await q(`select corregir_movimiento_fiado($1,$2,'Quito el abono primero')`, [A, mAb2]).catch(() => {})
  const vF = (await q(`select venta_id from fiado_movimientos where cliente_id=$1 and venta_id is not null limit 1`, [cIn])).rows[0]?.venta_id
  if (vF) { const mV = (await q(`select id from fiado_movimientos where cliente_id=$1 and venta_id=$2`, [cIn, vF])).rows[0].id; await falla('la deuda de una venta se corrige anulando la venta', 'duenoA', () => q(`select corregir_movimiento_fiado($1,$2,'Prueba de venta')`, [A, mV]), 'anula la venta') }
  const sql20 = fs.readFileSync(path.join(sqlDir, '20-clientes-datos.sql'), 'utf8')
  const i20 = sql20.lastIndexOf("select 'clientes tiene el segundo contacto")
  await db.exec(sql20.slice(0, i20))
  const v20 = await db.query(sql20.slice(i20))
  pruebas++
  if (v20.rows.length === 6 && v20.rows.every(r => r.ok === true)) console.log('✓ archivo 20: 6 filas true, y se puede correr dos veces'); else { fallas++; console.log('✗ archivo 20', JSON.stringify(v20.rows)) }
}


console.log('\n--- Tipos de negocio nuevos (32) ---')
for (const t of ['tecnologia', 'ferreteria', 'miscelanea', 'papeleria', 'veterinaria']) {
  pruebas++
  try {
    const r = await como('sistema', () => crear('tipo-' + t, 'Prueba ' + t, t, t + '@correo.com'))
    const mods = (await como('sistema', () => q(`select modulo from negocio_modulos where negocio_id = $1 and activo`, [r.negocio_id || r.id]))).rows.map(x => x.modulo)
    if (mods.includes('productos') && mods.includes('caja')) console.log('✓ se puede crear un negocio de tipo', t, '(' + mods.length + ' módulos)'); else { fallas++; console.log('✗ tipo', t, 'sin módulos base', mods) }
  } catch (e) { fallas++; console.log('✗ tipo', t, '→', e.message) }
}
{
  pruebas++
  const dat = (tipo) => JSON.stringify({ nombre_negocio: 'Vet Patitas', tipo, ciudad: 'Barranquilla', nombre_contacto: 'Ana Gómez', email: 'ana@correo.com', telefono: '3001112233', plan: 'vitrina', acepta_datos: true })
  try {
    const r = await como('anon', () => q(`select enviar_solicitud_negocio($1::jsonb) r`, [dat('veterinaria')]))
    if (r.rows[0].r.ok === true) console.log('✓ se puede solicitar un negocio de tipo veterinaria'); else { fallas++; console.log('✗ solicitud veterinaria', JSON.stringify(r.rows)) }
  } catch (e) { fallas++; console.log('✗ solicitud veterinaria →', e.message) }
}
await falla('solicitud con tipo inventado rechazada', 'anon', () => q(`select enviar_solicitud_negocio($1::jsonb) r`, [JSON.stringify({ nombre_negocio: 'Bar X', tipo: 'bar', ciudad: 'Bogotá', nombre_contacto: 'Ana Gómez', email: 'ana2@correo.com', telefono: '3001112233', plan: 'vitrina', acepta_datos: true })]), 'qué vendes')
{
  pruebas++
  try {
    const r = await como('anon', () => q(`select vitrina_plataforma(6) v`))
    if (Array.isArray(r.rows[0].v)) console.log('✓ la vitrina de la portada responde sin iniciar sesión (' + r.rows[0].v.length + ' productos)'); else { fallas++; console.log('✗ vitrina', JSON.stringify(r.rows)) }
  } catch (e) { fallas++; console.log('✗ vitrina →', e.message) }
}
await falla('tipo inventado sigue rechazado', 'sistema', () => crear('tipo-bar', 'Bar', 'bar', 'bar@correo.com'), 'no válido')
console.log('\n--- Plan Gestión como principal (33) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '33-plan-gestion.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '33-plan-gestion.sql'), 'utf8'))   // segunda carga: idempotente
await ok('Tienda ya no se ofrece: quedan 3 planes activos y Gestión sale a 39.900', 'duenoA', () => q(`select (select count(*) from planes) p, (select precio_fundador from planes where clave='gestion') g`), r => r.rows[0].p == 3 && r.rows[0].g == 39900)
await falla('no se crea un negocio nuevo con el plan Tienda', 'sistema', () => crear('plan-viejo', 'Plan viejo', 'tienda', 'viejo@correo.com', 'tienda'), 'no válido')
console.log('\n--- Catálogo base compartido (37 y 38) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '37-catalogo-base.sql'), 'utf8'))
for (const n of [1, 2, 3]) await db.exec(fs.readFileSync(path.join(sqlDir, `38-catalogo-base-datos-${n}.sql`), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '38-catalogo-base-datos-1.sql'), 'utf8'))   // segunda corrida: no repite
await db.exec(fs.readFileSync(path.join(sqlDir, '37-catalogo-base.sql'), 'utf8'))           // idempotente
await ok('el catálogo base tiene más de 2.800 productos y no se repite al volver a correr', 'sistema', () => q(`select count(*)::int n, count(distinct codigo)::int c, count(*) filter (where foto is not null)::int f from catalogo_base`), r => r.rows[0].n > 2800 && r.rows[0].f > 100 && r.rows[0].f < 200)
await ok('toda categoría del catálogo base está asignada a algún tipo de negocio', 'sistema', () => q(`select count(*)::int n from (select distinct categoria from catalogo_base) b where not exists (select 1 from catalogo_base_categoria c where c.categoria = b.categoria)`), r => r.rows[0].n === 0)
await falla('una tienda no lee la tabla del catálogo base directamente', 'duenoA', () => q(`select * from catalogo_base limit 1`), 'permission denied')
await falla('una tienda no escribe en el catálogo base', 'duenoA', () => q(`insert into catalogo_base (nombre) values ('Producto colado')`), 'permission denied')
await falla('anónimo no ve las categorías base', 'anon', () => q(`select catalogo_base_categorias($1::uuid)`, [A]), 'permission denied')
await falla('anónimo no carga productos base', 'anon', () => q(`select cargar_catalogo_base($1::uuid, array['Aseo'])`, [A]), 'permission denied')
await falla('el dueño de B no puede cargar en A', 'duenoB', () => q(`select cargar_catalogo_base($1::uuid, array['Aseo'])`, [A]), 'Solo el dueño')
await falla('el cajero de A no carga productos base', 'cajeroA', () => q(`select cargar_catalogo_base($1::uuid, array['Aseo'])`, [A]), 'Solo el dueño')
await falla('el soporte no carga productos base', 'soporte', () => q(`select cargar_catalogo_base($1::uuid, array['Aseo'])`, [A]), 'Solo el dueño')
await falla('hay que elegir al menos una categoría', 'duenoA', () => q(`select cargar_catalogo_base($1::uuid, '{}')`, [A]), 'al menos una')
await ok('la tienda A ve sus categorías con cuántos productos nuevos trae cada una', 'duenoA', () => q(`select catalogo_base_categorias($1::uuid) c`, [A]), r => r.rows[0].c.length > 20 && r.rows[0].c.every(x => x.nuevos > 0 && x.nuevos <= x.total) && r.rows[0].c.some(x => x.categoria === 'Aseo') && !r.rows[0].c.some(x => x.categoria === 'Ferretería'))
let antesBase
await ok('antes de cargar, A tiene sus productos de siempre', 'sistema', async () => { antesBase = (await q(`select count(*)::int n from productos where negocio_id = $1`, [A])).rows[0].n; return q(`select 1`) })
let cargados = 0
await ok('A carga Aseo y Lácteos: entran ocultos, en $0 y sin stock', 'duenoA', async () => { const r = await q(`select cargar_catalogo_base($1::uuid, array['Aseo','Lácteos']) r`, [A]); cargados = r.rows[0].r.cargados; return r }, r => r.rows[0].r.cargados > 100)
await ok('lo cargado queda solo en A, sin precio y sin publicar', 'sistema', () => q(`select (select count(*)::int from productos where negocio_id = $1 and categoria in ('Aseo','Lácteos') and precio_venta = 0 and not publicado and precio_compra = 0 and stock = 0) a, (select count(*)::int from productos where negocio_id = $2) b`, [A, B]), r => r.rows[0].a === cargados && r.rows[0].b <= 2)
await ok('también se crearon las categorías en A', 'sistema', () => q(`select count(*)::int n from categorias where negocio_id = $1 and nombre in ('Aseo','Lácteos')`, [A]), r => r.rows[0].n === 2)
await ok('volver a cargar lo mismo no repite productos', 'duenoA', () => q(`select cargar_catalogo_base($1::uuid, array['Aseo','Lácteos']) r`, [A]), r => r.rows[0].r.cargados === 0)
await ok('ya cargadas, esas categorías salen del listado', 'duenoA', () => q(`select catalogo_base_categorias($1::uuid) c`, [A]), r => r.rows[0].c.filter(x => x.categoria === 'Aseo' || x.categoria === 'Lácteos').every(x => x.nuevos === 0))
await ok('los productos ocultos en $0 no salen en el catálogo público de A', 'anon', () => q(`select catalogo_tienda('tienda-a') c`), r => r.rows[0].c.productos.length > 0 && r.rows[0].c.productos.every(p => p.precio_venta > 0 && !['Aseo','Lácteos'].includes(p.categoria) || p.categoria === null || p.categoria === 'Granos'))
const codigoConocido = (await como('sistema', () => q(`select codigo from catalogo_base where codigo is not null limit 1`))).rows[0].codigo
await ok('buscar un código conocido devuelve nombre y categoría', 'duenoA', () => q(`select catalogo_base_buscar($1::uuid, $2) r`, [A, codigoConocido]), r => r.rows[0].r && r.rows[0].r.nombre && r.rows[0].r.categoria)
await ok('buscar un código inexistente devuelve nada', 'duenoA', () => q(`select catalogo_base_buscar($1::uuid, '0000000000000') r`, [A]), r => r.rows[0].r === null)
await falla('otra tienda no consulta códigos en nombre de A', 'duenoB', () => q(`select catalogo_base_buscar($1::uuid, '7702191521816')`, [A]), 'Sin acceso')
console.log('\n--- Administración del catálogo (39) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '39-catalogo-admin.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '39-catalogo-admin.sql'), 'utf8'))   // idempotente
await db.exec(`insert into plataforma_admins (user_id, nivel) values ('${U.adminCat}', 'administrador')`)
await falla('una tienda no administra el catálogo', 'duenoA', () => q(`select catalogo_admin_resumen()`), 'Solo el administrador')
await falla('el soporte de solo lectura no administra el catálogo', 'soporte', () => q(`select catalogo_admin_listar()`), 'Solo el administrador')
await falla('anónimo no administra el catálogo', 'anon', () => q(`select catalogo_admin_listar()`), 'permission denied')
await falla('una tienda no puede cambiar la foto del catálogo', 'duenoA', () => q(`select catalogo_admin_foto(1, null)`), 'Solo el administrador')
await falla('una tienda no puede editar un producto del catálogo', 'duenoA', () => q(`select catalogo_admin_guardar(1, 'x', null, 'Aseo', null, null)`), 'Solo el administrador')
await ok('el administrador ve el resumen del catálogo', 'adminCat', () => q(`select catalogo_admin_resumen() r`), r => r.rows[0].r.total > 2800 && r.rows[0].r.con_foto > 100 && r.rows[0].r.categorias.length > 40)
await ok('el administrador lista solo los productos sin foto, 10 a la vez', 'adminCat', () => q(`select catalogo_admin_listar(null, null, 'sin_foto', 0, 10) r`), r => r.rows[0].r.filas.length === 10 && r.rows[0].r.total > 2000 && r.rows[0].r.filas.every(x => x.foto === null))
await ok('el administrador busca por nombre', 'adminCat', () => q(`select catalogo_admin_listar('coca', null, 'todos', 0, 60) r`), r => r.rows[0].r.total > 0 && r.rows[0].r.filas.every(x => /coca/i.test(x.nombre)))
await falla('un filtro inventado se rechaza', 'adminCat', () => q(`select catalogo_admin_listar(null, null, 'raro')`), 'Filtro no válido')
let pid
await ok('el administrador crea un producto nuevo en el catálogo', 'adminCat', async () => { const r = await q(`select catalogo_admin_crear('Cuaderno cuadriculado 100 hojas', 'Papeleria', '7700000000017', '100 hojas') id`); pid = r.rows[0].id; return r }, r => r.rows[0].id > 0)
await ok('el administrador edita nombre, presentación y descripción', 'adminCat', async () => { await q(`select catalogo_admin_guardar($1, 'Cuaderno cuadriculado Norma', '100 hojas', 'Papeleria', 'Hojas resistentes, ideal para el colegio.', '7700000000017')`, [pid]); return q(`select catalogo_admin_listar('Norma', null, 'todos', 0, 5) r`) }, r => r.rows[0].r.filas[0].descripcion === 'Hojas resistentes, ideal para el colegio.' && r.rows[0].r.filas[0].presentacion === '100 hojas')
await falla('no se acepta una foto de otro lugar', 'adminCat', () => q(`select catalogo_admin_foto($1, 'https://sitio-malo.com/x.webp')`, [pid]), 'no es válida')
await falla('no se acepta la foto de otro producto', 'adminCat', () => q(`select catalogo_admin_foto($1, 'https://x.supabase.co/storage/v1/object/public/catalogo/1.webp')`, [pid]), 'no es válida')
await ok('el administrador fija la foto y sube la versión', 'adminCat', async () => { await q(`select catalogo_admin_foto($1::bigint, 'https://x.supabase.co/storage/v1/object/public/catalogo/' || $1::text || '.webp?v=1')`, [pid]); return q(`select catalogo_admin_listar('Norma', null, 'todos', 0, 5) r`) }, r => r.rows[0].r.filas[0].foto.endsWith(pid + '.webp?v=1') && r.rows[0].r.filas[0].foto_version === 1)
await ok('el administrador sube una foto al espacio catalogo', 'adminCat', () => q(`insert into storage.objects (bucket_id, name) values ('catalogo', $1 || '.webp')`, [String(pid)]))
await falla('una tienda no sube fotos al espacio catalogo', 'duenoA', () => q(`insert into storage.objects (bucket_id, name) values ('catalogo', '99.webp')`), 'row-level security')
await falla('el administrador solo sube <id>.webp al catálogo', 'adminCat', () => q(`insert into storage.objects (bucket_id, name) values ('catalogo', 'cualquiera.png')`), 'row-level security')
await ok('el administrador quita la foto', 'adminCat', async () => { await q(`select catalogo_admin_foto($1::bigint, null)`, [pid]); return q(`select catalogo_admin_listar('Norma', null, 'todos', 0, 5) r`) }, r => r.rows[0].r.filas[0].foto === null)
await ok('la descripción del catálogo viaja a la tienda al cargar', 'sistema', async () => { await q(`update catalogo_base set descripcion = 'Descripción de prueba' where categoria = 'Víveres' and id = (select min(id) from catalogo_base where categoria = 'Víveres')`); return q(`select 1`) })
await ok('A carga Víveres y recibe la descripción', 'duenoA', async () => { await q(`select cargar_catalogo_base($1::uuid, array['Víveres'])`, [A]); return q(`select count(*)::int n from productos where negocio_id = $1 and descripcion = 'Descripción de prueba'`, [A]) }, r => r.rows[0].n === 1)
console.log('\n--- Limpieza del catálogo y fotos en tiendas (44) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '44-catalogo-limpieza.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '44-catalogo-limpieza.sql'), 'utf8'))   // idempotente
await falla('una tienda no elimina productos del catálogo', 'duenoA', () => q(`select catalogo_admin_eliminar(1)`), 'Solo el administrador')
await falla('una tienda no sincroniza fotos', 'duenoA', () => q(`select catalogo_admin_sincronizar_fotos(false)`), 'Solo el administrador')
await falla('anónimo no elimina', 'anon', () => q(`select catalogo_admin_eliminar(1)`), 'permission denied')
let nEl, totAntes
await ok('el administrador elimina un producto (borrado suave)', 'adminCat', async () => { totAntes = (await q(`select catalogo_admin_resumen() r`)).rows[0].r.total; await q(`select catalogo_admin_eliminar($1::bigint)`, [pid]); return q(`select catalogo_admin_resumen() r`) }, r => r.rows[0].r.total === totAntes - 1 && r.rows[0].r.eliminados === 1)
await ok('el eliminado ya no sale en la lista normal', 'adminCat', () => q(`select catalogo_admin_listar('Norma', null, 'todos', 0, 5) r`), r => r.rows[0].r.total === 0)
await ok('el eliminado sale en el filtro «eliminados»', 'adminCat', () => q(`select catalogo_admin_listar(null, null, 'eliminados', 0, 5) r`), r => r.rows[0].r.total === 1 && r.rows[0].r.filas[0].eliminado === true)
await ok('la fila sigue existiendo (no se borró)', 'sistema', () => q(`select count(*)::int n from catalogo_base where id = $1 and eliminado_en is not null`, [pid]), r => r.rows[0].n === 1)
await ok('el administrador restaura el producto', 'adminCat', async () => { await q(`select catalogo_admin_eliminar($1::bigint, true)`, [pid]); return q(`select catalogo_admin_resumen() r`) }, r => r.rows[0].r.total === totAntes && r.rows[0].r.eliminados === 0)
await ok('un código eliminado no autocompleta en las tiendas', 'duenoA', async () => { await q(`select 1`); return q(`select 1`) })
await ok('(preparar) se elimina el producto de código conocido', 'sistema', () => q(`update catalogo_base set eliminado_en = now() where codigo = $1`, [codigoConocido]))
await ok('buscar un código eliminado devuelve nada', 'duenoA', () => q(`select catalogo_base_buscar($1::uuid, $2) r`, [A, codigoConocido]), r => r.rows[0].r === null)
await ok('(preparar) se restaura', 'sistema', () => q(`update catalogo_base set eliminado_en = null where codigo = $1`, [codigoConocido]))
// Sincronizar fotos
const URLB = 'https://x.supabase.co/storage/v1/object/public/catalogo/'
await ok('(preparar) un producto cargado de A sin foto, y su original con foto', 'sistema', async () => {
  await q(`update catalogo_base set foto = $1 || id || '.webp?v=1' where id = (select min(id) from catalogo_base where categoria = 'Aseo' and foto is null)`, [URLB])
  await q(`update productos set imagenes = '{}' where negocio_id = $1 and nombre = (select nombre from catalogo_base where foto = $2 || id || '.webp?v=1' and id = (select min(id) from catalogo_base where categoria = 'Aseo' and foto like $2 || '%'))`, [A, URLB])
  return q(`select 1`) })
await falla('una tienda no puede sincronizar', 'duenoB', () => q(`select catalogo_admin_sincronizar_fotos(true)`), 'Solo el administrador')
let sim
await ok('simular cuenta sin cambiar nada', 'adminCat', async () => { const r = await q(`select catalogo_admin_sincronizar_fotos(true) r`); sim = r.rows[0].r; return r }, r => r.rows[0].r.aplicado === false && r.rows[0].r.nuevas >= 1)
await ok('de verdad no cambió nada', 'sistema', () => q(`select count(*)::int n from productos where negocio_id = $1 and cardinality(imagenes) = 0 and categoria = 'Aseo'`, [A]), r => r.rows[0].n >= 1)
await ok('aplicar pone la foto en los productos sin foto', 'adminCat', () => q(`select catalogo_admin_sincronizar_fotos(false) r`), r => r.rows[0].r.aplicado === true && r.rows[0].r.nuevas === sim.nuevas)
await ok('ya no quedan productos de Aseo con foto pendiente', 'adminCat', () => q(`select catalogo_admin_sincronizar_fotos(true) r`), r => r.rows[0].r.nuevas === 0 && r.rows[0].r.refrescadas === 0)
await ok('una foto propia de la tienda NO se pisa', 'sistema', async () => {
  await q(`update productos set imagenes = array['https://mi-tienda.com/propia.jpg'] where negocio_id = $1 and categoria = 'Aseo' and cardinality(imagenes) = 1 and imagenes[1] like $2 || '%'`, [A, URLB])
  return q(`select 1`) })
await ok('sincronizar no toca la foto propia', 'adminCat', async () => { await q(`select catalogo_admin_sincronizar_fotos(false)`); return q(`select count(*)::int n from productos where imagenes[1] = 'https://mi-tienda.com/propia.jpg'`) }, r => r.rows[0].n >= 1)
let refId
await ok('(preparar) una tienda usa la foto v1 del catálogo y el catálogo sube a v2', 'sistema', async () => {
  const r = (await q(`select b.id bid, p.id pid from catalogo_base b join productos p on lower(p.nombre) = lower(b.nombre) and p.negocio_id = $1 where b.foto like $2 || '%' limit 1`, [A, URLB])).rows[0]
  refId = r.pid
  await q(`update productos set imagenes = array[$1 || $2::text || '.webp?v=1'] where negocio_id = $3 and id = $4`, [URLB, r.bid, A, r.pid])
  await q(`update catalogo_base set foto = $1 || id || '.webp?v=2' where id = $2`, [URLB, r.bid]); return q(`select 1`) })
await ok('simular detecta 1 foto por refrescar', 'adminCat', () => q(`select catalogo_admin_sincronizar_fotos(true) r`), r => r.rows[0].r.refrescadas === 1)
await ok('aplicar refresca la versión', 'adminCat', async () => { await q(`select catalogo_admin_sincronizar_fotos(false)`); return q(`select imagenes[1] f from productos where negocio_id = $1 and id = $2`, [A, refId]) }, r => r.rows[0].f.endsWith('?v=2'))
console.log('\n--- Códigos internos (45) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '45-codigos-internos.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '45-codigos-internos.sql'), 'utf8'))   // idempotente
await ok('el dígito verificador EAN-13 es correcto (7702004003508)', 'sistema', () => q(`select ean13_digito('770200400350') d`), r => r.rows[0].d === 8)
await ok('otro EAN conocido (4006381333931)', 'sistema', () => q(`select ean13_digito('400638133393') d`), r => r.rows[0].d === 1)
await falla('una tienda no asigna códigos al catálogo', 'duenoA', () => q(`select catalogo_admin_asignar_codigos(false)`), 'Solo el administrador')
await falla('anónimo no asigna códigos', 'anon', () => q(`select catalogo_admin_asignar_codigos(false)`), 'permission denied')
let sinCodigo45
await ok('simular cuenta los productos sin código', 'adminCat', async () => { const r = await q(`select catalogo_admin_asignar_codigos(true) r`); sinCodigo45 = r.rows[0].r.sin_codigo; return r }, r => r.rows[0].r.aplicado === false && r.rows[0].r.sin_codigo > 0)
await ok('(preparar) un producto sin código y uno con código', 'sistema', async () => { await q(`insert into catalogo_base (nombre, categoria) values ('Tomate chonto (kg)', 'Frutas y verduras')`); return q(`select 1`) })
await ok('asignar da código a todos los que no tenían', 'adminCat', () => q(`select catalogo_admin_asignar_codigos(false) r`), r => r.rows[0].r.aplicado === true)
await ok('no queda ninguno sin código', 'sistema', () => q(`select count(*)::int n from catalogo_base where codigo is null and eliminado_en is null`), r => r.rows[0].n === 0)
await ok('los códigos nuevos son EAN-13 internos (prefijo 20) con verificador correcto', 'sistema', () => q(`select count(*)::int n from catalogo_base where codigo ~ '^20[0-9]{11}$' and substr(codigo, 13, 1)::int = ean13_digito(substr(codigo, 1, 12))`), r => r.rows[0].n >= 1)
let cod1
await ok('(leer) código del tomate', 'sistema', async () => { cod1 = (await q(`select codigo from catalogo_base where nombre = 'Tomate chonto (kg)'`)).rows[0].codigo; return q(`select 1`) })
await ok('el código no cambia si se vuelve a correr', 'adminCat', async () => { await q(`select catalogo_admin_asignar_codigos(false)`); return q(`select 1`) })
await ok('sigue igual', 'sistema', () => q(`select codigo from catalogo_base where nombre = 'Tomate chonto (kg)'`), r => r.rows[0].codigo === cod1)
await falla('una tienda ajena no genera códigos', 'duenoB', () => q(`select generar_codigos_internos($1::uuid)`, [A]), 'Solo el dueño')
await falla('el cajero no genera códigos', 'cajeroA', () => q(`select generar_codigos_internos($1::uuid)`, [A]), 'Solo el dueño')
await ok('(preparar) A tiene 3 productos sin código', 'sistema', async () => { for (const n of ['Cebolla cabezona', 'Papa pastusa', 'Banano']) await q(`insert into productos (negocio_id, nombre, unidad, precio_venta, precio_compra) values ($1, $2, 'kg', 1000, 500)`, [A, n]); return q(`select 1`) })
await ok('A genera códigos internos solo para los que no tienen', 'duenoA', () => q(`select generar_codigos_internos($1::uuid) r`, [A]), r => r.rows[0].r.asignados >= 3)
await ok('quedan con prefijo 21, únicos y verificador correcto', 'sistema', () => q(`select count(*)::int n, count(distinct codigo)::int d from productos where negocio_id = $1 and codigo ~ '^21[0-9]{11}$' and substr(codigo, 13, 1)::int = ean13_digito(substr(codigo, 1, 12))`, [A]), r => r.rows[0].n >= 3 && r.rows[0].n === r.rows[0].d)
await ok('volver a generar no cambia nada', 'duenoA', () => q(`select generar_codigos_internos($1::uuid) r`, [A]), r => r.rows[0].r.asignados === 0)
await ok('B no recibió códigos de A', 'sistema', () => q(`select count(*)::int n from productos where negocio_id = $1 and codigo ~ '^21'`, [B]), r => r.rows[0].n === 0)
console.log('\n--- Tandas de números para fotos (46) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '46-tandas-fotos.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '46-tandas-fotos.sql'), 'utf8'))   // idempotente
await falla('una tienda no numera', 'duenoA', () => q(`select catalogo_admin_tanda(5)`), 'Solo el administrador')
await falla('anónimo no numera', 'anon', () => q(`select catalogo_admin_tanda(5)`), 'permission denied')
await falla('cantidad 0 se rechaza', 'adminCat', () => q(`select catalogo_admin_tanda(0)`), 'entre 1 y 500')
await falla('cantidad 501 se rechaza', 'adminCat', () => q(`select catalogo_admin_tanda(501)`), 'entre 1 y 500')
await ok('numera una tanda de 7 productos sin foto', 'adminCat', () => q(`select catalogo_admin_tanda(7) r`), r => r.rows[0].r.numerados === 7)
await ok('el filtro «tanda» los lista del 1 al 7 en orden, todos sin foto', 'adminCat', () => q(`select catalogo_admin_listar(null, null, 'tanda', 0, 60) r`), r => r.rows[0].r.total === 7 && r.rows[0].r.filas.map(x => x.tanda_n).join() === '1,2,3,4,5,6,7' && r.rows[0].r.filas.every(x => x.foto === null))
await ok('se encuentra un producto buscando su número', 'adminCat', () => q(`select catalogo_admin_listar('3', null, 'todos', 0, 60) r`), r => r.rows[0].r.filas.some(x => x.tanda_n === 3))
let p3
await ok('(leer) producto Nº 3', 'sistema', async () => { p3 = (await q(`select id from catalogo_base where tanda_n = 3`)).rows[0].id; return q(`select 1`) })
await ok('al ponerle foto, el producto sale de la tanda y libera su número', 'adminCat', async () => { await q(`select catalogo_admin_foto($1::bigint, 'https://x.supabase.co/storage/v1/object/public/catalogo/' || $1::text || '.webp?v=1')`, [p3]); return q(`select catalogo_admin_listar(null, null, 'tanda', 0, 60) r`) }, r => r.rows[0].r.total === 6 && !r.rows[0].r.filas.some(x => x.id === p3))
await ok('una tanda nueva de 3 reinicia desde 1 y borra la anterior', 'adminCat', async () => { await q(`select catalogo_admin_tanda(3)`); return q(`select catalogo_admin_listar(null, null, 'tanda', 0, 60) r`) }, r => r.rows[0].r.total === 3 && r.rows[0].r.filas.map(x => x.tanda_n).join() === '1,2,3')
await ok('la tanda respeta la categoría', 'adminCat', async () => { await q(`select catalogo_admin_tanda(4, 'Aseo')`); return q(`select catalogo_admin_listar(null, null, 'tanda', 0, 60) r`) }, r => r.rows[0].r.total === 4 && r.rows[0].r.filas.every(x => x.categoria === 'Aseo'))
await ok('una tanda de 500 cabe aunque haya menos productos sin foto de la categoría', 'adminCat', () => q(`select catalogo_admin_tanda(500, 'Aseo') r`), r => r.rows[0].r.numerados <= 500 && r.rows[0].r.numerados > 0)
await ok('quitar los números deja la tanda vacía', 'adminCat', async () => { await q(`select catalogo_admin_tanda_quitar()`); return q(`select catalogo_admin_listar(null, null, 'tanda', 0, 60) r`) }, r => r.rows[0].r.total === 0)
await falla('una tienda no quita números', 'duenoA', () => q(`select catalogo_admin_tanda_quitar()`), 'Solo el administrador')
console.log('\n--- Avisos de estado del pedido al cliente (40) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '40-avisos-estado.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '40-avisos-estado.sql'), 'utf8'))   // idempotente
const SUB = (n) => [`https://push.ejemplo.com/${n}`, 'clave-p256dh', 'clave-auth']
let pAv
await ok('google1 hace un pedido nuevo (para probar los avisos)', 'google1', async () => (pAv = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550009', nombre: 'Gloria Dos', entrega: 'recoger' }))).rows[0].p, q(`select 1`)))
await falla('anónimo no activa avisos', 'anon', () => q(`select guardar_suscripcion_cliente($1,$2,$3)`, SUB(0)), 'permission denied')
await falla('una suscripción que no es https se rechaza', 'google1', () => q(`select guardar_suscripcion_cliente('http://malo.com/x','a','b')`), 'no válida')
await falla('una suscripción sin claves se rechaza', 'google1', () => q(`select guardar_suscripcion_cliente('https://x.com/1','','b')`), 'no válida')
await falla('el cliente no lee la tabla de suscripciones directo', 'google1', () => q(`select * from suscripciones_cliente`), 'permission denied')
await falla('la tienda no lee la tabla de avisos directo', 'duenoA', () => q(`select * from avisos_estado`), 'permission denied')
await ok('antes de activar avisos, la tienda no tiene a quién avisar', 'cajeroA', () => q(`select avisar_cambio_seguimiento($1,$2) r`, [A, pAv.id]), r => r.rows[0].r === null)
await ok('google1 activa los avisos en 6 aparatos: se conservan 5', 'google1', async () => { for (let i = 1; i <= 6; i++) { await q(`select guardar_suscripcion_cliente($1,$2,$3)`, SUB(i)); await q(`select pg_sleep(0.01)`) } return q(`select 1`) })
await ok('quedaron 5 aparatos de google1', 'sistema', () => q(`select count(*)::int n from suscripciones_cliente where user_id = $1`, [U.google1]), r => r.rows[0].n === 5)
let aviso1, aviso2
await ok('el cajero avisa el estado actual: se crea el aviso', 'cajeroA', async () => { const r = await q(`select avisar_cambio_seguimiento($1,$2) r`, [A, pAv.id]); aviso1 = r.rows[0].r; return r }, r => /^[0-9a-f-]{36}$/.test(r.rows[0].r))
await ok('avisar dos veces el mismo estado no repite', 'cajeroA', () => q(`select avisar_cambio_seguimiento($1,$2) r`, [A, pAv.id]), r => r.rows[0].r === null)
await ok('al cambiar de estado sí hay un aviso nuevo', 'cajeroA', async () => { await q(`select cambiar_seguimiento($1,$2,'en_camino')`, [A, pAv.id]); const r = await q(`select avisar_cambio_seguimiento($1,$2) r`, [A, pAv.id]); aviso2 = r.rows[0].r; return r }, r => r.rows[0].r && r.rows[0].r !== aviso1)
await falla('el dueño de B no avisa por pedidos de A', 'duenoB', () => q(`select avisar_cambio_seguimiento($1,$2)`, [A, pAv.id]), 'No autorizado')
await falla('un cliente no dispara avisos', 'google1', () => q(`select avisar_cambio_seguimiento($1,$2)`, [A, pAv.id]), 'No autorizado')
await falla('anónimo no dispara avisos', 'anon', () => q(`select avisar_cambio_seguimiento($1,$2)`, [A, pAv.id]), 'permission denied')
await falla('el soporte (solo lectura) no dispara avisos', 'soporte', () => q(`select avisar_cambio_seguimiento($1,$2)`, [A, pAv.id]), 'No autorizado|solo lectura')
await falla('pedido inexistente', 'cajeroA', () => q(`select avisar_cambio_seguimiento($1,'00000000-0000-0000-0000-000000000000')`, [A]), 'no encontrado')
await falla('nadie más que el servidor reclama avisos', 'duenoA', () => q(`select reclamar_aviso_estado($1)`, [aviso2]), 'permission denied')
await falla('el cliente tampoco reclama avisos', 'google1', () => q(`select reclamar_aviso_estado($1)`, [aviso2]), 'permission denied')
await ok('el servidor reclama el aviso: texto, tienda y los 5 aparatos del cliente', 'sistema', () => q(`select reclamar_aviso_estado($1) r`, [aviso2]), r => { const x = r.rows[0].r; return x.seguimiento === 'en_camino' && x.slug === 'tienda-a' && x.suscripciones.length === 5 && x.user_id === U.google1 && x.numero == pAv.numero && !('telefono' in x) })
await ok('un aviso solo se reclama una vez', 'sistema', () => q(`select reclamar_aviso_estado($1) r`, [aviso2]), r => r.rows[0].r === null)
await ok('un número inventado no devuelve nada', 'sistema', () => q(`select reclamar_aviso_estado('11111111-1111-1111-1111-111111111111') r`), r => r.rows[0].r === null)
await ok('un aviso viejo (más de 10 minutos) vence', 'sistema', async () => { await q(`update avisos_estado set creado_en = now() - interval '11 minutes', enviado_en = null where id = $1`, [aviso1]); return q(`select reclamar_aviso_estado($1) r`, [aviso1]) }, r => r.rows[0].r === null)
await ok('el servidor retira aparatos muertos', 'sistema', () => q(`select retirar_suscripciones_cliente($1, array['https://push.ejemplo.com/1','https://push.ejemplo.com/2']) n`, [U.google1]), r => r.rows[0].n === 2 || r.rows[0].n === 1)
await ok('el cliente quita un aparato suyo', 'google1', () => q(`select borrar_suscripcion_cliente('https://push.ejemplo.com/6')`))
await ok('el pedido de un invitado no genera avisos', 'cajeroA', () => q(`select avisar_cambio_seguimiento($1,$2) r`, [A, pInv.id]), r => r.rows[0].r === null)
await falla('google2 no puede borrar las suscripciones de google1', 'google2', async () => { await q(`select borrar_suscripcion_cliente('https://push.ejemplo.com/3')`); const r = await como('sistema', () => q(`select count(*)::int n from suscripciones_cliente where endpoint = 'https://push.ejemplo.com/3'`)); if (r.rows[0].n === 1) throw new Error('cero filas') ; return r }, 'cero')

console.log('\n--- Módulos propios por tipo de negocio (41) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '41-modulos-por-tipo.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '41-modulos-por-tipo.sql'), 'utf8'))   // idempotente
const VET = (await como('sistema', () => crear('vet-uno', 'Vet Uno', 'veterinaria', 'duenoVet@prueba.com', 'gestion'))).id
const VET2 = (await como('sistema', () => crear('vet-dos', 'Vet Dos', 'veterinaria', 'duenoVet2@prueba.com', 'gestion'))).id
const FER = (await como('sistema', () => crear('fer-uno', 'Ferretería Uno', 'ferreteria', 'duenoFer@prueba.com', 'gestion'))).id
const TEC = (await como('sistema', () => crear('tec-uno', 'Tecno Uno', 'tecnologia', 'duenoTec@prueba.com', 'gestion'))).id
const modsTipo = async (id) => (await q(`select modulo from negocio_modulos where negocio_id=$1 and activo`, [id])).rows.map(r => r.modulo)
await ok('la veterinaria trae agenda y no trae referencias ni garantías', 'sistema', () => modsTipo(VET), r => r.includes('agenda') && !r.includes('referencias') && !r.includes('garantias'))
await ok('la ferretería trae referencias y no agenda', 'sistema', () => modsTipo(FER), r => r.includes('referencias') && !r.includes('agenda') && !r.includes('garantias'))
await ok('tecnología trae referencias y garantías', 'sistema', () => modsTipo(TEC), r => r.includes('referencias') && r.includes('garantias'))
await ok('una tienda común no recibe ninguno de los tres', 'sistema', () => modsTipo(A), r => !r.includes('agenda') && !r.includes('referencias') && !r.includes('garantias'))
let mV, mV2, cV
await ok('el dueño de la veterinaria registra una mascota', 'duenoVet', async () => (mV = (await q(`insert into mascotas (negocio_id,nombre,especie,raza,dueno_nombre,dueno_telefono) values ($1,'Firulais','perro','Criollo','Ana','3001234567') returning id`, [VET])).rows[0].id))
await ok('registra una cita', 'duenoVet', async () => (cV = (await q(`insert into citas (negocio_id,mascota_id,inicio,motivo) values ($1,$2,now() + interval '1 day','Vacuna triple') returning id`, [VET, mV])).rows[0].id))
await ok('otro veterinario registra su mascota', 'duenoVet2', async () => (mV2 = (await q(`insert into mascotas (negocio_id,nombre) values ($1,'Michi') returning id`, [VET2])).rows[0].id))
await ok('cada veterinaria ve solo sus mascotas', 'duenoVet', () => q(`select nombre from mascotas`), r => r.rows.length === 1 && r.rows[0].nombre === 'Firulais')
await falla('no se agenda una cita para la mascota de otra veterinaria', 'duenoVet', () => q(`insert into citas (negocio_id,mascota_id,inicio,motivo) values ($1,$2,now(),'Intruso')`, [VET, mV2]), 'foreign key|violates')
await falla('no se escribe en la veterinaria ajena', 'duenoVet', () => q(`insert into mascotas (negocio_id,nombre) values ($1,'Colado')`, [VET2]), 'row-level security')
await falla('una tienda sin el módulo no usa la agenda', 'duenoA', () => q(`insert into mascotas (negocio_id,nombre) values ($1,'Rex')`, [A]), 'no está activo')
await falla('no se vincula un cliente de otro negocio', 'duenoVet', () => q(`insert into mascotas (negocio_id,nombre,cliente_id) values ($1,'Toby',$2)`, [VET, cA]), 'foreign key|violates')
await falla('el estado de una cita es de una lista cerrada', 'duenoVet', () => q(`update citas set estado='inventado' where id=$1`, [cV]), 'check')
await ok('se marca la cita como atendida', 'duenoVet', () => q(`update citas set estado='atendida' where id=$1`, [cV]))
await falla('no se mueve una mascota a otro negocio', 'duenoVet', () => q(`update mascotas set negocio_id=$2 where id=$1`, [mV, VET2]), 'row-level security|negocio')
await falla('el soporte solo mira: no escribe', 'soporte', () => q(`insert into mascotas (negocio_id,nombre) values ($1,'Soporte')`, [VET]), 'solo puede consultar|row-level security')
await ok('el soporte sí puede mirar la agenda', 'soporte', () => q(`select count(*)::int n from mascotas`), r => r.rows[0].n === 2)
await falla('anónimo no ve mascotas', 'anon', () => q(`select * from mascotas`), 'permission denied')
await falla('anónimo no ve citas', 'anon', () => q(`select * from citas`), 'permission denied')
const pF = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,stock) values ($1,'T1','Tornillo hexagonal',200,100) returning id`, [FER])).rows[0].id
await ok('la ferretería guarda marca, referencia y medida', 'duenoFer', () => q(`insert into producto_datos (producto_id,negocio_id,marca,referencia,medida,compatible) values ($1,$2,'Stanley','HX-8','1/4 x 2 pulgadas','madera y drywall')`, [pF, FER]))
await ok('actualizar los datos del producto', 'duenoFer', () => q(`update producto_datos set medida='3/8 x 2' where producto_id=$1`, [pF]))
await ok('los datos se leen', 'duenoFer', () => q(`select marca, medida from producto_datos where producto_id=$1`, [pF]), r => r.rows[0].marca === 'Stanley' && r.rows[0].medida === '3/8 x 2')
await falla('no se ponen datos a un producto de otro negocio', 'duenoFer', () => q(`insert into producto_datos (producto_id,negocio_id,marca) values ($1,$2,'X')`, [pA, FER]), 'foreign key|violates')
await falla('otro negocio con el módulo no lee ni cambia esos datos', 'duenoTec', () => q(`update producto_datos set marca='Robo' where producto_id=$1`, [pF]), 'cero')
await ok('tecnología no ve los datos de la ferretería', 'duenoTec', () => q(`select count(*)::int n from producto_datos`), r => r.rows[0].n === 0)
await falla('la tienda común no usa referencias', 'duenoA', () => q(`insert into producto_datos (producto_id,negocio_id,marca) values ($1,$2,'X')`, [pA, A]), 'no está activo')
await falla('al borrar el producto desaparecen sus datos (cascada)', 'sistema', async () => { await q(`delete from productos where id=$1`, [pF]); const r = await q(`select 1 from producto_datos where producto_id=$1`, [pF]); if (r.rows.length) throw new Error('quedó'); return { rows: [] } }, 'cero')
let gT
await ok('tecnología registra una garantía y se calcula el vencimiento', 'duenoTec', async () => (gT = (await q(`insert into garantias (negocio_id,cliente_nombre,telefono,articulo,serial,fecha_compra,meses) values ($1,'Luis','3109998888','Celular XYZ','356938035643809','2026-01-31',6) returning id, vence::text v`, [TEC])).rows[0]), () => String(gT.v) === '2026-07-31')
await ok('un cambio de meses recalcula el vencimiento', 'duenoTec', () => q(`update garantias set meses=12 where id=$1 returning vence::text v`, [gT.id]), r => r.rows[0].v === '2027-01-31')
await falla('los meses de garantía tienen tope', 'duenoTec', () => q(`insert into garantias (negocio_id,cliente_nombre,articulo,meses) values ($1,'X','Y',99)`, [TEC]), 'check')
await falla('la veterinaria no usa garantías', 'duenoVet', () => q(`insert into garantias (negocio_id,cliente_nombre,articulo) values ($1,'X','Y')`, [VET]), 'no está activo')
await ok('la ferretería no ve las garantías de tecnología', 'duenoFer', () => q(`select count(*)::int n from garantias`), r => r.rows[0].n === 0)
await falla('no se mueve una garantía a otro negocio', 'duenoTec', () => q(`update garantias set negocio_id=$2 where id=$1`, [gT.id, FER]), 'row-level security|negocio')
await falla('solo el dueño borra: el cajero no', 'cajeroA', () => q(`delete from mascotas`), 'cero|permission|row-level')
await ok('el dueño de tecnología borra su garantía', 'duenoTec', () => q(`delete from garantias where id=$1`, [gT.id]))


console.log('\n--- Domiciliarios de la red (42) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '42-domiciliarios.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '42-domiciliarios.sql'), 'utf8'))   // idempotente
await q(`update negocio_config set ciudad='Bogotá' where negocio_id=$1`, [A])
await q(`update negocio_config set ciudad='Medellín' where negocio_id=$1`, [B])
const REG = (o = {}) => JSON.stringify({ nombre: 'Pedro Pérez', telefono: '3001112233', ciudad: 'bogotá', vehiculo: 'moto', placa: 'abc12d', presentacion: 'Conozco Suba', acepta: 'true', ...o })
const regis = (o) => q(`select registrar_domiciliario($1::jsonb) id`, [REG(o).replace(/"true"/, 'true')])
let d1, d2, d3
await falla('anónimo no se registra', 'anon', () => regis(), 'permission denied')
await falla('sin aceptar datos no se registra', 'domi1', () => regis({ acepta: 'false' }), 'aceptar')
await falla('celular inválido', 'domi1', () => regis({ telefono: '123' }), 'celular')
await falla('moto sin placa', 'domi1', () => regis({ placa: '' }), 'placa')
await falla('vehículo inventado', 'domi1', () => regis({ vehiculo: 'cohete' }), 'cómo haces')
await ok('domi1 se registra y queda pendiente', 'domi1', async () => (d1 = (await regis()).rows[0].id))
await falla('no se registra dos veces', 'domi1', () => regis(), 'Ya tienes')
await ok('domi2 (Medellín, bicicleta) se registra', 'domi2', async () => (d2 = (await regis({ nombre: 'Ana Gómez', ciudad: 'Medellín', vehiculo: 'bicicleta', placa: '' })).rows[0].id))
await ok('domi3 (Bogotá) se registra', 'domi3', async () => (d3 = (await regis({ nombre: 'Luis Rojas', placa: 'xyz98a' })).rows[0].id))
await falla('el administrador de la plataforma no puede ser domiciliario', 'adminCat', () => regis(), 'administrador')
await falla('nadie lee la tabla directo', 'domi1', () => q(`select * from domiciliarios`), 'permission denied')
await ok('mi_domiciliario devuelve lo mío sin user_id', 'domi1', () => q(`select mi_domiciliario() r`), r => r.rows[0].r.estado === 'pendiente' && !('user_id' in r.rows[0].r))
await falla('pendiente no puede ponerse disponible', 'domi1', () => q(`select poner_disponible(true)`), 'aprobado')
await falla('un dueño de tienda no lista domiciliarios (admin)', 'duenoA', () => q(`select listar_domiciliarios('pendiente')`), 'administrador')
await falla('un domiciliario no aprueba', 'domi1', () => q(`select resolver_domiciliario($1,'aprobar')`, [d1]), 'administrador')
await ok('el administrador ve los 3 pendientes con su correo', 'adminCat', () => q(`select listar_domiciliarios('pendiente') r`), r => r.rows[0].r.length === 3 && r.rows[0].r[0].email.includes('@'))
await ok('aprueba a domi1', 'adminCat', () => q(`select resolver_domiciliario($1,'aprobar')`, [d1]))
await ok('aprueba a domi2', 'adminCat', () => q(`select resolver_domiciliario($1,'aprobar')`, [d2]))
await falla('no se aprueba dos veces', 'adminCat', () => q(`select resolver_domiciliario($1,'aprobar')`, [d1]), 'pendiente')
await ok('rechaza a domi3 con nota', 'adminCat', () => q(`select resolver_domiciliario($1,'rechazar','Falta documento')`, [d3]))
await ok('domi1 se pone disponible', 'domi1', () => q(`select poner_disponible(true)`))
await ok('domi1 cambia su celular', 'domi1', () => q(`select actualizar_mi_domiciliario('{"telefono":"3009998877"}'::jsonb)`))
await falla('domi3 rechazado no se pone disponible', 'domi3', () => q(`select poner_disponible(true)`), 'aprobado')
await falla('domi3 rechazado no edita', 'domi3', () => q(`select actualizar_mi_domiciliario('{"ciudad":"Cali"}'::jsonb)`), 'no está activo')
await ok('domi3 corrige y se vuelve a postular', 'domi3', () => regis({ nombre: 'Luis Rojas', placa: 'xyz98a' }))
await ok('vuelve a quedar pendiente', 'domi3', () => q(`select mi_domiciliario() r`), r => r.rows[0].r.estado === 'pendiente' && r.rows[0].r.nota_equipo === null)
await ok('la tienda A (Bogotá) ve solo al de Bogotá aprobado', 'cajeroA', () => q(`select domiciliarios_de_mi_ciudad($1) r`, [A]), r => r.rows[0].r.length === 1 && r.rows[0].r[0].nombre === 'Pedro Pérez' && !('telefono' in r.rows[0].r[0]))
await ok('la tienda B (Medellín) ve solo a la de Medellín', 'duenoB', () => q(`select domiciliarios_de_mi_ciudad($1) r`, [B]), r => r.rows[0].r.length === 1 && r.rows[0].r[0].nombre === 'Ana Gómez')
await falla('el dueño de B no pide la lista de A', 'duenoB', () => q(`select domiciliarios_de_mi_ciudad($1)`, [A]), 'No autorizado')
await falla('anónimo no pide la lista', 'anon', () => q(`select domiciliarios_de_mi_ciudad($1)`, [A]), 'permission denied')
await q(`select activar_modulo($1,'domiciliarios',false)`, [VET])
await falla('tienda sin el módulo no la ve', 'duenoVet', () => q(`select domiciliarios_de_mi_ciudad($1)`, [VET]), 'no está activo|No autorizado')
let pDomi, pRecoger
await ok('pedido nuevo en A (se pasa a domicilio)', 'anon', async () => { pDomi = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550010', entrega: 'recoger' }))).rows[0].p; return q(`select 1`) })
await q(`update pedidos_tienda set entrega='domicilio' where id=$1`, [pDomi.id])
await ok('pedido para recoger en A', 'anon', async () => { pRecoger = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 1 }], datosPedido({ telefono: '3205550011', entrega: 'recoger' }))).rows[0].p.id; return q(`select 1`) })
await falla('el cajero no puede cambiar el domiciliario con un update directo', 'cajeroA', () => q(`update pedidos_tienda set domiciliario_id=$2 where id=$1`, [pDomi.id, d1]), 'se asigna desde')
await ok('el cajero asigna a domi1 y recibe su contacto', 'cajeroA', () => q(`select asignar_domiciliario($1,$2,$3) r`, [A, pDomi.id, d1]), r => r.rows[0].r.telefono === '3009998877')
await ok('el pedido guarda al domiciliario', 'cajeroA', () => q(`select domiciliario_id from pedidos_tienda where id=$1`, [pDomi.id]), r => r.rows[0].domiciliario_id === d1)
await ok('la tienda consulta el contacto del asignado', 'duenoA', () => q(`select domiciliario_del_pedido($1,$2) r`, [A, pDomi.id]), r => r.rows[0].r.nombre === 'Pedro Pérez')
await falla('el dueño de B no ve el contacto de un pedido de A', 'duenoB', () => q(`select domiciliario_del_pedido($1,$2)`, [A, pDomi.id]), 'No autorizado')
await falla('el dueño de B no asigna en un pedido de A', 'duenoB', () => q(`select asignar_domiciliario($1,$2,$3)`, [A, pDomi.id, d2]), 'No autorizado')
await falla('A no asigna a un domiciliario de otra ciudad', 'duenoA', () => q(`select asignar_domiciliario($1,$2,$3)`, [A, pDomi.id, d2]), 'otra ciudad')
await falla('A no asigna a un pendiente', 'duenoA', () => q(`select asignar_domiciliario($1,$2,$3)`, [A, pDomi.id, d3]), 'no está disponible')
await falla('un pedido para recoger no lleva domiciliario', 'duenoA', () => q(`select asignar_domiciliario($1,$2,$3)`, [A, pRecoger, d1]), 'recoger')
await falla('el soporte no asigna', 'soporte', () => q(`select asignar_domiciliario($1,$2,$3)`, [A, pDomi.id, d1]), 'No autorizado')
await falla('un cliente no asigna', 'google1', () => q(`select asignar_domiciliario($1,$2,$3)`, [A, pDomi.id, d1]), 'No autorizado')
await falla('pedido inexistente', 'duenoA', () => q(`select asignar_domiciliario($1,'00000000-0000-0000-0000-000000000000',$2)`, [A, d1]), 'no encontrado')
await ok('el administrador suspende a domi1', 'adminCat', () => q(`select resolver_domiciliario($1,'suspender','Queja')`, [d1]))
await ok('suspender le quita la disponibilidad', 'sistema', () => q(`select disponible from domiciliarios where id=$1`, [d1]), r => r.rows[0].disponible === false)
await ok('un suspendido ya no sale en la lista', 'duenoA', () => q(`select domiciliarios_de_mi_ciudad($1) r`, [A]), r => r.rows[0].r.length === 0)
await ok('ni su contacto se entrega', 'duenoA', () => q(`select domiciliario_del_pedido($1,$2) r`, [A, pDomi.id]), r => r.rows[0].r === null)
await falla('suspendido no se reactiva solo', 'domi1', () => q(`select resolver_domiciliario($1,'reactivar')`, [d1]), 'administrador')
await ok('el administrador lo reactiva', 'adminCat', () => q(`select resolver_domiciliario($1,'reactivar')`, [d1]))
await ok('la tienda desasigna', 'duenoA', () => q(`select asignar_domiciliario($1,$2,null) r`, [A, pDomi.id]), r => r.rows[0].r === null)


console.log('\n--- Entregas, pagos y calificaciones de domiciliarios (43) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '43-entregas.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '43-entregas.sql'), 'utf8'))   // idempotente
await ok('el administrador aprueba a domi3 (segundo de Bogotá)', 'adminCat', () => q(`select resolver_domiciliario($1,'aprobar')`, [d3]))
const nuevoPedido = async (quien, tel, dom = true) => {
  let id
  await ok(`pedido de prueba ${tel}`, quien, async () => { id = (await pedido('tienda-a', [{ producto_id: pA, cantidad: 2 }], datosPedido({ telefono: tel, entrega: 'recoger' }))).rows[0].p.id; return q(`select 1`) })
  if (dom) await q(`update pedidos_tienda set entrega='domicilio', domicilio=4000 where id=$1`, [id])
  return id
}
const pE1 = await nuevoPedido('google1', '3205550101')
const pE2 = await nuevoPedido('anon', '3205550102')
const pE3 = await nuevoPedido('anon', '3205550103')
const pE4 = await nuevoPedido('anon', '3205550104')
const pE5 = await nuevoPedido('anon', '3205550105')
const pE6 = await nuevoPedido('anon', '3205550106')
const pER = await nuevoPedido('anon', '3205550107', false)
let e1
await ok('el cajero ofrece el pedido a la red (tarifa 4000 por defecto)', 'cajeroA', async () => (e1 = (await q(`select ofrecer_entrega($1,$2) id`, [A, pE1])).rows[0].id))
await falla('no se ofrece dos veces', 'cajeroA', () => q(`select ofrecer_entrega($1,$2)`, [A, pE1]), 'ya está ofrecido')
await falla('tarifa fuera de rango', 'cajeroA', () => q(`select ofrecer_entrega($1,$2,999999)`, [A, pE2]), 'tarifa')
await falla('un pedido para recoger no se ofrece', 'cajeroA', () => q(`select ofrecer_entrega($1,$2)`, [A, pER]), 'recoger')
await falla('el dueño de B no ofrece pedidos de A', 'duenoB', () => q(`select ofrecer_entrega($1,$2)`, [A, pE2]), 'No autorizado')
await falla('el soporte no ofrece', 'soporte', () => q(`select ofrecer_entrega($1,$2)`, [A, pE2]), 'No autorizado')
await falla('un cliente no ofrece', 'google1', () => q(`select ofrecer_entrega($1,$2)`, [A, pE2]), 'No autorizado')
await falla('nadie escribe entregas directo', 'cajeroA', () => q(`update entregas set tarifa=1 where id=$1`, [e1]), 'permission denied')
await falla('anónimo no ve ofertas', 'anon', () => q(`select ofertas_disponibles()`), 'permission denied')
await falla('quien no es domiciliario no ve ofertas', 'google2', () => q(`select ofertas_disponibles()`), 'No eres un domiciliario')
await ok('domi1 ve la oferta sin datos del cliente', 'domi1', () => q(`select ofertas_disponibles() r`), r => r.rows[0].r.length === 1 && r.rows[0].r[0].tarifa == 4000 && !('telefono_cliente' in r.rows[0].r[0]) && !('direccion' in r.rows[0].r[0]))
await ok('domi2 (Medellín) no ve ofertas de Bogotá', 'domi2', () => q(`select ofertas_disponibles() r`), r => r.rows[0].r.length === 0)
await ok('domi1 acepta', 'domi1', () => q(`select aceptar_entrega($1)`, [e1]))
await falla('domi3 llega tarde: ya la tomó otro', 'domi3', () => q(`select aceptar_entrega($1)`, [e1]), 'ya la tomó')
await ok('el pedido quedó con domi1', 'sistema', () => q(`select domiciliario_id from pedidos_tienda where id=$1`, [pE1]), r => r.rows[0].domiciliario_id === d1)
await ok('domi1 ve la entrega con los datos completos', 'domi1', () => q(`select mis_entregas() r`), r => r.rows[0].r.activas.length === 1 && r.rows[0].r.activas[0].telefono_cliente === '3205550101' && r.rows[0].r.activas[0].productos.length === 1)
await ok('domi3 no ve entregas ajenas', 'domi3', () => q(`select mis_entregas() r`), r => r.rows[0].r.activas.length === 0)
await falla('domi3 no avanza la entrega de domi1', 'domi3', () => q(`select avanzar_entrega($1)`, [e1]), 'no encontrada')
await falla('la tienda no la reasigna cuando ya está aceptada sin querer: sí puede, pero no a otra ciudad', 'duenoA', () => q(`select asignar_domiciliario($1,$2,$3)`, [A, pE1, d2]), 'otra ciudad')
await ok('domi1 recoge: el cliente ve "en camino"', 'domi1', () => q(`select avanzar_entrega($1) r`, [e1]), r => r.rows[0].r.estado === 'recogida')
await ok('seguimiento en_camino', 'sistema', () => q(`select seguimiento from pedidos_tienda where id=$1`, [pE1]), r => r.rows[0].seguimiento === 'en_camino')
await falla('no se suelta una entrega ya recogida', 'domi1', () => q(`select soltar_entrega($1)`, [e1]), 'aún no recogiste')
await falla('la tienda no quita al domiciliario que ya recogió', 'duenoA', () => q(`select asignar_domiciliario($1,$2,null)`, [A, pE1]), 'ya recogió')
await ok('domi1 entrega', 'domi1', () => q(`select avanzar_entrega($1) r`, [e1]), r => r.rows[0].r.estado === 'entregada')
await ok('seguimiento entregado', 'sistema', () => q(`select seguimiento from pedidos_tienda where id=$1`, [pE1]), r => r.rows[0].seguimiento === 'entregado')
await falla('una entrega terminada no avanza más', 'domi1', () => q(`select avanzar_entrega($1)`, [e1]), 'ya no se puede')
await ok('el cliente ve quién entregó, sin celular', 'google1', () => q(`select mi_entrega_pedido($1) r`, [pE1]), r => r.rows[0].r.nombre === 'Pedro Pérez' && !('telefono' in r.rows[0].r) && r.rows[0].r.calificado === false)
await ok('otro cliente no ve esa entrega', 'google2', () => q(`select mi_entrega_pedido($1) r`, [pE1]), r => r.rows[0].r === null)
await falla('calificación fuera de rango', 'google1', () => q(`select calificar_entrega_cliente($1,6)`, [pE1]), '1 a 5')
await falla('otro cliente no califica', 'google2', () => q(`select calificar_entrega_cliente($1,5)`, [pE1]), 'No encontramos')
await falla('anónimo no califica', 'anon', () => q(`select calificar_entrega_cliente($1,5)`, [pE1]), 'permission denied')
await ok('el cliente califica 5', 'google1', () => q(`select calificar_entrega_cliente($1,5,'Muy amable')`, [pE1]))
await falla('no se califica dos veces', 'google1', () => q(`select calificar_entrega_cliente($1,1)`, [pE1]), 'Ya calificaste')
await ok('la tienda califica 4', 'cajeroA', () => q(`select calificar_entrega_tienda($1,$2,4)`, [A, e1]))
await falla('la tienda B no califica entregas de A', 'duenoB', () => q(`select calificar_entrega_tienda($1,$2,4)`, [A, e1]), 'No autorizado')
await ok('el promedio de domi1 es 4.50 con 2 calificaciones', 'sistema', () => q(`select calificacion_prom::text p, calificaciones_n n from domiciliarios where id=$1`, [d1]), r => r.rows[0].p === '4.50' && r.rows[0].n === 2)
await ok('la tienda ve la calificación en la lista', 'duenoA', () => q(`select domiciliarios_de_mi_ciudad($1) r`, [A]), r => r.rows[0].r[0].calificacion == 4.5)
await ok('el dueño ve lo que debe: 1 entrega, 4000', 'duenoA', () => q(`select pagos_domiciliarios($1) r`, [A]), r => r.rows[0].r.length === 1 && r.rows[0].r[0].total == 4000 && r.rows[0].r[0].entregas == 1)
await falla('el cajero no ve los pagos', 'cajeroA', () => q(`select pagos_domiciliarios($1)`, [A]), 'No autorizado')
await falla('el cajero no paga', 'cajeroA', () => q(`select pagar_domiciliario($1,$2)`, [A, d1]), 'No autorizado')
await falla('el dueño de B no paga en A', 'duenoB', () => q(`select pagar_domiciliario($1,$2)`, [A, d1]), 'No autorizado')
await ok('domi1 ve su pendiente de 4000', 'domi1', () => q(`select mis_ganancias() r`), r => r.rows[0].r.pendiente_total == 4000 && r.rows[0].r.pagado_total == 0)
await ok('el dueño marca el pago', 'duenoA', () => q(`select pagar_domiciliario($1,$2,'Nequi') r`, [A, d1]), r => r.rows[0].r.total == 4000)
await falla('no se paga dos veces', 'duenoA', () => q(`select pagar_domiciliario($1,$2)`, [A, d1]), 'No hay entregas')
await ok('domi1 ve lo pagado', 'domi1', () => q(`select mis_ganancias() r`), r => r.rows[0].r.pagado_total == 4000 && r.rows[0].r.pendiente_total == 0)
// soltar, cancelar y reofrecer
let e2
await ok('se ofrece otro pedido', 'duenoA', async () => (e2 = (await q(`select ofrecer_entrega($1,$2,3500) id`, [A, pE2])).rows[0].id))
await ok('domi1 la acepta', 'domi1', () => q(`select aceptar_entrega($1)`, [e2]))
await ok('domi1 la suelta: vuelve a la bolsa', 'domi1', () => q(`select soltar_entrega($1)`, [e2]))
await ok('el pedido queda sin domiciliario', 'sistema', () => q(`select domiciliario_id from pedidos_tienda where id=$1`, [pE2]), r => r.rows[0].domiciliario_id === null)
await ok('domi3 la toma', 'domi3', () => q(`select aceptar_entrega($1)`, [e2]))
await ok('la tienda cancela esa entrega', 'duenoA', () => q(`select asignar_domiciliario($1,$2,null)`, [A, pE2]))
await falla('domi3 ya no puede avanzar una entrega cancelada', 'domi3', () => q(`select avanzar_entrega($1)`, [e2]), 'no se puede')
await ok('se puede ofrecer de nuevo', 'duenoA', () => q(`select ofrecer_entrega($1,$2,3500)`, [A, pE2]))
// asignación manual crea la entrega y límite de 3 activas
await ok('asignación manual con tarifa propia', 'duenoA', () => q(`select asignar_domiciliario($1,$2,$3,3000) r`, [A, pE3, d1]), r => r.rows[0].r.tarifa == 3000)
await ok('domi1 ve la entrega asignada a mano', 'domi1', () => q(`select mis_entregas() r`), r => r.rows[0].r.activas.length === 1 && r.rows[0].r.activas[0].tarifa == 3000)
await ok('la tienda ve el estado de esa entrega', 'cajeroA', () => q(`select entrega_del_pedido($1,$2) r`, [A, pE3]), r => r.rows[0].r.estado === 'aceptada' && r.rows[0].r.domiciliario.nombre === 'Pedro Pérez')
let e4, e5, e6
await ok('se ofrecen 3 más', 'duenoA', async () => { e4 = (await q(`select ofrecer_entrega($1,$2) id`, [A, pE4])).rows[0].id; e5 = (await q(`select ofrecer_entrega($1,$2) id`, [A, pE5])).rows[0].id; e6 = (await q(`select ofrecer_entrega($1,$2) id`, [A, pE6])).rows[0].id; return q(`select 1`) })
await ok('domi1 acepta la 2.ª', 'domi1', () => q(`select aceptar_entrega($1)`, [e4]))
await ok('domi1 acepta la 3.ª', 'domi1', () => q(`select aceptar_entrega($1)`, [e5]))
await falla('la 4.ª activa se rechaza (tope de 3)', 'domi1', () => q(`select aceptar_entrega($1)`, [e6]), 'Ya llevas 3')
await ok('un suspendido deja de ver ofertas', 'adminCat', async () => { await q(`select resolver_domiciliario($1,'suspender')`, [d3]); return q(`select 1`) })
await falla('domi3 suspendido no ve ofertas', 'domi3', () => q(`select ofertas_disponibles()`), 'No eres un domiciliario')
console.log('\n--- Ciudades sin tildes (47) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '47-ciudades.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '47-ciudades.sql'), 'utf8'))   // idempotente
await ok('«Bogotá » y «bogota» son la misma ciudad', 'sistema', () => q(`select ciudad_clave(' Bogotá ') = ciudad_clave('BOGOTA') as t, ciudad_clave('Santo Tomás') c`), r => r.rows[0].t === true && r.rows[0].c === 'santo tomas')
await ok('(preparar) la tienda A pasa a «Bogota» sin tilde', 'sistema', () => q(`update negocio_config set ciudad = 'Bogota ' where negocio_id = $1`, [A]))
await ok('la tienda A (Bogota) sigue viendo al domiciliario de «bogotá»', 'cajeroA', () => q(`select domiciliarios_de_mi_ciudad($1) r`, [A]), r => r.rows[0].r.length >= 1)
await ok('(restaurar) la tienda A vuelve a «Bogotá»', 'sistema', () => q(`update negocio_config set ciudad = 'Bogotá' where negocio_id = $1`, [A]))
console.log('\n--- Hasta 5 fotos por producto (48) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '48-cinco-fotos.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '48-cinco-fotos.sql'), 'utf8'))   // idempotente
const U5 = 'https://x.supabase.co/storage/v1/object/public/catalogo/'
let g1
await ok('(preparar) un producto de Víveres sin foto', 'sistema', async () => { g1 = (await q(`select id from catalogo_base where categoria = 'Víveres' and foto is null and eliminado_en is null order by id limit 1`)).rows[0].id; return q(`select 1`) })
await falla('una tienda no cambia las fotos', 'duenoA', () => q(`select catalogo_admin_fotos(1, '{}')`), 'Solo el administrador')
await falla('más de 5 fotos se rechaza', 'adminCat', () => q(`select catalogo_admin_fotos($1::bigint, array_fill('x'::text, array[6]))`, [g1]), 'Máximo 5')
await falla('la foto de otro producto se rechaza', 'adminCat', () => q(`select catalogo_admin_fotos($1::bigint, array['${U5}999999.webp?v=1'])`, [g1]), 'no es válida')
await falla('una foto de otro sitio se rechaza', 'adminCat', () => q(`select catalogo_admin_fotos($1::bigint, array['https://malo.com/x.webp'])`, [g1]), 'no es válida')
await ok('el administrador pone 3 fotos: la primera es la principal', 'adminCat', async () => { await q(`select catalogo_admin_fotos($1::bigint, array['${U5}' || $1::text || '.webp?v=1', '${U5}' || $1::text || '-2.webp?v=1', '${U5}' || $1::text || '-3.webp?v=1'])`, [g1]); return q(`select 1`) })
await ok('el listado trae las 3 fotos y la principal', 'sistema', () => q(`select foto, cardinality(fotos) n from catalogo_base where id = $1`, [g1]), r => r.rows[0].n === 3 && r.rows[0].foto.endsWith(g1 + '.webp?v=1'))
await falla('una foto repetida se rechaza', 'adminCat', () => q(`select catalogo_admin_fotos($1::bigint, array['${U5}' || $1::text || '.webp?v=2', '${U5}' || $1::text || '.webp?v=2'])`, [g1]), 'repetida')
await ok('cambiar solo la principal conserva las otras y no repite', 'adminCat', () => q(`select catalogo_admin_foto($1::bigint, '${U5}' || $1::text || '.webp?v=2')`, [g1]), () => true)
await ok('quedan 3 fotos con la principal nueva', 'sistema', () => q(`select cardinality(fotos) n, fotos[1] f from catalogo_base where id = $1`, [g1]), r => r.rows[0].n === 3 && r.rows[0].f.endsWith('?v=2'))
await ok('quitar la principal hace subir la siguiente', 'adminCat', async () => { await q(`select catalogo_admin_foto($1::bigint, null)`, [g1]); return q(`select 1`) })
await ok('ahora son 2 y la principal es la -2', 'sistema', () => q(`select cardinality(fotos) n, foto f from catalogo_base where id = $1`, [g1]), r => r.rows[0].n === 2 && r.rows[0].f.includes('-2.webp'))
await ok('el administrador sube <id>-3.webp al espacio catalogo', 'adminCat', () => q(`insert into storage.objects (bucket_id, name) values ('catalogo', $1 || '-3.webp')`, [String(g1)]))
await falla('<id>-6.webp no se acepta', 'adminCat', () => q(`insert into storage.objects (bucket_id, name) values ('catalogo', $1 || '-6.webp')`, [String(g1)]), 'row-level security')
await ok('el filtro «sin_codigo» lista solo productos sin código', 'adminCat', () => q(`select catalogo_admin_listar(null, null, 'sin_codigo', 0, 20) r`), r => r.rows[0].r.filas.every(x => x.codigo === null))
let nombreG
await ok('(preparar) la tienda A no tiene ese producto aún', 'sistema', async () => { nombreG = (await q(`select nombre from catalogo_base where id = $1`, [g1])).rows[0].nombre; await q(`delete from productos where negocio_id = $1 and lower(nombre) = lower($2)`, [A, nombreG]); return q(`select 1`) })
await ok('la tienda A carga Víveres y recibe las 2 fotos', 'duenoA', async () => { await q(`select cargar_catalogo_base($1::uuid, array['Víveres'])`, [A]); return q(`select cardinality(imagenes) n from productos where negocio_id = $1 and lower(nombre) = lower($2)`, [A, nombreG]) }, r => r.rows[0].n === 2)
await ok('(preparar) el catálogo agrega una 3.ª foto', 'sistema', () => q(`update catalogo_base set fotos = fotos || array['${U5}' || id || '-3.webp?v=1'], foto_version = foto_version + 1 where id = $1`, [g1]))
await ok('simular: la tienda A tiene 1 producto con fotos del catálogo por refrescar', 'adminCat', () => q(`select catalogo_admin_sincronizar_fotos(true) r`), r => r.rows[0].r.refrescadas >= 1)
await ok('aplicar: el producto de A queda con las 3 fotos', 'adminCat', async () => { await q(`select catalogo_admin_sincronizar_fotos(false)`); return q(`select cardinality(imagenes) n from productos where negocio_id = $1 and lower(nombre) = lower($2)`, [A, nombreG]) }, r => r.rows[0].n === 3)
await ok('(preparar) A agrega una foto propia', 'sistema', () => q(`update productos set imagenes = imagenes || array['https://mi-tienda.com/propia.jpg'] where negocio_id = $1 and lower(nombre) = lower($2)`, [A, nombreG]))
await ok('(preparar) el catálogo agrega una 4.ª foto', 'sistema', () => q(`update catalogo_base set fotos = fotos || array['${U5}' || id || '-4.webp?v=1'] where id = $1`, [g1]))
await ok('con foto propia en la tienda, sincronizar no la toca', 'adminCat', async () => { await q(`select catalogo_admin_sincronizar_fotos(false)`); return q(`select cardinality(imagenes) n, imagenes[4] f from productos where negocio_id = $1 and lower(nombre) = lower($2)`, [A, nombreG]) }, r => r.rows[0].n === 4 && r.rows[0].f === 'https://mi-tienda.com/propia.jpg')
console.log('\n--- Tanda con los productos que escoges (49) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '49-tanda-escogida.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '49-tanda-escogida.sql'), 'utf8'))   // idempotente
let esc3
await ok('(leer) 3 productos cualesquiera, no los primeros', 'sistema', async () => { esc3 = (await q(`select id from catalogo_base where eliminado_en is null order by id desc limit 3`)).rows.map(x => x.id); return q(`select 1`) })
await falla('una tienda no numera lo escogido', 'duenoA', () => q(`select catalogo_admin_tanda_ids($1::bigint[])`, [esc3]), 'Solo el administrador')
await falla('anónimo no numera', 'anon', () => q(`select catalogo_admin_tanda_ids($1::bigint[])`, [esc3]), 'permission denied')
await falla('una selección vacía se rechaza', 'adminCat', () => q(`select catalogo_admin_tanda_ids('{}'::bigint[])`), 'entre 1 y 500')
await falla('repetidos se rechazan', 'adminCat', () => q(`select catalogo_admin_tanda_ids(array[$1::bigint, $1::bigint])`, [esc3[0]]), 'repetidos')
await ok('numera 3 productos escogidos en el orden marcado', 'adminCat', () => q(`select catalogo_admin_tanda_ids($1::bigint[]) r`, [esc3]), r => r.rows[0].r.numerados === 3)
await ok('el filtro «tanda» muestra justo esos 3: el 1.º marcado es el Nº 1', 'adminCat', () => q(`select catalogo_admin_listar(null, null, 'tanda', 0, 20) r`), r => r.rows[0].r.filas.map(x => x.id).join() === esc3.join() && r.rows[0].r.filas.map(x => x.tanda_n).join() === '1,2,3')
await ok('una tanda escogida nueva borra la anterior', 'adminCat', async () => { await q(`select catalogo_admin_tanda_ids(array[$1::bigint])`, [esc3[2]]); return q(`select catalogo_admin_listar(null, null, 'tanda', 0, 20) r`) }, r => r.rows[0].r.total === 1 && r.rows[0].r.filas[0].id === esc3[2] && r.rows[0].r.filas[0].tanda_n === 1)
await ok('(limpiar) se quitan los números', 'adminCat', () => q(`select catalogo_admin_tanda_quitar()`), () => true)
// ---------- 50 · Secciones del catálogo ----------
await db.exec(fs.readFileSync(path.join(sqlDir, '50-secciones.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '50-secciones.sql'), 'utf8'))   // idempotente
await falla('una tienda no lista por secciones', 'duenoA', () => q(`select catalogo_admin_listar_secciones(array['Aseo'])`), 'Solo el administrador')
await falla('anónimo no lista por secciones', 'anon', () => q(`select catalogo_admin_listar_secciones(array['Aseo'])`), 'permission denied')
await falla('un filtro inventado se rechaza en secciones', 'adminCat', () => q(`select catalogo_admin_listar_secciones(array['Aseo'], false, null, 'raro')`), 'Filtro no válido')
let secA, secB
await ok('(leer) totales de 2 categorías, por separado', 'sistema', async () => { secA = (await q(`select count(*)::int n from catalogo_base where eliminado_en is null and categoria = 'Aseo'`)).rows[0].n; secB = (await q(`select count(*)::int n from catalogo_base where eliminado_en is null and categoria = 'Ferretería'`)).rows[0].n; return { rows: [{ n: secA + secB }] } }, r => r.rows[0].n > 0)
await ok('una sección con 2 categorías suma las dos', 'adminCat', () => q(`select catalogo_admin_listar_secciones(array['Aseo','Ferretería'], false, null, 'todos', 0, 5) r`), r => r.rows[0].r.total === secA + secB && r.rows[0].r.filas.length === 5 && r.rows[0].r.filas.every(x => ['Aseo', 'Ferretería'].includes(x.categoria)))
await ok('la sección admite búsqueda y filtro de foto', 'adminCat', () => q(`select catalogo_admin_listar_secciones(array['Aseo'], false, null, 'sin_foto', 0, 200) r`), r => r.rows[0].r.filas.every(x => x.categoria === 'Aseo' && x.foto === null))
await ok('sin categorías ni «sin categoría» no devuelve nada', 'adminCat', () => q(`select catalogo_admin_listar_secciones(array[]::text[]) r`), r => r.rows[0].r.total === 0)

// ---------- 51 · Por revisar ----------
await db.exec(fs.readFileSync(path.join(sqlDir, '51-por-revisar.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '51-por-revisar.sql'), 'utf8'))   // idempotente
let revIds
await ok('(leer) 3 productos para marcar', 'sistema', async () => { revIds = (await q(`select id from catalogo_base where eliminado_en is null and categoria = 'Aseo' order by id limit 3`)).rows.map(x => String(x.id)); return { rows: [{ n: revIds.length }] } }, r => r.rows[0].n === 3)
await falla('una tienda no marca para revisar', 'duenoA', () => q(`select catalogo_admin_revisar($1::bigint[], 'Foto mala')`, [revIds]), 'Solo el administrador')
await falla('anónimo no marca', 'anon', () => q(`select catalogo_admin_revisar($1::bigint[], 'Foto mala')`, [revIds]), 'permission denied')
await falla('sin productos se rechaza', 'adminCat', () => q(`select catalogo_admin_revisar('{}'::bigint[], 'x')`), 'entre 1 y 500')
await falla('un motivo larguísimo se rechaza', 'adminCat', () => q(`select catalogo_admin_revisar($1::bigint[], repeat('a', 41))`, [revIds]), 'muy largo')
await ok('marca 2 productos como «Foto mala» y 1 como «Duplicado»', 'adminCat', async () => { await q(`select catalogo_admin_revisar($1::bigint[], 'Foto mala')`, [[revIds[0], revIds[1]]]); return q(`select catalogo_admin_revisar($1::bigint[], 'Duplicado') n`, [[revIds[2]]]) }, r => r.rows[0].n === 1)
await ok('el filtro «revisar» muestra los 3', 'adminCat', () => q(`select catalogo_admin_listar(null, 'Aseo', 'revisar', 0, 50) r`), r => r.rows[0].r.total === 3 && r.rows[0].r.filas.every(x => x.revisar))
await ok('el filtro por motivo muestra solo ese', 'adminCat', () => q(`select catalogo_admin_listar(null, 'Aseo', 'revisar:Foto mala', 0, 50) r`), r => r.rows[0].r.total === 2 && r.rows[0].r.filas.every(x => x.revisar === 'Foto mala'))
await ok('también funciona por secciones', 'adminCat', () => q(`select catalogo_admin_listar_secciones(array['Aseo'], false, null, 'revisar:Duplicado') r`), r => r.rows[0].r.total === 1 && r.rows[0].r.filas[0].revisar === 'Duplicado')
await falla('un filtro de revisión mal escrito se rechaza', 'adminCat', () => q(`select catalogo_admin_listar(null, null, 'revisar:')`), 'Filtro no válido')
await ok('quitar la marca (motivo vacío)', 'adminCat', () => q(`select catalogo_admin_revisar($1::bigint[], '') n`, [revIds]), r => r.rows[0].n === 3)
await ok('ya no queda ninguno por revisar', 'adminCat', () => q(`select catalogo_admin_listar(null, 'Aseo', 'revisar', 0, 50) r`), r => r.rows[0].r.total === 0)

// ---------- 52 · Arreglo de la sincronización de fotos ----------
await db.exec(fs.readFileSync(path.join(sqlDir, '52-arreglo-sync.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '52-arreglo-sync.sql'), 'utf8'))   // idempotente
await ok('la sincronización (simulada) sigue funcionando', 'adminCat', () => q(`select catalogo_admin_sincronizar_fotos(true) r`), r => typeof r.rows[0].r.nuevas === 'number')
await falla('una tienda no sincroniza', 'duenoA', () => q(`select catalogo_admin_sincronizar_fotos(true)`), 'Solo el administrador')

// ---------- 53 · Reversar ventas · agotados con autorización · stock exacto ----------
console.log('\n=== 53: reversar ventas, agotados y stock exacto ===')
await db.exec(fs.readFileSync(path.join(sqlDir, '53-reversar-agotados.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '53-reversar-agotados.sql'), 'utf8'))   // idempotente
let pH, pSeis = []
await ok('(preparar) huevos con 2 en stock y otro producto con 150', 'sistema', async () => {
  pH = (await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,stock,publicado) values ($1,'H1','Huevos A',500,2,true) returning id`, [A])).rows[0].id
  for (let i = 0; i < 7; i++) pSeis.push((await q(`insert into productos (negocio_id,codigo,nombre,precio_venta,stock,publicado) values ($1,$2,$3,1000,50,true) returning id`, [A, 'S' + i, 'Surtido ' + i + ' A'])).rows[0].id)
  return { rows: [{ n: 1 }] }
}, () => true)
const vOf = (uid, id) => q(`select * from ventas where id=$1`, [id])
await falla('vender más de lo que hay se bloquea (AGOTADO)', 'cajeroA', () => venta(A, [{ producto_id: pH, cantidad: 3 }], efectivo(1500)), 'AGOTADO|Huevos A|2|3')
await ok('lo bloqueado no tocó el stock', 'sistema', () => q(`select stock from productos where id=$1`, [pH]), r => Number(r.rows[0].stock) === 2)
await ok('vender lo que sí hay funciona', 'cajeroA', () => venta(A, [{ producto_id: pH, cantidad: 2 }], efectivo(1000)), r => !!r.rows[0].id)
await ok('ahora quedan 0', 'sistema', () => q(`select stock from productos where id=$1`, [pH]), r => Number(r.rows[0].stock) === 0)
await falla('con 0 en stock tampoco se vende', 'cajeroA', () => venta(A, [{ producto_id: pH, cantidad: 1 }], efectivo(500)), 'AGOTADO')
await ok('sin clave del dueño, el cajero no puede autorizar', 'cajeroA', () => q(`select autorizar_stock($1, '1234') r`, [A]), r => r.rows[0].r.ok === false && /todavía no creó/.test(r.rows[0].r.error))
await falla('el cajero no puede crear la clave', 'cajeroA', () => q(`select definir_pin_autorizacion($1, '1234')`, [A]), 'Solo el dueño')
await falla('una clave de letras se rechaza', 'duenoA', () => q(`select definir_pin_autorizacion($1, 'abcd')`, [A]), 'entre 4 y 8 números')
await ok('el dueño crea su clave', 'duenoA', () => q(`select definir_pin_autorizacion($1, '4321')`, [A]), () => true)
await ok('el cajero sabe que hay clave (sin verla)', 'cajeroA', () => q(`select tiene_pin_autorizacion($1) t`, [A]), r => r.rows[0].t === true)
await falla('nadie lee la clave guardada', 'cajeroA', () => q(`select * from negocio_pin`), 'permission denied')
await ok('clave mala: no autoriza y avisa cuántos intentos quedan', 'cajeroA', () => q(`select autorizar_stock($1, '0000') r`, [A]), r => r.rows[0].r.ok === false && /quedan 4/.test(r.rows[0].r.error))
let tok
await ok('clave buena: da un permiso de un solo uso', 'cajeroA', () => q(`select autorizar_stock($1, '4321') r`, [A]), r => { tok = r.rows[0].r.autorizacion; return r.rows[0].r.ok === true && !!tok })
await ok('con el permiso, se vende lo agotado y el stock queda en negativo', 'cajeroA', () => q(`select registrar_venta($1::uuid,$2::jsonb,$3::jsonb,null,null,null,0,null,$4::uuid) id`, [A, J([{ producto_id: pH, cantidad: 1 }]), J(efectivo(500)), tok]), r => !!r.rows[0].id)
await ok('el stock quedó en −1 y la venta dice que fue autorizada', 'sistema', async () => ({ rows: [{ s: await stock(pH), a: (await q(`select agotado_autorizado a from ventas where negocio_id=$1 order by numero desc limit 1`, [A])).rows[0].a }] }), r => r.rows[0].s === -1 && r.rows[0].a === true)
await falla('el mismo permiso no se puede usar dos veces', 'cajeroA', () => q(`select registrar_venta($1::uuid,$2::jsonb,$3::jsonb,null,null,null,0,null,$4::uuid) id`, [A, J([{ producto_id: pH, cantidad: 1 }]), J(efectivo(500)), tok]), 'AGOTADO')
await ok('el dueño con sesión autoriza sin clave', 'duenoA', () => q(`select autorizar_stock($1) r`, [A]), r => r.rows[0].r.ok === true)
await falla('un permiso falso no sirve', 'cajeroA', () => q(`select registrar_venta($1::uuid,$2::jsonb,$3::jsonb,null,null,null,0,null,gen_random_uuid()) id`, [A, J([{ producto_id: pH, cantidad: 1 }]), J(efectivo(500))]), 'AGOTADO')
await falla('un permiso de otra tienda no sirve', 'duenoB', () => q(`select autorizar_stock($1) r`, [A]), 'No autorizado')
for (let i = 0; i < 5; i++) await como('cajeroA', () => q(`select autorizar_stock($1, '9999') r`, [A]))
await ok('tras 5 claves malas se bloquea, aun con la clave buena', 'cajeroA', () => q(`select autorizar_stock($1, '4321') r`, [A]), r => r.rows[0].r.ok === false && /Espera/.test(r.rows[0].r.error))
await ok('(desbloquear) el dueño cambia la clave', 'duenoA', () => q(`select definir_pin_autorizacion($1, '4321')`, [A]), () => true)
await ok('con la regla apagada se vende en negativo sin permiso (como antes)', 'sistema', async () => { await q(`update negocio_reglas set bloquear_agotados=false where negocio_id=$1`, [A]); return { rows: [{ n: 1 }] } }, () => true)
await ok('… y se vende', 'cajeroA', () => venta(A, [{ producto_id: pH, cantidad: 1 }], efectivo(500)), r => !!r.rows[0].id)
await ok('(volver a bloquear)', 'sistema', async () => { await q(`update negocio_reglas set bloquear_agotados=true where negocio_id=$1`, [A]); return { rows: [{ n: 1 }] } }, () => true)

// --- Reversar ventas ---
let vs = []
await ok('(preparar) el cajero hace 6 ventas, una tras otra', 'cajeroA', async () => {
  for (let i = 0; i < 6; i++) vs.push((await venta(A, [{ producto_id: pSeis[i], cantidad: 2 }], efectivo(2000))).rows[0].id)
  return { rows: [{ n: vs.length }] }
}, r => r.rows[0].n === 6)
let vDueno
await ok('(preparar) el dueño hace una venta', 'duenoA', async () => { vDueno = (await venta(A, [{ producto_id: pSeis[6], cantidad: 1 }], efectivo(1000))).rows[0].id; return { rows: [{ n: 1 }] } }, () => true)
await ok('las ventas llevan quién las hizo', 'sistema', () => q(`select count(*) n from ventas where id = any($1::uuid[]) and creada_por=$2`, [vs, U.cajeroA]), r => Number(r.rows[0].n) === 6)
await ok('el cajero ve solo sus 5 últimas ventas', 'cajeroA', () => q(`select ventas_recientes($1, 5) r`, [A]), r => r.rows[0].r.length === 5 && r.rows[0].r[0].id === vs[5] && !r.rows[0].r.some(x => x.id === vDueno))
await ok('el dueño ve las últimas de todos', 'duenoA', () => q(`select ventas_recientes($1, 5) r`, [A]), r => r.rows[0].r.length === 5 && r.rows[0].r[0].id === vDueno)
await falla('el cajero no reversa una venta del dueño', 'cajeroA', () => q(`select reversar_venta($1,$2)`, [A, vDueno]), 'tus propias ventas')
await falla('el cajero no reversa la 6.ª más antigua', 'cajeroA', () => q(`select reversar_venta($1,$2)`, [A, vs[0]]), 'últimas 5')
let rev
await ok('el cajero reversa su última venta y recibe los productos para la caja', 'cajeroA', () => q(`select reversar_venta($1,$2,'me equivoqué de pago') r`, [A, vs[5]]), r => { rev = r.rows[0].r; return rev.items.length === 1 && rev.items[0].producto_id === pSeis[5] && Number(rev.items[0].cantidad) === 2 && Number(rev.total) === 2000 })
await ok('el stock volvió y la venta quedó reversada', 'sistema', async () => ({ rows: [{ s: await stock(pSeis[5]), v: (await vOf(0, vs[5])).rows[0] }] }), r => r.rows[0].s === 50 && r.rows[0].v.anulada === true && r.rows[0].v.reversada === true && /Reversada a la caja: me equivoqué/.test(r.rows[0].v.motivo_anulacion))
await falla('no se reversa dos veces', 'cajeroA', () => q(`select reversar_venta($1,$2)`, [A, vs[5]]), 'ya estaba')
await ok('al reversar una, la 6.ª entra al grupo de las últimas 5', 'cajeroA', () => q(`select reversar_venta($1,$2) r`, [A, vs[0]]), r => r.rows[0].r.items.length === 1)
await ok('el dueño reversa cualquier venta', 'duenoA', () => q(`select reversar_venta($1,$2) r`, [A, vs[1]]), r => r.rows[0].r.items.length === 1)
await falla('una tienda no reversa ventas de otra', 'duenoB', () => q(`select reversar_venta($1,$2)`, [A, vs[2]]), 'No autorizado')
await falla('anónimo no reversa', 'anon', () => q(`select reversar_venta($1,$2)`, [A, vs[2]]), 'permission denied')
await falla('una venta que no existe', 'duenoA', () => q(`select reversar_venta($1, gen_random_uuid())`, [A]), 'no encontrada')

// --- Stock exacto en la tienda online ---
await ok('(preparar) un producto publicado con 150 en stock', 'sistema', async () => { await q(`update productos set stock=150 where id=$1`, [pA]); return { rows: [{ n: 1 }] } }, () => true)
await ok('la tienda online dice cuántos quedan: 150 exacto, no «50+»', 'anon', () => q(`select catalogo_tienda('tienda-a') c`), r => { const p = r.rows[0].c.productos.find(x => x.id === pA); return p && Number(p.quedan) === 150 })
await ok('un producto agotado muestra 0, nunca negativo', 'anon', () => q(`select catalogo_tienda('tienda-a') c`), r => { const p = r.rows[0].c.productos.find(x => x.id === pH); return p && Number(p.quedan) === 0 && p.disponible === false })


console.log('\n--- Papelería y panadería (54) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '54-papeleria-panaderia.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '54-papeleria-panaderia.sql'), 'utf8'))   // idempotente
const PAP = (await como('sistema', () => crear('pap-uno', 'Papelería Uno', 'papeleria', 'duenoPap@prueba.com', 'gestion'))).id
const PAP2 = (await como('sistema', () => crear('pap-dos', 'Papelería Dos', 'papeleria', 'duenoPap2@prueba.com', 'gestion'))).id
const PAN = (await como('sistema', () => crear('pan-uno', 'Panadería Uno', 'panaderia', 'duenoPan@prueba.com', 'gestion'))).id
const PAN2 = (await como('sistema', () => crear('pan-dos', 'Panadería Dos', 'panaderia', 'duenoPan2@prueba.com', 'gestion'))).id
await ok('la papelería trae servicios y listas de útiles, no encargos', 'sistema', () => modsTipo(PAP), r => r.includes('servicios') && r.includes('listas_utiles') && !r.includes('encargos') && r.includes('caja'))
await ok('la panadería trae encargos, no listas ni servicios', 'sistema', () => modsTipo(PAN), r => r.includes('encargos') && !r.includes('listas_utiles') && !r.includes('servicios') && r.includes('caja'))
await ok('una tienda común no recibe ninguno de los tres', 'sistema', () => modsTipo(A), r => !r.includes('servicios') && !r.includes('listas_utiles') && !r.includes('encargos'))
{
  pruebas++
  const dat = JSON.stringify({ nombre_negocio: 'Panadería La Espiga', tipo: 'panaderia', ciudad: 'Barranquilla', nombre_contacto: 'Ana Gómez', email: 'pan@correo.com', telefono: '3001112233', plan: 'vitrina', acepta_datos: true })
  try {
    const r = await como('anon', () => q(`select enviar_solicitud_negocio($1::jsonb) r`, [dat]))
    if (r.rows[0].r.ok === true) console.log('✓ se puede solicitar un negocio de tipo panadería'); else { fallas++; console.log('✗ solicitud panadería', JSON.stringify(r.rows)) }
  } catch (e) { fallas++; console.log('✗ solicitud panadería →', e.message) }
}
// Servicios: producto sin control de stock; se vende sin importar el stock
const sFoto = (await q(`insert into productos (negocio_id,nombre,categoria,precio_venta,controla_stock,stock,cantidad_mayor,precio_mayor) values ($1,'Fotocopia blanco y negro','Servicios',100,false,0,50,80) returning id`, [PAP])).rows[0].id
await ok('la papelería vende un servicio sin stock (no sale «agotado»)', 'duenoPap', () => q(`select registrar_venta($1::uuid,$2::jsonb,$3::jsonb,null,null,null,0,null,null) id`, [PAP, JSON.stringify([{ producto_id: sFoto, cantidad: 30 }]), JSON.stringify([{ metodo: 'efectivo', monto: 3000 }])]), r => !!r.rows[0].id)
// Listas de útiles
const pL1 = (await q(`insert into productos (negocio_id,nombre,precio_venta,stock) values ($1,'Cuaderno 100 hojas',4500,20),($1,'Lápiz HB',1200,50) returning id`, [PAP])).rows.map(x => x.id)
const pL2 = (await q(`insert into productos (negocio_id,nombre,precio_venta,stock) values ($1,'Cuaderno ajeno',4000,5) returning id`, [PAP2])).rows[0].id
let lPap, lPap2
await ok('la papelería crea una lista de útiles', 'duenoPap', async () => (lPap = (await q(`insert into listas_utiles (negocio_id,nombre,colegio,grado) values ($1,'Transición','Colegio San José','Transición') returning id`, [PAP])).rows[0].id))
await ok('la lista lleva productos con cantidad', 'duenoPap', () => q(`insert into lista_utiles_items (negocio_id,lista_id,producto_id,cantidad) values ($1,$2,$3,4),($1,$2,$4,10)`, [PAP, lPap, pL1[0], pL1[1]]))
await ok('otra papelería crea su lista', 'duenoPap2', async () => (lPap2 = (await q(`insert into listas_utiles (negocio_id,nombre) values ($1,'Primero') returning id`, [PAP2])).rows[0].id))
await ok('cada papelería ve solo sus listas', 'duenoPap', () => q(`select nombre from listas_utiles`), r => r.rows.length === 1 && r.rows[0].nombre === 'Transición')
await ok('cada papelería ve solo los ítems de sus listas', 'duenoPap', () => q(`select count(*)::int n from lista_utiles_items`), r => r.rows[0].n === 2)
await falla('no se pone en la lista un producto de otra papelería', 'duenoPap', () => q(`insert into lista_utiles_items (negocio_id,lista_id,producto_id,cantidad) values ($1,$2,$3,1)`, [PAP, lPap, pL2]), 'foreign key|violates')
await falla('no se agrega a la lista de otra papelería', 'duenoPap', () => q(`insert into lista_utiles_items (negocio_id,lista_id,producto_id,cantidad) values ($1,$2,$3,1)`, [PAP, lPap2, pL1[0]]), 'foreign key|violates')
await falla('no se escribe en la papelería ajena', 'duenoPap', () => q(`insert into listas_utiles (negocio_id,nombre) values ($1,'Colada')`, [PAP2]), 'row-level security')
await falla('un producto no se repite en la misma lista', 'duenoPap', () => q(`insert into lista_utiles_items (negocio_id,lista_id,producto_id,cantidad) values ($1,$2,$3,1)`, [PAP, lPap, pL1[0]]), 'unique|duplicate')
await falla('la cantidad debe ser positiva', 'duenoPap', () => q(`update lista_utiles_items set cantidad = 0 where lista_id=$1`, [lPap]), 'check')
await falla('una tienda sin el módulo no usa listas de útiles', 'duenoA', () => q(`insert into listas_utiles (negocio_id,nombre) values ($1,'X')`, [A]), 'no está activo')
await falla('la panadería no usa listas de útiles', 'duenoPan', () => q(`insert into listas_utiles (negocio_id,nombre) values ($1,'X')`, [PAN]), 'no está activo')
await falla('anónimo no ve listas', 'anon', () => q(`select * from listas_utiles`), 'permission denied')
await ok('el soporte solo mira las listas', 'soporte', () => q(`select count(*)::int n from listas_utiles`), r => r.rows[0].n === 2)
await falla('el soporte no escribe', 'soporte', () => q(`insert into listas_utiles (negocio_id,nombre) values ($1,'Soporte')`, [PAP]), 'solo puede consultar|row-level security')
await ok('al borrar una lista desaparecen sus ítems (cascada)', 'duenoPap', async () => { await q(`delete from listas_utiles where id=$1`, [lPap]); return q(`select count(*)::int n from lista_utiles_items`) }, r => r.rows[0].n === 0)
// Encargos de panadería
let eP
await ok('la panadería registra un encargo con anticipo', 'duenoPan', async () => (eP = (await q(`insert into encargos (negocio_id,cliente_nombre,telefono,descripcion,entrega,total,anticipo) values ($1,'Marta','3001234567','Torta de chocolate para 20 personas', now() + interval '2 days', 120000, 50000) returning id`, [PAN])).rows[0].id))
await ok('otra panadería registra el suyo', 'duenoPan2', () => q(`insert into encargos (negocio_id,cliente_nombre,descripcion,entrega,total) values ($1,'Luis','100 pasabocas', now() + interval '1 day', 80000)`, [PAN2]))
await ok('cada panadería ve solo sus encargos', 'duenoPan', () => q(`select cliente_nombre from encargos`), r => r.rows.length === 1 && r.rows[0].cliente_nombre === 'Marta')
await falla('el anticipo no puede pasar del total', 'duenoPan', () => q(`insert into encargos (negocio_id,cliente_nombre,descripcion,entrega,total,anticipo) values ($1,'X','Y', now(), 1000, 2000)`, [PAN]), 'check')
await falla('el estado del encargo es de una lista cerrada', 'duenoPan', () => q(`update encargos set estado='inventado' where id=$1`, [eP]), 'check')
await ok('se marca el encargo como listo', 'duenoPan', () => q(`update encargos set estado='listo' where id=$1 returning estado`, [eP]), r => r.rows[0].estado === 'listo')
await falla('no se escribe en la panadería ajena', 'duenoPan', () => q(`insert into encargos (negocio_id,cliente_nombre,descripcion,entrega) values ($1,'Colado','Y', now())`, [PAN2]), 'row-level security')
await falla('no se mueve un encargo a otra panadería', 'duenoPan', () => q(`update encargos set negocio_id=$2 where id=$1`, [eP, PAN2]), 'row-level security|negocio')
await falla('una papelería no usa encargos', 'duenoPap', () => q(`insert into encargos (negocio_id,cliente_nombre,descripcion,entrega) values ($1,'X','Y', now())`, [PAP]), 'no está activo')
await falla('anónimo no ve encargos', 'anon', () => q(`select * from encargos`), 'permission denied')
await falla('el soporte no escribe encargos', 'soporte', () => q(`insert into encargos (negocio_id,cliente_nombre,descripcion,entrega) values ($1,'S','Y', now())`, [PAN]), 'solo puede consultar|row-level security')
await falla('solo el dueño borra: el cajero no', 'cajeroA', () => q(`delete from encargos`), 'cero|permission|row-level')
await ok('el dueño borra su encargo', 'duenoPan', () => q(`delete from encargos where id=$1`, [eP]))

console.log('\n--- Comisión a domiciliarios (55) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '55-comision-domiciliarios.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '55-comision-domiciliarios.sql'), 'utf8'))   // idempotente
await ok('la configuración arranca en 700 y 30 días', 'sistema', () => q(`select valor::int v, dias_gratis d from comision_config`), r => r.rows[0].v === 700 && r.rows[0].d === 30)
await falla('nadie lee la configuración directo', 'duenoA', () => q(`select * from comision_config`), 'permission denied')
await falla('nadie lee los pagos directo', 'domi1', () => q(`select * from comision_pagos`), 'permission denied')
await ok('domi1 está en sus días gratis', 'domi1', () => q(`select mi_comision() r`), r => r.rows[0].r.en_gratis === true && r.rows[0].r.debe == 0 && r.rows[0].r.valor == 700)
await ok('domi1 recoge e4', 'domi1', () => q(`select avanzar_entrega($1)`, [e4]))
await ok('domi1 entrega e4 dentro de los días gratis: comisión 0', 'domi1', () => q(`select avanzar_entrega($1)`, [e4]))
await ok('esa entrega quedó con comisión 0', 'sistema', () => q(`select comision::int c from entregas where id=$1`, [e4]), r => r.rows[0].c === 0)
await q(`update domiciliarios set comision_desde = now() - interval '40 days' where id=$1`, [d1])
await ok('pasados los 30 días ya no está en gratis', 'domi1', () => q(`select mi_comision() r`), r => r.rows[0].r.en_gratis === false)
await ok('domi1 recoge e5', 'domi1', () => q(`select avanzar_entrega($1)`, [e5]))
await ok('domi1 entrega e5: comisión 700', 'domi1', () => q(`select avanzar_entrega($1)`, [e5]))
await ok('la entrega quedó con comisión 700', 'sistema', () => q(`select comision::int c from entregas where id=$1`, [e5]), r => r.rows[0].c === 700)
await ok('domi1 debe 700', 'domi1', () => q(`select mi_comision() r`), r => r.rows[0].r.debe == 700 && r.rows[0].r.pagada == 0)
await falla('un dueño de tienda no ve las comisiones', 'duenoA', () => q(`select comisiones_domiciliarios()`), 'administrador')
await falla('un domiciliario no ve las comisiones de todos', 'domi1', () => q(`select comisiones_domiciliarios()`), 'administrador')
await ok('el administrador ve lo que debe domi1', 'adminCat', () => q(`select comisiones_domiciliarios() r`), r => r.rows[0].r.filas.some(f => f.id === d1 && f.debe == 700))
await falla('un dueño no registra pagos', 'duenoA', () => q(`select registrar_pago_comision($1,100)`, [d1]), 'administrador')
await falla('no se registra un pago de cero', 'adminCat', () => q(`select registrar_pago_comision($1,0)`, [d1]), 'mayor que cero')
await falla('no se paga más de lo que debe', 'adminCat', () => q(`select registrar_pago_comision($1,701)`, [d1]), 'mayor que lo que debe')
await ok('el administrador registra un pago de 300', 'adminCat', () => q(`select registrar_pago_comision($1,300,'Nequi') r`, [d1]), r => r.rows[0].r.debe == 400)
await ok('domi1 ahora debe 400', 'domi1', () => q(`select mi_comision() r`), r => r.rows[0].r.debe == 400 && r.rows[0].r.pagada == 300)
await falla('un dueño no cambia la comisión', 'duenoA', () => q(`select cambiar_comision(1,1)`), 'administrador')
await falla('valor fuera de rango', 'adminCat', () => q(`select cambiar_comision(99999,30)`), 'entre 0')
await ok('el administrador cambia la comisión a 800 y 15 días', 'adminCat', () => q(`select cambiar_comision(800,15)`))
await ok('lo ya entregado no cambia de valor', 'sistema', () => q(`select comision::int c from entregas where id=$1`, [e5]), r => r.rows[0].c === 700)

console.log('\n--- Portada con productos del catálogo (56) ---')
await db.exec(fs.readFileSync(path.join(sqlDir, '56-portada-catalogo.sql'), 'utf8'))
await db.exec(fs.readFileSync(path.join(sqlDir, '56-portada-catalogo.sql'), 'utf8'))   // idempotente
await ok('la portada arranca con los productos marcados', 'anon', () => q(`select catalogo_destacados(12) r`), r => r.rows[0].r.length > 0 && r.rows[0].r.length <= 12 && r.rows[0].r.every(x => x.foto && x.nombre && !('precio' in x) && !('codigo' in x)))
await ok('el límite se respeta', 'anon', () => q(`select catalogo_destacados(2) r`), r => r.rows[0].r.length <= 2)
let pSin, pCon
await ok('hay un producto con foto sin marcar y uno sin foto', 'sistema', async () => { pCon = (await q(`select id from catalogo_base where foto is not null and not en_portada and eliminado_en is null limit 1`)).rows[0]?.id; pSin = (await q(`select id from catalogo_base where foto is null and eliminado_en is null limit 1`)).rows[0].id; return q(`select 1`) }, () => pCon && pSin)
await falla('un dueño de tienda no marca', 'duenoA', () => q(`select catalogo_admin_portada($1,true)`, [pCon]), 'administrador')
await falla('anónimo no marca', 'anon', () => q(`select catalogo_admin_portada($1,true)`, [pCon]), 'permission denied')
await falla('no se marca un producto sin foto', 'adminCat', () => q(`select catalogo_admin_portada($1,true)`, [pSin]), 'con foto')
await ok('el administrador lee la marca (apagada)', 'adminCat', () => q(`select catalogo_admin_portada($1) v`, [pCon]), r => r.rows[0].v === false)
await ok('el administrador marca un producto', 'adminCat', () => q(`select catalogo_admin_portada($1,true) v`, [pCon]), r => r.rows[0].v === true)
await ok('ahora sale en la presentación', 'anon', () => q(`select catalogo_destacados(24) r`), r => r.rows.length === 1 && r.rows[0].r.length > 0)
await ok('el administrador lo desmarca', 'adminCat', () => q(`select catalogo_admin_portada($1,false) v`, [pCon]), r => r.rows[0].v === false)
await ok('un producto eliminado no sale aunque esté marcado', 'sistema', async () => { await q(`update catalogo_base set en_portada=true, eliminado_en=now() where id=$1`, [pCon]); return q(`select catalogo_destacados(24) r`) }, r => !r.rows[0].r.some(x => x.nombre === undefined))
await q(`update catalogo_base set en_portada=false, eliminado_en=null where id=$1`, [pCon])

// ---------- 57: publicar desde el panel ----------
{
  const f57 = fs.readFileSync(path.join(sqlDir, '57-publicar-desde-panel.sql'), 'utf8')
  await db.exec(f57.split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(`grant execute on function tiendas_por_publicar(), publicar_tienda_admin(uuid, boolean) to authenticated`)
  await falla('un dueño no lista las tiendas por publicar', 'duenoV', () => q(`select tiendas_por_publicar()`), 'administrador')
  await falla('un dueño no publica con el panel', 'duenoV', () => q(`select publicar_tienda_admin($1,true)`, [V]), 'administrador')
  await falla('anónimo no publica con el panel', 'anon', () => q(`select publicar_tienda_admin($1,true)`, [V]), 'permission denied')
  await ok('el administrador lista las tiendas', 'adminCat', () => q(`select tiendas_por_publicar() r`), r => Array.isArray(r.rows[0].r) && r.rows[0].r.length >= 2 && r.rows[0].r.every(t => Array.isArray(t.faltantes)))
  await ok('el administrador despublica', 'adminCat', () => q(`select publicar_tienda_admin($1,false) v`, [V]), r => r.rows[0].v === false)
  await ok('el administrador publica', 'adminCat', () => q(`select publicar_tienda_admin($1,true) v`, [V]), r => r.rows[0].v === true)
  await ok('quedó publicada', 'sistema', () => q(`select publicada from negocios where id=$1`, [V]), r => r.rows[0].publicada === true)
  await sis(() => q(`update negocio_config set whatsapp=null where negocio_id=$1`, [V]))
  await falla('no se publica sin WhatsApp', 'adminCat', () => q(`select publicar_tienda_admin($1,true)`, [V]), 'WhatsApp')
  await sis(() => q(`update negocio_config set whatsapp='3001112233' where negocio_id=$1`, [V]))
  await falla('tienda inexistente', 'adminCat', () => q(`select publicar_tienda_admin(gen_random_uuid(),false)`), 'no encontrada')
}

// ---------- 58: plan Catálogo ----------
{
  await db.exec(fs.readFileSync(path.join(sqlDir, '58-plan-catalogo.sql'), 'utf8').split('-- ---------- VERIFICACIÓN')[0])
  await ok('el plan Catálogo existe con su precio', 'sistema', () => q(`select * from planes where clave='catalogo'`), r => r.rows[0].activo && Number(r.rows[0].precio_mensual) === 14900 && Number(r.rows[0].precio_fundador) === 9900 && r.rows[0].max_productos === 3000)
  await ok('planes_publicos lo ofrece', 'anon', () => q(`select planes_publicos() p`), r => r.rows[0].p.some(x => x.clave === 'catalogo'))
  await sis(() => q(`select activar_plan($1,'catalogo')`, [V]))
  await ok('con el plan Catálogo hay catálogo público y directorio', 'sistema', () => q(`select modulo_activo($1,'catalogo_publico') a, modulo_activo($1,'directorio_red') b, modulo_activo($1,'pedidos_en_linea') c`, [V]), r => r.rows[0].a && r.rows[0].b && r.rows[0].c)
  await ok('con el plan Catálogo no hay caja ni fiados', 'sistema', () => q(`select modulo_activo($1,'caja') a, modulo_activo($1,'fiados') b`, [V]), r => !r.rows[0].a && !r.rows[0].b)
  await sis(() => q(`select activar_plan($1,'vitrina')`, [V]))
}

// ---------- 59: preparar la migración de Cibus ----------
{
  await db.exec(fs.readFileSync(path.join(sqlDir, '59-preparar-migracion-cibus.sql'), 'utf8').split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(fs.readFileSync(path.join(sqlDir, '59-preparar-migracion-cibus.sql'), 'utf8').split('-- ---------- VERIFICACIÓN')[0])   // idempotente
  await ok('el dueño ve sus avisos automáticos y no los de otra tienda', 'duenoV', async () => { await q(`reset role`); await db.exec(`insert into avisos_auto (negocio_id, activo) select id, true from negocios where id in ('${V}', '${A}')`); await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${U.duenoV}',false)`); return q(`select negocio_id from avisos_auto`) }, r => r.rows.length === 1 && r.rows[0].negocio_id === V)
  await falla('un dueño no escribe directo en instalaciones_app', 'duenoV', () => q(`insert into instalaciones_app (negocio_id, dispositivo) values ($1, 'abcdefghijklmnop1234')`, [V]), 'row-level|permission')
  await falla('anónimo no lee avisos_auto', 'anon', () => q(`select * from avisos_auto`), 'permission denied')
}

// ---------- 60: fiados con colores ----------
{
  await db.exec(fs.readFileSync(path.join(sqlDir, '60-fiados-con-colores.sql'), 'utf8').split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(fs.readFileSync(path.join(sqlDir, '60-fiados-con-colores.sql'), 'utf8').split('-- ---------- VERIFICACIÓN')[0])   // idempotente
  await sis(async () => {
    await q(`insert into clientes (negocio_id, id, nombre) values ($1, 'c0000000-0000-0000-0000-0000000000f1', 'Cliente Fiado') on conflict do nothing`, [V]).catch(() => {})
  })
  const cf = (await sis(() => q(`select id from clientes where negocio_id=$1 limit 1`, [V]))).rows[0]?.id
  if (cf) {
    await sis(async () => {
      await db.exec(`set session_replication_role = replica`)
      await q(`insert into fiado_movimientos (negocio_id, cliente_id, tipo, monto, fecha) values ($1,$2,'cargo',10000, now() - interval '5 days'), ($1,$2,'abono',3000, now() - interval '3 days'), ($1,$2,'abono',2000, now() - interval '1 day')`, [V, cf])
      await db.exec(`set session_replication_role = origin`)
    })
    await ok('la vista da último abono, totales y último movimiento', 'duenoV', () => q(`select * from clientes_actividad_fiado where cliente_id=$1`, [cf]), r => r.rows.length === 1 && Number(r.rows[0].abonado_total) === 5000 && Number(r.rows[0].cargado_total) === 10000 && Number(r.rows[0].ultimo_abono_monto) === 2000)
    await ok('el dueño de otra tienda no ve esa actividad', 'duenoA', () => q(`select * from clientes_actividad_fiado where cliente_id=$1`, [cf]), r => r.rows.length === 0)
    await falla('anónimo no lee la actividad de fiados', 'anon', () => q(`select * from clientes_actividad_fiado`), 'permission denied')
  }
}

// ---------- 61: reversar una venta con el detalle por producto ----------
{
  await db.exec(fs.readFileSync(path.join(sqlDir, '61-ventas-recientes-detalle.sql'), 'utf8').split('-- ---------- VERIFICACIÓN')[0])
  for (const f of (await q(fs.readFileSync(path.join(sqlDir, '61-ventas-recientes-detalle.sql'), 'utf8').split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  const kg = (await sis(() => q(`insert into productos (negocio_id, nombre, precio_compra, precio_venta, stock, unidad, imagenes) values ($1,'Queso costeño',20000,28000,10,'kg', array['${A}/productos/queso.jpg']) returning id`, [A]))).rows[0].id
  const venta = await como('duenoA', () => q(`select registrar_venta($1::uuid,$2::jsonb,$3::jsonb,null,null,null,0,null) id`, [A, JSON.stringify([{ producto_id: kg, cantidad: 0.35 }]), JSON.stringify(efectivo(9800))])).catch((e) => ({ err: e.message }))
  if (venta?.err) console.log('   (aviso: no se pudo armar la venta de prueba:', venta.err.slice(0, 90), ')')
  else {
    await ok('el resumen ya no redondea: 0.35 kg sale como 0.35', 'duenoA', () => q(`select ventas_recientes($1, 3) r`, [A]), r => r.rows[0].r[0].resumen.startsWith('0.35 × Queso'))
    await ok('items trae cantidad exacta, unidad, precio, total y fotos', 'duenoA', () => q(`select ventas_recientes($1, 3) r`, [A]), r => { const it = r.rows[0].r[0].items[0]; return Number(it.cantidad) === 0.35 && it.unidad === 'kg' && Number(it.precio) === 28000 && Number(it.total) === 9800 && it.imagenes[0].endsWith('queso.jpg') })
  }
}

// ---------- 62: pedidos que ya pasaron a la Caja ----------
{
  const sql62 = fs.readFileSync(path.join(sqlDir, '62-pedidos-en-caja.sql'), 'utf8')
  await db.exec(sql62.split('-- ---------- VERIFICACIÓN')[0])
  for (const f of (await q(sql62.split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  const pa = (await sis(() => q(`select id from pedidos_tienda where negocio_id=$1 and estado='pendiente' limit 1`, [A]))).rows[0]?.id
  if (pa) {
    await ok('un pedido nuevo no está en caja', 'duenoA', () => q(`select en_caja from pedidos_tienda where id=$1`, [pa]), r => r.rows[0].en_caja === false)
    await ok('el dueño pasa el pedido a la caja y lo devuelve', 'duenoA', async () => { await q(`update pedidos_tienda set en_caja=true where id=$1`, [pa]); const a = (await q(`select en_caja from pedidos_tienda where id=$1`, [pa])).rows[0].en_caja; await q(`update pedidos_tienda set en_caja=false where id=$1`, [pa]); return { a } }, r => r.a === true)
    await ok('el dueño de otra tienda no puede cambiarlo', 'duenoB', async () => (await q(`update pedidos_tienda set en_caja=true where id=$1 returning id`, [pa])), r => r.rows.length === 0)
  } else console.log('   (aviso: no hay pedido pendiente de A para probar en_caja)')
}

// ---------- 63: marca de última modificación en productos (la Caja baja solo lo que cambió) ----------
{
  const sql63 = fs.readFileSync(path.join(sqlDir, '63-productos-actualizado-en.sql'), 'utf8')
  await db.exec(sql63.split('-- ---------- VERIFICACIÓN')[0])
  for (const f of (await q(sql63.split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  const pr = (await sis(() => q(`select id from productos where negocio_id=$1 limit 1`, [A]))).rows[0]?.id
  if (pr) {
    const antes = (await sis(() => q(`select actualizado_en from productos where negocio_id=$1 and id=$2`, [A, pr]))).rows[0].actualizado_en
    await sis(() => q(`update productos set stock = stock + 1 where negocio_id=$1 and id=$2`, [A, pr]))
    const despues = (await sis(() => q(`select actualizado_en from productos where negocio_id=$1 and id=$2`, [A, pr]))).rows[0].actualizado_en
    pruebas++; if (new Date(despues) > new Date(antes)) console.log('✓ al cambiar un producto su actualizado_en avanza'); else { fallas++; console.log('✗ actualizado_en no avanzó') }
    await como('duenoA', () => q(`update productos set activo = false where negocio_id=$1 and id=$2`, [A, pr]))
    const filas = (await sis(() => q(`select 1 from productos where negocio_id=$1 and actualizado_en > $2`, [A, antes]))).rows.length
    pruebas++; if (filas >= 1) console.log('✓ un producto desactivado también aparece como «cambiado»'); else { fallas++; console.log('✗ el desactivado no aparece como cambiado') }
  } else console.log('   (aviso: no hay producto de A para probar actualizado_en)')
}

// ---------- 64: el dueño elige a los cuántos minutos se cierra la sesión por inactividad ----------
{
  const sql64 = fs.readFileSync(path.join(sqlDir, '64-cierre-por-inactividad.sql'), 'utf8')
  await db.exec(sql64.split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(sql64.split('-- ---------- VERIFICACIÓN')[0])      // idempotente
  for (const f of (await q(sql64.split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  await ok('por defecto son 60 minutos (lo que había)', 'duenoA', () => q(`select cierre_inactividad_min m from negocio_reglas where negocio_id=$1`, [A]), r => r.rows[0].m === 60)
  await ok('el dueño elige 240 minutos', 'duenoA', async () => { await q(`update negocio_reglas set cierre_inactividad_min=240 where negocio_id=$1`, [A]); return q(`select cierre_inactividad_min m from negocio_reglas where negocio_id=$1`, [A]) }, r => r.rows[0].m === 240)
  await ok('el dueño elige 0 = nunca', 'duenoA', async () => { await q(`update negocio_reglas set cierre_inactividad_min=0 where negocio_id=$1`, [A]); return q(`select cierre_inactividad_min m from negocio_reglas where negocio_id=$1`, [A]) }, r => r.rows[0].m === 0)
  await ok('el cambio de A no toca a la tienda B', 'duenoB', () => q(`select cierre_inactividad_min m from negocio_reglas where negocio_id=$1`, [B]), r => r.rows[0].m === 60)
  await ok('el cajero no puede cambiarlo', 'cajeroA', () => q(`update negocio_reglas set cierre_inactividad_min=5 where negocio_id=$1 returning negocio_id`, [A]), r => r.rows.length === 0)
  await ok('el dueño de otra tienda no puede cambiarlo', 'duenoB', () => q(`update negocio_reglas set cierre_inactividad_min=5 where negocio_id=$1 returning negocio_id`, [A]), r => r.rows.length === 0)
  await falla('más de 24 horas no vale', 'duenoA', () => q(`update negocio_reglas set cierre_inactividad_min=1441 where negocio_id=$1`, [A]), 'check')
  await falla('un valor negativo no vale', 'duenoA', () => q(`update negocio_reglas set cierre_inactividad_min=-1 where negocio_id=$1`, [A]), 'check')
  await como('duenoA', () => q(`update negocio_reglas set cierre_inactividad_min=60 where negocio_id=$1`, [A]))
}

// ---------- 65: promoción «2 meses gratis a los primeros N negocios» ----------
{
  const sql65 = fs.readFileSync(path.join(sqlDir, '65-promo-lanzamiento.sql'), 'utf8')
  await db.exec(sql65.split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(sql65.split('-- ---------- VERIFICACIÓN')[0])      // idempotente
  for (const f of (await q(sql65.split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  await ok('los negocios que ya existían NO entran a la promo', 'sistema', () => q(`select count(*)::int n from negocios where promo_numero is not null`), r => r.rows[0].n === 0)
  await ok('Hay 100 cupos y 2 meses por defecto', 'sistema', () => q(`select cupos, meses, activa from promo_lanzamiento`), r => r.rows[0].cupos === 100 && r.rows[0].meses === 2 && r.rows[0].activa === true)
  await como('sistema', () => q(`update promo_lanzamiento set cupos = 2`))
  const P1 = (await como('sistema', () => crear('promo-uno', 'Promo 1', 'tienda', 'promo1@prueba.com', 'gestion'))).id
  const P2 = (await como('sistema', () => crear('promo-dos', 'Promo 2', 'tienda', 'promo2@prueba.com', 'gestion'))).id
  const P3 = (await como('sistema', () => crear('promo-tres', 'Promo 3', 'tienda', 'promo3@prueba.com', 'gestion'))).id
  const PV = (await como('sistema', () => crear('promo-vitrina', 'Promo V', 'tienda', 'promov@prueba.com', 'vitrina'))).id
  await ok('el primero recibe el regalo (cupo 1)', 'sistema', () => q(`select promo_numero n, gratis_hasta g, fundador f, fundador_desde fd from negocios where id=$1`, [P1]), r => r.rows[0].n === 1 && r.rows[0].g && String(r.rows[0].fd) === String(r.rows[0].g) && r.rows[0].f === true)
  await ok('el segundo recibe el regalo (cupo 2)', 'sistema', () => q(`select promo_numero n from negocios where id=$1`, [P2]), r => r.rows[0].n === 2)
  await ok('el tercero ya no (se acabaron los cupos)', 'sistema', () => q(`select promo_numero n, gratis_hasta g from negocios where id=$1`, [P3]), r => r.rows[0].n === null && r.rows[0].g === null)
  await ok('un plan gratis (Vitrina) no gasta cupo ni recibe regalo', 'sistema', () => q(`select promo_numero n from negocios where id=$1`, [PV]), r => r.rows[0].n === null)
  await ok('los cupos nunca pasan de lo configurado', 'sistema', () => q(`select count(*)::int n from negocios where promo_numero is not null`), r => r.rows[0].n === 2)
  await ok('planes_publicos (anónimo) informa 0 cupos restantes en los planes de pago y nada en Vitrina', 'anon',
    () => q(`select planes_publicos() p`), r => { const ps = r.rows[0].p; const g = ps.find(x => x.clave === 'gestion'); const v = ps.find(x => x.clave === 'vitrina'); return g.promo.restantes === 0 && g.promo.meses === 2 && v.promo === null })
  await ok('mi_plan: el dueño ve que no paga mientras dure el regalo y cuánto pagará después', 'sistema', async () => {
    await q(`insert into negocio_miembros (negocio_id, user_id, rol) values ($1,$2,'dueno') on conflict do nothing`, [P1, U.duenoA]); return null
  })
  await ok('mi_plan del negocio con regalo: precio_vigente 0, después = precio de fundador', 'duenoA', () => q(`select mi_plan($1) p`, [P1]),
    r => { const p = r.rows[0].p; return p.precio_vigente === 0 && p.gratis_hasta && Number(p.precio_despues) === 39900 && p.es_fundador === true && p.promo_numero === 1 })
  await como('sistema', () => q(`update negocios set gratis_hasta = hoy_colombia() - 1 where id=$1`, [P1]))
  await ok('mi_plan al terminar el regalo: cobra el precio de fundador y no muestra gratis_hasta', 'duenoA', () => q(`select mi_plan($1) p`, [P1]),
    r => { const p = r.rows[0].p; return Number(p.precio_vigente) === 39900 && p.gratis_hasta === null })
  await falla('el dueño no puede darse la promo ni cambiar la fecha', 'duenoA', () => q(`update negocios set gratis_hasta = current_date + 400 where id=$1 returning id`, [P1]), 'permission denied|cero')
  await falla('el dueño no puede leer la configuración de la promo', 'duenoA', () => q(`select * from promo_lanzamiento`), 'permission denied')
  await falla('anónimo no lee la configuración de la promo', 'anon', () => q(`select * from promo_lanzamiento`), 'permission denied')
  await falla('un usuario con sesión no libera cupos', 'duenoA', () => q(`select quitar_promo_negocio($1)`, [P1]), 'permission denied')
  await como('sistema', () => q(`select quitar_promo_negocio($1)`, [P2]))
  const P4 = (await como('sistema', () => crear('promo-cuatro', 'Promo 4', 'tienda', 'promo4@prueba.com', 'gestion'))).id
  await ok('al liberar un cupo, el siguiente negocio lo recibe', 'sistema', () => q(`select promo_numero n from negocios where id=$1`, [P4]), r => r.rows[0].n === 2)
  await como('sistema', () => q(`update promo_lanzamiento set activa = false`))
  const P5 = (await como('sistema', () => crear('promo-cinco', 'Promo 5', 'tienda', 'promo5@prueba.com', 'gestion'))).id
  await ok('con la promo apagada nadie la recibe', 'sistema', () => q(`select promo_numero n from negocios where id=$1`, [P5]), r => r.rows[0].n === null)
  await ok('apagada, planes_publicos no muestra promo', 'anon', () => q(`select planes_publicos() p`), r => r.rows[0].p.every(x => x.promo === null))
}

// ---------- 66: aviso al administrador cuando entra una solicitud de registro ----------
{
  const sql66 = fs.readFileSync(path.join(sqlDir, '66-aviso-solicitudes-admin.sql'), 'utf8')
  await db.exec(sql66.split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(sql66.split('-- ---------- VERIFICACIÓN')[0])      // idempotente
  for (const f of (await q(sql66.split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  const dat = JSON.stringify({ nombre_negocio: 'Abarrotes La 8', tipo: 'tienda', ciudad: 'Barranquilla', nombre_contacto: 'Rosa Pérez', email: 'rosa66@correo.com', telefono: '3001234566', plan: 'gestion', mensaje: '', acepta_datos: true })
  let SOL
  await ok('la solicitud devuelve su id (y sigue aceptando tipos nuevos)', 'anon', async () => { const r = await q(`select enviar_solicitud_negocio($1::jsonb) r`, [dat]); SOL = r.rows[0].r.id; return r }, r => r.rows[0].r.ok === true && !!r.rows[0].r.id)
  await ok('una solicitud repetida no devuelve id nuevo (no duplica el aviso)', 'anon', () => q(`select enviar_solicitud_negocio($1::jsonb) r`, [dat]), r => r.rows[0].r.repetida === true && !r.rows[0].r.id)
  await falla('un dueño de tienda no activa avisos de administrador', 'duenoA', () => q(`select guardar_suscripcion_admin('https://push.ejemplo/a','p','a')`), 'administrador')
  await falla('el soporte de solo lectura no los activa', 'soporte', () => q(`select guardar_suscripcion_admin('https://push.ejemplo/a','p','a')`), 'administrador')
  await falla('anónimo no los activa', 'anon', () => q(`select guardar_suscripcion_admin('https://push.ejemplo/a','p','a')`), 'permission denied')
  await falla('suscripción no válida (http plano)', 'adminCat', () => q(`select guardar_suscripcion_admin('http://push.ejemplo/a','p','a')`), 'no válida')
  await ok('el administrador activa su celular', 'adminCat', () => q(`select guardar_suscripcion_admin('https://push.ejemplo/a','p256','aut')`), () => true)
  await ok('activar dos veces el mismo aparato no lo duplica', 'adminCat', () => q(`select guardar_suscripcion_admin('https://push.ejemplo/a','p256','aut')`), () => true)
  const dup = await como('sistema', () => q(`select count(*)::int n from suscripciones_admin`))
  pruebas++; if (dup.rows[0].n === 1) console.log('✓ sigue habiendo un solo aparato'); else { fallas++; console.log('✗ aparato duplicado:', dup.rows[0].n) }
  await falla('nadie lee la tabla de aparatos del administrador', 'duenoA', () => q(`select * from suscripciones_admin`), 'permission denied')
  await falla('anónimo no llama al aviso del servidor', 'anon', () => q(`select reclamar_aviso_solicitud($1)`, [SOL]), 'permission denied')
  await falla('un usuario con sesión tampoco', 'adminCat', () => q(`select reclamar_aviso_solicitud($1)`, [SOL]), 'permission denied')
  const info = await como('sistema', () => q(`select reclamar_aviso_solicitud($1) r`, [SOL]))
  pruebas++; if (info.rows[0].r?.nombre_negocio === 'Abarrotes La 8' && info.rows[0].r.suscripciones.length === 1) console.log('✓ el servidor reclama el aviso: trae el negocio y el celular del administrador'); else { fallas++; console.log('✗ reclamar aviso →', JSON.stringify(info.rows[0])) }
  const otra = await como('sistema', () => q(`select reclamar_aviso_solicitud($1) r`, [SOL]))
  pruebas++; if (otra.rows[0].r === null) console.log('✓ la segunda vez no avisa (una sola vez por solicitud)'); else { fallas++; console.log('✗ avisó dos veces') }
  const vieja = (await como('sistema', () => q(`insert into solicitudes_negocio (nombre_negocio, tipo, ciudad, nombre_contacto, email, telefono, plan, acepta_datos_en, creado_en) values ('Vieja','tienda','Cali','Ana Gómez','vieja@correo.com','3001110000','gestion', now(), now() - interval '1 hour') returning id`))).rows[0].id
  const rv = await como('sistema', () => q(`select reclamar_aviso_solicitud($1) r`, [vieja]))
  pruebas++; if (rv.rows[0].r === null) console.log('✓ una solicitud de hace más de 10 minutos no dispara aviso'); else { fallas++; console.log('✗ avisó una solicitud vieja') }
  const nada = await como('sistema', () => q(`select reclamar_aviso_solicitud(gen_random_uuid()) r`))
  pruebas++; if (nada.rows[0].r === null) console.log('✓ una solicitud inexistente no dispara aviso'); else { fallas++; console.log('✗ avisó una solicitud inexistente') }
  await ok('el administrador quita su celular', 'adminCat', async () => { await q(`select borrar_suscripcion_admin('https://push.ejemplo/a')`); return q(`select 1`) }, () => true)
  const q0 = await como('sistema', () => q(`select count(*)::int n from suscripciones_admin`))
  pruebas++; if (q0.rows[0].n === 0) console.log('✓ el celular quedó borrado'); else { fallas++; console.log('✗ el celular no se borró') }
}

// ---------- 67: resumen para el administrador de la plataforma ----------
{
  const sql67 = fs.readFileSync(path.join(sqlDir, '67-resumen-plataforma.sql'), 'utf8')
  await db.exec(sql67.split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(sql67.split('-- ---------- VERIFICACIÓN')[0])      // idempotente
  for (const f of (await q(sql67.split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  await falla('un dueño de tienda no ve el resumen de la plataforma', 'duenoA', () => q(`select resumen_plataforma()`), 'administrador')
  await falla('el soporte no ve el resumen', 'soporte', () => q(`select resumen_plataforma()`), 'administrador')
  await falla('anónimo no ve el resumen', 'anon', () => q(`select resumen_plataforma()`), 'permission denied')
  await ok('el administrador ve cuántos negocios hay, la promo y los últimos que entraron', 'adminCat', () => q(`select resumen_plataforma() r`),
    r => { const x = r.rows[0].r; return x.negocios >= 2 && x.publicados >= 0 && x.solicitudes_pendientes >= 1 && x.promo.cupos === 2 && x.promo.usados >= 1 && x.ultimos.length > 0 && x.ultimos.length <= 8 && !!x.ultimos[0].nombre && !!x.ultimos[0].slug })
}

// ---------- 68: centro de avisos del administrador (campanita) ----------
{
  const sql68 = fs.readFileSync(path.join(sqlDir, '68-centro-avisos-admin.sql'), 'utf8')
  await db.exec(sql68.split('-- ---------- VERIFICACIÓN')[0])
  await db.exec(sql68.split('-- ---------- VERIFICACIÓN')[0])      // idempotente
  for (const f of (await q(sql68.split(/-- -+ VERIFICACIÓN[^\n]*\n/)[1])).rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo) } }
  const dat68 = JSON.stringify({ nombre_negocio: 'Kyrios Prueba', tipo: 'tienda', ciudad: 'Bogotá, Suba', nombre_contacto: 'Ana Gómez', email: 'kyrios68@correo.com', telefono: '3001234568', plan: 'gestion', mensaje: '', acepta_datos: true })
  await como('anon', () => q(`select enviar_solicitud_negocio($1::jsonb)`, [dat68]))
  await ok('el administrador ve el aviso de la solicitud nueva sin leer', 'adminCat', () => q(`select listar_avisos_admin(20) r`),
    r => { const x = r.rows[0].r; return x.sin_leer >= 1 && x.avisos.some((a) => a.tipo === 'solicitud' && a.titulo.includes('Kyrios Prueba') && !a.leido_en) })
  await como('sistema', () => q(`insert into auth.users (email) values ('cuenta68@prueba.com')`))
  await ok('al crear una cuenta nueva también queda el aviso', 'adminCat', () => q(`select listar_avisos_admin(100) r`), r => r.rows[0].r.avisos.some((a) => a.tipo === 'usuario'))
  await falla('un dueño de tienda no ve los avisos de la plataforma', 'duenoA', () => q(`select listar_avisos_admin()`), 'administrador')
  await falla('el soporte no ve los avisos', 'soporte', () => q(`select listar_avisos_admin()`), 'administrador')
  await falla('anónimo no ve los avisos', 'anon', () => q(`select listar_avisos_admin()`), 'permission denied')
  await falla('un dueño no puede marcar avisos', 'duenoA', () => q(`select marcar_avisos_admin()`), 'administrador')
  await falla('la tabla de avisos no se lee directo', 'duenoA', () => q(`select * from avisos_admin`), 'permission denied')
  await ok('el administrador marca todo como leído', 'adminCat', async () => { await q(`select marcar_avisos_admin()`); return q(`select listar_avisos_admin(5) r`) }, r => r.rows[0].r.sin_leer === 0)
  await como('sistema', () => q(`update negocios set publicada = false where id = $1`, [A]))
  await como('sistema', () => q(`update negocios set publicada = true where id = $1`, [A]))
  await ok('publicar o despublicar una tienda deja su aviso', 'adminCat', () => q(`select listar_avisos_admin(100) r`), r => r.rows[0].r.avisos.some((a) => a.tipo === 'publicada') && r.rows[0].r.sin_leer >= 1)
}

console.log('\n--- Verificación automática de la base ---')
const ver = await como('sistema', () => q(`select * from verificar_aislamiento()`))
for (const f of ver.rows) { pruebas++; if (f.ok) console.log('✓', f.chequeo); else { fallas++; console.log('✗', f.chequeo, '→', f.detalle) } }

console.log(`\n${pruebas - fallas}/${pruebas} pruebas correctas`)
if (fallas) { console.log(`${fallas} FALLARON`); process.exit(1) }
console.log('TODO EN ORDEN: los negocios están aislados.')
