// Cálculos del pesaje: productos que se venden por kilo, libra, litro o metro.
// Van en .js aparte por el Fast Refresh de Vite.

const r3 = (n) => Math.round(n * 1000) / 1000

/** ¿Se vende por peso o medida (no por unidad)? */
export const esPesable = (p) => Boolean(p?.unidad && p.unidad !== 'und')

/** Cantidad que se lleva el cliente si pide "$3.000 de yuca" y el kilo vale $2.800. */
export const cantidadPorValor = (valor, precio) => {
  const v = Number(valor), p = Number(precio)
  if (!(v > 0) || !(p > 0)) return 0
  return r3(v / p)
}

/** Texto de cantidad para el campo (coma decimal, sin ceros de sobra). */
export const textoCantidad = (n) => String(r3(Number(n) || 0)).replace('.', ',')

/** Fracciones de uso común, de menor a mayor. */
export const FRACCIONES = [
  { cantidad: 0.25, texto: '¼' },
  { cantidad: 0.5,  texto: '½' },
  { cantidad: 0.75, texto: '¾' },
  { cantidad: 1,    texto: '1' },
]

/** Para kilos: "570 g". Para el resto no aplica. */
export const enGramos = (unidad, cantidad) =>
  unidad === 'kg' && cantidad > 0 && cantidad < 10 ? `${Math.round(cantidad * 1000)} g` : ''

// ---------- Tienda pública: pedir por gramos ----------
const limpiaU = (u) => String(u ?? '').trim().toLowerCase().replace(/\./g, '')

/** ¿Se vende por kilo? (el cliente piensa en gramos: 100 g, 250 g, 1.500 g) */
export const esKilo = (u) => ['kg', 'kilo', 'kilos'].includes(limpiaU(u))

/** De cuánto en cuánto suben los botones − y +: kilo de 100 g en 100 g; gramos y ml de 100 en 100; lo demás de media en media; unidades de 1 en 1. */
export const pasoTienda = (u) =>
  esKilo(u) ? 0.1 : ['g', 'gr', 'gramo', 'gramos', 'ml'].includes(limpiaU(u)) ? 100 : (u && u !== 'und' ? 0.5 : 1)

/** Cantidad con la que arranca el selector al abrir un producto. */
export const cantidadInicial = (u) => (esKilo(u) ? 0.5 : pasoTienda(u))

export const MIN_GRAMOS = 50
export const MAX_GRAMOS = 20000

/** Gramos escritos por el cliente ("200", "1.500") → número; null si no sirve (menos de 50 g o más de 20 kg). */
export const leerGramos = (txt) => {
  const g = parseInt(String(txt ?? '').replace(/\D/g, ''), 10)
  return g >= MIN_GRAMOS && g <= MAX_GRAMOS ? g : null
}

/** Cantidad legible: kilo por debajo de 1 → "200 g"; si no, "1,5 kg", "2 lb", "3 und". */
export const textoPeso = (cantidad, unidad) => {
  const n = Number(cantidad) || 0
  if (esKilo(unidad) && n > 0 && n < 1) return `${Math.round(n * 1000)} g`
  return `${textoCantidad(n)} ${unidad && unidad !== 'und' ? unidad : (n === 1 ? 'unidad' : 'unidades')}`
}
