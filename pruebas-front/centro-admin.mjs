import assert from 'node:assert/strict'
import { avisosNuevos, hace, TIPOS_AVISO } from '../src/lib/avisosTexto.js'
const t = (n, f) => { try { f(); console.log('✓', n) } catch (e) { console.log('✗', n, '→', e.message); process.exitCode = 1 } }
const base = Date.parse('2026-12-08T16:00:00Z')
t('hace: ahora, minutos, horas y días', () => {
  assert.equal(hace(new Date(base - 20_000).toISOString(), base), 'ahora mismo')
  assert.equal(hace(new Date(base - 5 * 60_000).toISOString(), base), 'hace 5 min')
  assert.equal(hace(new Date(base - 3 * 3600_000).toISOString(), base), 'hace 3 h')
  assert.equal(hace(new Date(base - 24 * 3600_000).toISOString(), base), 'hace 1 día')
  assert.equal(hace(new Date(base - 72 * 3600_000).toISOString(), base), 'hace 3 días')
})
t('avisosNuevos devuelve solo los desconocidos, el más viejo primero', () => {
  const lista = [{ id: 'c', creado_en: '2026-12-08T16:03:00Z' }, { id: 'b', creado_en: '2026-12-08T16:02:00Z' }, { id: 'a', creado_en: '2026-12-08T16:01:00Z' }]
  assert.deepEqual(avisosNuevos(new Set(['a']), lista).map((x) => x.id), ['b', 'c'])
  assert.deepEqual(avisosNuevos(new Set(['a', 'b', 'c']), lista), [])
})
t('los 4 tipos de aviso tienen ícono y nombre', () => { for (const k of ['solicitud', 'tienda', 'publicada', 'usuario']) assert.ok(TIPOS_AVISO[k].icono && TIPOS_AVISO[k].nombre) })
