import assert from 'node:assert/strict'
import { promoTexto } from '../src/lib/solicitud.js'
let n = 0; const t = (nom, fn) => { fn(); n++; console.log('✓', nom) }
const plan = (promo) => ({ clave: 'gestion', precio_mensual: 59900, promo })
t('sin promo → null', () => assert.equal(promoTexto(plan(null)), null))
t('plan indefinido → null', () => assert.equal(promoTexto(undefined), null))
t('sin cupos → null', () => assert.equal(promoTexto(plan({ meses: 2, cupos: 100, restantes: 0 })), null))
t('2 meses; con muchos cupos no se muestran números', () => { const r = promoTexto(plan({ meses: 2, cupos: 100, restantes: 100 })); assert.equal(r.titulo, '2 meses gratis'); assert.equal(r.detalle, 'Cupos limitados'); assert.ok(!/\d/.test(r.detalle)) })
t('31 o más: cupos limitados', () => assert.equal(promoTexto(plan({ meses: 2, cupos: 100, restantes: 31 })).detalle, 'Cupos limitados'))
t('30 o menos: quedan pocos', () => assert.equal(promoTexto(plan({ meses: 2, cupos: 100, restantes: 30 })).detalle, 'Quedan pocos cupos'))
t('10 o menos: últimos cupos', () => assert.equal(promoTexto(plan({ meses: 2, cupos: 100, restantes: 10 })).detalle, '¡Últimos cupos!'))
t('1 mes en singular', () => assert.equal(promoTexto(plan({ meses: 1, cupos: 100, restantes: 5 })).titulo, '1 mes gratis'))
t('último cupo', () => assert.equal(promoTexto(plan({ meses: 2, cupos: 100, restantes: 1 })).detalle, '¡Queda el último cupo!'))
console.log(`\n${n}/${n} pruebas correctas`)
