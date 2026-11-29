// Orden del buscador de la tienda en línea: node pruebas-front/catalogo-orden.mjs  (Nelson: ../src/lib/)
import assert from 'node:assert/strict'
import { coincide } from '../src/cibus/lib/buscar.js'
import { ordenarCatalogo } from '../src/cibus/lib/ordenCatalogo.js'
const mk = (lista) => lista.map(([nombre, disponible = true, categoria = 'General'], id) => ({ id, nombre, disponible, categoria, descripcion: '' }))
const busca = (ps, q) => ordenarCatalogo(ps.filter(p => coincide([p.nombre, p.categoria, p.descripcion], q)), q).map(p => p.nombre)

const ps = mk([['GLIBENCAMIDA 5 MG'], ['Doritos Mega queso 80gr', false], ['Macarrones con queso Doria 210g'], ['Queso campesino'], ['Quesito Alpina'], ['Arroz Diana'], ['Quinua'], ['Canela astilla'], ['Panela']])
t('"ques": primero los que empiezan así, luego una palabra, agotados al final', () => {
  assert.deepEqual(busca(ps, 'ques'), ['Quesito Alpina', 'Queso campesino', 'Macarrones con queso Doria 210g', 'Doritos Mega queso 80gr'])
})
t('con 2 letras ("qu") solo salen los que empiezan una palabra con eso', () => {
  const r = busca(ps, 'qu'); assert.ok(!r.includes('GLIBENCAMIDA 5 MG')); assert.ok(r.includes('Queso campesino') && r.includes('Quinua'))
})
t('"panela" esconde lo que solo se le parece (canela)', () => { assert.deepEqual(busca(ps, 'panela'), ['Panela']) })
t('con una letra mal puesta sigue encontrando', () => { assert.equal(busca(ps, 'aroz')[0], 'Arroz Diana') })
t('sin texto devuelve lo mismo', () => { assert.equal(ordenarCatalogo(ps, ''), ps) })
function t(n, f) { f(); console.log('✓', n) }
