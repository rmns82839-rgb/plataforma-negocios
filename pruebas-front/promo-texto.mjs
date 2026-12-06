import assert from 'node:assert/strict'
import { promoTexto, ofertaTexto } from '../src/lib/solicitud.js'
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
const g = { clave: 'gestion', precio_mensual: 59900, precio_fundador: 39900, meses_fundador: 0 }
t('oferta con promo: el regalo va primero y el precio queda como «Después»', () => { const r = ofertaTexto({ ...g, promo: { meses: 2, cupos: 100, restantes: 100 } }); assert.equal(r.gratis, '2 meses gratis'); assert.equal(r.principal, 'Después, $39.900/mes fijos'); assert.equal(r.etiqueta, 'Cupos limitados') })
t('oferta sin promo: el precio de siempre', () => { const r = ofertaTexto({ ...g, promo: null }); assert.equal(r.gratis, null); assert.equal(r.principal, '$39.900/mes') })
t('en ningún texto de oferta aparece que el precio vaya a subir ni el precio de clientes nuevos', () => { for (const pr of [null, { meses: 2, cupos: 100, restantes: 5 }]) { const r = ofertaTexto({ ...g, promo: pr }); assert.ok(!/59\.900|subir|aument|nuevos/i.test(`${r.principal} ${r.detalle}`.replace('no sube', ''))) } })
t('el precio futuro de clientes nuevos ya no se grita en la tarjeta', () => { assert.ok(!/59\.900/.test(ofertaTexto({ ...g, promo: null }).detalle)); assert.ok(!/59\.900/.test(ofertaTexto({ ...g, promo: { meses: 2, cupos: 100, restantes: 5 } }).detalle)) })
t('plan con precio de lanzamiento de 6 meses conserva su detalle', () => { const r = ofertaTexto({ clave: 'catalogo', precio_mensual: 14900, precio_fundador: 9900, meses_fundador: 6, promo: { meses: 2, cupos: 100, restantes: 50 } }); assert.equal(r.principal, 'Después, $9.900/mes'); assert.match(r.detalle, /después \$14\.900/) })
console.log(`\n${n}/${n} pruebas correctas`)
