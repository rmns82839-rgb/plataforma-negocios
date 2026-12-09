// Aviso por WhatsApp al cliente cuando la tienda recibe su pedido, con el tiempo estimado. Sin React ni base de datos.
// El dueño siempre puede cambiar el texto antes de enviarlo: esto solo propone un mensaje razonable.

export const PREPARACION_MIN = 15      // alistar el pedido
export const MIN_POR_KM = 4            // moto en ciudad
export const MIN_POR_PEDIDO = 8        // cada pedido que va delante (en caja, preparando o en camino)
export const MAX_ESPERA_MIN = 40       // la espera por pedidos delante nunca pasa de esto
export const VENTANA_MIN = 10          // el rango que se le dice al cliente: «entre 35 y 45 minutos»

const aMultiplo5 = (n) => Math.ceil(n / 5) * 5
const entero = (n) => Math.max(0, Math.floor(Number(n) || 0))

/**
 * Cuánto tardaría el pedido.
 *  { conocido: false }                          → domicilio sin kilómetros: no se puede calcular todavía
 *  { conocido: true, min, max, espera, delante, viaje, preparacion }
 */
export function estimarEntrega({ recoge = false, km = null, delante = 0 } = {}) {
  const n = entero(delante)
  const espera = Math.min(n * MIN_POR_PEDIDO, MAX_ESPERA_MIN)
  if (recoge) {
    const min = aMultiplo5(PREPARACION_MIN + espera)
    return { conocido: true, min, max: min + 5, espera, delante: n, viaje: 0, preparacion: PREPARACION_MIN }
  }
  const k = Number(km)
  if (!Number.isFinite(k) || k <= 0) return { conocido: false, delante: n }
  const viaje = Math.max(5, Math.round(k * MIN_POR_KM))
  const min = aMultiplo5(PREPARACION_MIN + viaje + espera)
  return { conocido: true, min, max: min + VENTANA_MIN, espera, delante: n, viaje, preparacion: PREPARACION_MIN }
}

export const primerNombre = (nombre) => {
  const p = String(nombre ?? '').trim().split(/\s+/)[0] ?? ''
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ''
}

const pedidos = (n) => (n === 1 ? '1 pedido' : `${n} pedidos`)

/** Cómo se explica el cálculo al dueño (no se manda al cliente). */
export function explicarEstimado(e) {
  if (!e.conocido) return 'Sin kilómetros calculados: el mensaje le promete confirmar el tiempo en 15 minutos.'
  const partes = [`${e.preparacion} min para alistar`]
  if (e.viaje) partes.push(`${e.viaje} min de ruta`)
  if (e.espera) partes.push(`${e.espera} min por ${pedidos(e.delante)} adelante`)
  return partes.join(' + ')
}

/**
 * El mensaje. Recibe textos ya formateados (totalTxt, domicilioTxt) para no depender de formatos de moneda.
 * { nombre, numero, tienda, recoge, totalTxt, domicilioTxt, estimado }
 */
export function mensajeRecibido({ nombre, numero, tienda, recoge = false, totalTxt = '', domicilioTxt = '', estimado }) {
  const n = primerNombre(nombre)
  const l = []
  l.push(`Hola${n ? ` ${n}` : ''} 👋, ¡tu pedido N.º ${numero} ha sido recibido${tienda ? ` en ${tienda}` : ''}!`)
  if (estimado?.conocido) {
    l.push(recoge
      ? `Estará listo para recoger en unos ${estimado.min} a ${estimado.max} minutos.`
      : `El tiempo estimado de entrega es de ${estimado.min} a ${estimado.max} minutos.`)
    if (estimado.delante > 0) {
      l.push(`Tenemos ${pedidos(estimado.delante)} por delante entre preparación y ruta, y ya lo sumamos al cálculo.`)
    }
  } else {
    l.push('Estamos calculando la ruta a tu dirección y en los próximos 15 minutos te confirmamos el tiempo de entrega.')
  }
  if (totalTxt) l.push(`Total: ${totalTxt}${recoge ? '' : domicilioTxt ? ` (domicilio ${domicilioTxt})` : ''}.`)
  l.push('¡Gracias por tu compra! 🙌')
  return l.join('\n')
}
