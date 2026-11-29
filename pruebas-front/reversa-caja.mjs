// Reversar sin mezclar: node pruebas-front/reversa-caja.mjs
import assert from 'node:assert/strict'
import { hayVentaEnCurso, hayCupo, ventaEnEspera, totalAproximado, MAX_VENTAS_ABIERTAS } from '../src/cibus/lib/reversaCaja.js'
const t = (n, f) => { f(); console.log('✓', n) }
const enCurso = { lineas: [{ id: 'larga', cantidad: 2 }, { id: 'tomate', cantidad: 1.5, precio: 3000 }], clienteId: 'c1', nota: 'sin bolsa', pedido: { id: 'p9', numero: 12 } }

t('hay venta en curso solo si tiene productos', () => {
  assert.ok(hayVentaEnCurso(enCurso)); assert.ok(!hayVentaEnCurso({ lineas: [] })); assert.ok(!hayVentaEnCurso(null)); assert.ok(!hayVentaEnCurso({}))
})
t('cupo: sin venta en curso siempre cabe; con venta, hasta el máximo', () => {
  assert.ok(hayCupo(null, new Array(5).fill({})))
  assert.ok(hayCupo(enCurso, []) && hayCupo(enCurso, new Array(MAX_VENTAS_ABIERTAS - 2).fill({})))
  assert.ok(!hayCupo(enCurso, new Array(MAX_VENTAS_ABIERTAS - 1).fill({})))
})
t('la venta en curso pasa a la espera completa (productos, cliente, nota y pedido de la tienda)', () => {
  const r = ventaEnEspera(enCurso, [], 9500, 'id-1')
  assert.equal(r.length, 1); assert.equal(r[0].n, 1); assert.equal(r[0].id, 'id-1'); assert.equal(r[0].productos, 2); assert.equal(r[0].total, 9500)
  assert.deepEqual(r[0].lineas, enCurso.lineas); assert.equal(r[0].clienteId, 'c1'); assert.equal(r[0].nota, 'sin bolsa'); assert.equal(r[0].pedido.id, 'p9')
  assert.equal(r[0].descuentoTxt, ''); assert.equal(r[0].dom.on, false)
})
t('el número sigue al de las ventas que ya esperaban y no las pierde', () => {
  const r = ventaEnEspera(enCurso, [{ id: 'a', n: 2 }, { id: 'b', n: 5 }], 0, 'x')
  assert.equal(r.length, 3); assert.equal(r[2].n, 6); assert.equal(r[0].id, 'a'); assert.equal(r[1].id, 'b')
  assert.equal(ventaEnEspera(enCurso, null, 0, 'x')[0].n, 1)
})
t('total aproximado: precio propio de la línea o el de hoy', () => {
  assert.equal(totalAproximado(enCurso.lineas, new Map([['larga', 2500]])), 9500)   // 2 x 2500 + 1,5 x 3000
  assert.equal(totalAproximado([{ id: 'z', cantidad: 3 }], new Map()), 0)
})
