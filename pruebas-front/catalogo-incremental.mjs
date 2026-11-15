// Pruebas de la copia local por cambios: node pruebas-front/catalogo-incremental.mjs
import assert from 'node:assert/strict'
import { fusionar, marcaMax } from '../src/cibus/lib/fusionarCatalogo.js'
let n = 0
const t = (nombre, f) => { f(); n++; console.log('✓', nombre) }
const P = (id, extra = {}) => ({ id, nombre: 'P' + id, activo: true, stock: 5, actualizado_en: '2026-11-14T10:00:00.000000+00:00', ...extra })

t('un producto modificado reemplaza al anterior y conserva su lugar', () => {
  const r = fusionar([P(1), P(2), P(3)], [P(2, { stock: 1 })])
  assert.deepEqual(r.map(p => p.id), [1, 2, 3]); assert.equal(r[1].stock, 1)
})
t('un producto nuevo se agrega', () => { assert.deepEqual(fusionar([P(1)], [P(9)]).map(p => p.id), [1, 9]) })
t('un producto desactivado sale de la copia', () => { assert.deepEqual(fusionar([P(1), P(2)], [P(1, { activo: false })]).map(p => p.id), [2]) })
t('un desactivado que no estaba en la copia no rompe nada', () => { assert.deepEqual(fusionar([P(1)], [P(7, { activo: false })]).map(p => p.id), [1]) })
t('no modifica la lista original', () => { const l = [P(1)]; fusionar(l, [P(1, { stock: 0 })]); assert.equal(l[0].stock, 5) })
t('sin cambios devuelve lo mismo', () => { assert.equal(fusionar([P(1), P(2)], []).length, 2); assert.equal(fusionar(null, null).length, 0) })
t('marcaMax: la más reciente, aunque vengan desordenadas y con microsegundos', () => {
  const m = marcaMax([P(1), P(2, { actualizado_en: '2026-11-14T12:30:00.123456+00:00' }), P(3, { actualizado_en: '2026-11-14T11:00:00+00:00' })])
  assert.equal(m, '2026-11-14T12:30:00.123456+00:00')
})
t('marcaMax: sin marcas devuelve null (entonces se baja todo como antes)', () => { assert.equal(marcaMax([{ id: 1 }, { id: 2 }]), null); assert.equal(marcaMax([]), null) })
console.log(`\n${n} pruebas correctas`)
