import assert from 'node:assert/strict'
import { promoTexto } from '../src/lib/solicitud.js'
let n = 0; const t = (nom, fn) => { fn(); n++; console.log('✓', nom) }
const plan = (promo) => ({ clave: 'gestion', precio_mensual: 59900, promo })
t('sin promo → null', () => assert.equal(promoTexto(plan(null)), null))
t('plan indefinido → null', () => assert.equal(promoTexto(undefined), null))
t('sin cupos → null', () => assert.equal(promoTexto(plan({ meses: 2, cupos: 100, restantes: 0 })), null))
t('2 meses y cupos', () => { const r = promoTexto(plan({ meses: 2, cupos: 100, restantes: 37 })); assert.equal(r.titulo, '2 meses gratis'); assert.equal(r.detalle, 'Quedan 37 de 100 cupos') })
t('1 mes en singular', () => assert.equal(promoTexto(plan({ meses: 1, cupos: 100, restantes: 5 })).titulo, '1 mes gratis'))
t('último cupo', () => assert.equal(promoTexto(plan({ meses: 2, cupos: 100, restantes: 1 })).detalle, '¡Queda el último cupo!'))
console.log(`\n${n}/${n} pruebas correctas`)
