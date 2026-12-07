import assert from 'node:assert/strict'
import { CIUDADES, GRUPOS_CIUDADES, ciudadDeLista } from '../src/lib/ciudades.js'
const t = (n, f) => { try { f(); console.log('✓', n) } catch (e) { console.log('✗', n, '→', e.message); process.exitCode = 1 } }
t('Bogotá trae sus 20 localidades más «Bogotá»', () => assert.equal(GRUPOS_CIUDADES[0].ciudades.length, 21))
t('hay Cundinamarca y Atlántico', () => { assert.ok(ciudadDeLista('chia')); assert.ok(ciudadDeLista('Soacha')); assert.ok(ciudadDeLista('barranquilla')) })
t('localidad sin tildes ni mayúsculas', () => assert.equal(ciudadDeLista('bogota, usaquen'), 'Bogotá, Usaquén'))
t('ninguna pasa de 60 letras y no hay repetidas', () => { assert.ok(CIUDADES.every((c) => c.length <= 60)); assert.equal(new Set(CIUDADES).size, CIUDADES.length) })
