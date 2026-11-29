// Reversar una venta desde la lista de Ventas sin mezclarla con la venta que ya está abierta en la Caja.
// Funciones puras (sin acceso a la pantalla ni a la base) para poder probarlas; van en .js aparte por el Fast Refresh de Vite.

/** Máximo de ventas abiertas a la vez en la Caja (la que está en pantalla + las que esperan). Igual que VentasAbiertas. */
export const MAX_VENTAS_ABIERTAS = 6

/** ¿Hay una venta armándose en la Caja? g = el borrador guardado de la venta en curso. */
export const hayVentaEnCurso = (g) => (g?.lineas ?? []).length > 0

/** ¿Cabe una venta más? Si no hay venta en curso, siempre cabe (los productos reversados se abren como la venta de la pantalla). */
export const hayCupo = (g, espera) => !hayVentaEnCurso(g) || (Array.isArray(espera) ? espera.length : 0) + 1 < MAX_VENTAS_ABIERTAS

/** Total aproximado con el precio de hoy (el exacto se recalcula al retomar la venta). */
export const totalAproximado = (lineas, precios) =>
  Math.round((lineas ?? []).reduce((s, l) => s + (Number(l.precio) || precios.get(l.id) || 0) * Number(l.cantidad), 0))

/** Lista de ventas en espera con la venta en curso añadida al final (con el número siguiente). */
export function ventaEnEspera(g, espera, total, id) {
  const lista = Array.isArray(espera) ? espera : []
  const n = Math.max(0, ...lista.map(e => e.n ?? 0)) + 1
  return [...lista, {
    id, n, lineas: g.lineas, clienteId: g.clienteId ?? '', descuentoTxt: g.descuentoTxt ?? '',
    dom: g.dom ?? { on: false, direccion: '', telefono: '', costoTxt: '' }, nota: g.nota ?? '', pedido: g.pedido ?? null,
    productos: g.lineas.length, total,
  }]
}
