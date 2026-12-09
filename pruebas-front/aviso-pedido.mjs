import assert from 'node:assert/strict'
import { estimarEntrega, mensajeRecibido, explicarEstimado, primerNombre, MIN_POR_PEDIDO } from '../src/cibus/lib/avisoPedido.js'
import { telefono10 } from '../src/cibus/lib/datosCliente.js'
const t = (n, f) => { try { f(); console.log('✓', n) } catch (e) { console.log('✗', n, '→', e.message); process.exitCode = 1 } }

t('domicilio sin kilómetros: no se puede calcular y el mensaje promete confirmar en 15 minutos', () => {
  const e = estimarEntrega({ recoge: false, km: null, delante: 0 })
  assert.equal(e.conocido, false)
  const m = mensajeRecibido({ nombre: 'IVAN DAVID', numero: 8, tienda: 'Tienda Doña Rosa', estimado: e })
  assert.match(m, /próximos 15 minutos/)
  assert.match(m, /^Hola Ivan 👋/)
})
t('3 km, sin pedidos delante: 15 de alistar + 12 de ruta = 27 → 30 a 40 minutos', () => {
  const e = estimarEntrega({ km: 3, delante: 0 })
  assert.deepEqual([e.min, e.max, e.viaje, e.espera], [30, 40, 12, 0])
})
t('con 2 pedidos delante se suman 16 minutos y el mensaje lo dice', () => {
  const e = estimarEntrega({ km: 3, delante: 2 })
  assert.equal(e.espera, 2 * MIN_POR_PEDIDO)
  assert.deepEqual([e.min, e.max], [45, 55])
  assert.match(mensajeRecibido({ nombre: 'ana', numero: 9, estimado: e }), /2 pedidos por delante/)
  assert.match(explicarEstimado(e), /16 min por 2 pedidos adelante/)
})
t('la espera por pedidos delante tiene tope de 40 minutos', () => {
  assert.equal(estimarEntrega({ km: 1, delante: 50 }).espera, 40)
})
t('un solo pedido delante se dice en singular', () => {
  assert.match(mensajeRecibido({ nombre: 'ana', numero: 1, estimado: estimarEntrega({ km: 2, delante: 1 }) }), /1 pedido por delante/)
})
t('recoger en tienda: sin ruta, 15 a 20 minutos', () => {
  const e = estimarEntrega({ recoge: true, delante: 0 })
  assert.deepEqual([e.min, e.max, e.viaje], [15, 20, 0])
  const m = mensajeRecibido({ nombre: 'Luis', numero: 3, recoge: true, totalTxt: '$ 10.000', estimado: e })
  assert.match(m, /recoger/); assert.doesNotMatch(m, /domicilio/)
})
t('el total y el domicilio salen en el mensaje', () => {
  const m = mensajeRecibido({ nombre: 'Luis', numero: 3, totalTxt: '$ 41.460', domicilioTxt: 'sin costo', estimado: estimarEntrega({ km: 2 }) })
  assert.match(m, /Total: \$ 41\.460 \(domicilio sin costo\)\./)
})
t('km raros (0, negativo, texto) cuentan como desconocidos', () => {
  for (const km of [0, -3, 'abc', undefined, null]) assert.equal(estimarEntrega({ km }).conocido, false)
})
t('primerNombre: mayúscula inicial y vacío seguro', () => {
  assert.equal(primerNombre('  maría elena montes '), 'María'); assert.equal(primerNombre(null), '')
})
t('teléfono con +57 o espacios se reconoce (para guardar al cliente)', () => {
  assert.equal(telefono10('+57 305 449 4534'), '3054494534'); assert.equal(telefono10('123'), '')
})
