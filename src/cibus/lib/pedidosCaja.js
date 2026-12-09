// Pedidos de la tienda en línea que ya pasaron a la Caja. Sin React.
import { supabase } from './supabase'
import { etapaDe } from './etapaPedido'
import { telefono10 } from './datosCliente'

/** Marca (o suelta) un pedido como «en caja»: deja de salir como pedido nuevo. Si falta el SQL de la columna, no hace nada. */
export async function marcarEnCaja(id, valor) {
  if (!id) return false
  const { error } = await supabase.from('pedidos_tienda').update({ en_caja: valor }).eq('id', id)
  return !error
}

/** Un renglón de pedido → lo que muestra ItemsConFoto. */
export const lineaDePedido = (it) => {
  const descuento = Number(it.descuento ?? 0)
  return {
    id: it.id, nombre: it.nombre, cantidad: it.cantidad, unidad: it.unidad, precio: it.precio_unitario,
    total: Math.round(Number(it.precio_unitario) * Number(it.cantidad)) - descuento,
    imagenes: it.imagenes, nota: it.promo, descuento,
  }
}

/** En qué va un pedido de «En proceso»: en caja, preparando, en camino… */
export const etapaProceso = (p) => (p.estado === 'pendiente' ? 'En caja' : etapaDe(p).texto)
export const claseEtapa = (p) => {
  if (p.estado === 'pendiente') return 'bg-amber-100 text-amber-800'
  return p.seguimiento === 'en_camino' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
}
/** «1 en caja · 2 en camino» */
export function resumenProceso(lista) {
  const c = {}
  for (const p of lista) { const e = etapaProceso(p).toLowerCase(); c[e] = (c[e] ?? 0) + 1 }
  return Object.entries(c).map(([e, n]) => `${n} ${e}`).join(' · ')
}

/** Los datos del cliente tal como vienen en el pedido; null si no hay teléfono válido ni nombre. */
export function datosClienteDePedido(p) {
  const nombre = String(p?.nombre ?? '').trim()
  const telefono = telefono10(p?.telefono)
  if (nombre.length < 3 || !telefono) return null
  const recoge = p?.entrega === 'recoger'
  const direccion = recoge ? '' : String(p?.direccion ?? '').trim()
  return { nombre, telefono, direccion: direccion.length >= 5 ? direccion : null }
}

/**
 * Deja al cliente del pedido guardado en Clientes (con su nombre, celular y dirección) y enlazado al pedido.
 * Casi siempre ya existe (se guarda cuando el cliente envía el pedido); esto cubre los que llegaron sin cliente.
 * Nunca pisa datos de un cliente que ya existe. Devuelve el id o null si no se pudo (el cobro sigue igual).
 */
export async function asegurarCliente(p) {
  if (p?.cliente_id) return p.cliente_id
  const d = datosClienteDePedido(p)
  if (!d) return null
  try {
    let id = null
    const { data: ya } = await supabase.from('clientes').select('id').ilike('telefono', `%${d.telefono}`).limit(1)
    id = ya?.[0]?.id ?? null
    if (!id) {
      const { data, error } = await supabase.from('clientes').insert(d).select('id').single()
      if (error) return null
      id = data?.id ?? null
    }
    if (id && p?.id) await supabase.from('pedidos_tienda').update({ cliente_id: id }).eq('id', p.id)
    return id
  } catch { return null }
}
