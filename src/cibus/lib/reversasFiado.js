// Reversas de ventas a fiado (v62). La deuda NO se borra al reversar: queda «en proceso» hasta que la venta se
// cobra de nuevo en la Caja, o hasta que el dueño la cierra. Todo queda en el historial.
import { supabase } from './supabase'

/** Antes de reversar: ¿esa venta dejó deuda? → { monto, cliente } o null. */
export async function deudaDeLaVenta(cliente, ventaId) {
  const { data, error } = await cliente.from('fiado_movimientos')
    .select('monto, clientes(nombre)').eq('venta_id', ventaId).eq('tipo', 'cargo')
  if (error || !data?.length) return null
  return { monto: data.reduce((s, m) => s + Number(m.monto), 0), cliente: data[0].clientes?.nombre ?? 'el cliente' }
}

export const ESTADOS_REVERSA = {
  en_proceso: { texto: 'En proceso de reversa', clase: 'bg-amber-100 text-amber-800' },
  cerrada: { texto: 'Cerrada', clase: 'bg-slate-100 text-slate-600' },
  deshecha: { texto: 'Reversa deshecha', clase: 'bg-emerald-100 text-emerald-700' },
}

// ---------- Reversas hechas en este equipo, para cerrarlas solas cuando la venta se cobra de nuevo ----------
const CLAVE = 'reversas-esperando-cobro'
const DOCE_HORAS = 12 * 3600 * 1000

const leer = () => {
  try {
    const l = JSON.parse(localStorage.getItem(CLAVE) || '[]')
    return Array.isArray(l) ? l.filter(x => x && Date.now() - x.en < DOCE_HORAS) : []
  } catch { return [] }
}
const guardar = (l) => { try { localStorage.setItem(CLAVE, JSON.stringify(l.slice(-30))) } catch { /* sin almacenamiento: se cierra a mano */ } }

/** Recuerda una reversa recién hecha (solo si dejó deuda y tiene cliente). */
export function recordarReversa(r) {
  if (!r?.reversa_id || !r?.cliente_id || !(Number(r.deuda) > 0)) return
  guardar([...leer().filter(x => x.id !== r.reversa_id), { id: r.reversa_id, clienteId: r.cliente_id, en: Date.now() }])
}

/** Se llama cuando una venta a ese cliente ya quedó registrada: cierra sus reversas en proceso (quita la deuda vieja).
 *  Nunca interrumpe la venta: si algo falla, la reversa sigue «en proceso» y avisa. */
export async function cerrarReversasAlCobrar(clienteId, ventaId) {
  if (!clienteId || !ventaId) return
  const mias = leer().filter(x => x.clienteId === clienteId)
  if (mias.length === 0) return
  const quedan = leer().filter(x => x.clienteId !== clienteId)
  const fallidas = []
  for (const x of mias) {
    try {
      const { error } = await supabase.rpc('cerrar_reversa', { p_reversa_id: x.id, p_nueva_venta: ventaId })
      if (error && !/ya estaba/i.test(error.message)) fallidas.push(x)
    } catch { fallidas.push(x) }
  }
  guardar([...quedan, ...fallidas])
}

/** Líneas de historial de una reversa, para mostrar «quién y cuándo». */
export function lineasHistorial(r, fechaHora) {
  const quien = (p) => (p ? ` por ${p}` : '')
  const l = [`${r.tipo === 'anulacion' ? 'Anulada' : 'Reversada'} el ${fechaHora(r.creada_en)}${quien(r.creada_por)}`]
  if (r.tipo === 'reversa' && r.estado === 'cerrada' && r.cerrada_en && Number(r.deuda) > 0) l.push(`Deuda quitada el ${fechaHora(r.cerrada_en)}${quien(r.cerrada_por)}`)
  if (r.estado === 'deshecha' && r.deshecha_en) l.push(`Reversa deshecha el ${fechaHora(r.deshecha_en)}${quien(r.deshecha_por)}`)
  if (r.motivo) l.push(`Motivo: ${r.motivo}`)
  return l
}
