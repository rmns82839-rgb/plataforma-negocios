// Pruebas de la compra por gramos en la tienda pública: node pruebas-front/pesaje-gramos.mjs
import assert from 'node:assert/strict'
import { esKilo, pasoTienda, cantidadInicial, leerGramos, textoPeso } from '../src/cibus/lib/pesaje.js'
let n = 0
const t = (nombre, f) => { f(); n++; console.log('✓', nombre) }

t('kg, kilo y kilos son kilo; lb, und y null no', () => {
  assert.ok(esKilo('kg') && esKilo('Kilo') && esKilo(' KILOS ') && esKilo('kg.'))
  assert.ok(!esKilo('lb') && !esKilo('und') && !esKilo(null) && !esKilo('g'))
})
t('el paso: kilo 100 g, gramos 100, libra media, unidad 1', () => {
  assert.equal(pasoTienda('kg'), 0.1); assert.equal(pasoTienda('g'), 100); assert.equal(pasoTienda('ml'), 100)
  assert.equal(pasoTienda('lb'), 0.5); assert.equal(pasoTienda('l'), 0.5); assert.equal(pasoTienda('und'), 1); assert.equal(pasoTienda(null), 1)
})
t('al abrir un producto por kilo arranca en medio kilo; los demás en su paso', () => {
  assert.equal(cantidadInicial('kg'), 0.5); assert.equal(cantidadInicial('lb'), 0.5); assert.equal(cantidadInicial('und'), 1)
})
t('gramos escritos: 50 a 20.000 valen; fuera de eso, no', () => {
  assert.equal(leerGramos('200'), 200); assert.equal(leerGramos('1.500'), 1500); assert.equal(leerGramos('50'), 50); assert.equal(leerGramos('20000'), 20000)
  assert.equal(leerGramos('49'), null); assert.equal(leerGramos('20001'), null); assert.equal(leerGramos(''), null); assert.equal(leerGramos('abc'), null); assert.equal(leerGramos(null), null)
})
t('texto: menos de un kilo sale en gramos, desde un kilo en kg', () => {
  assert.equal(textoPeso(0.2, 'kg'), '200 g'); assert.equal(textoPeso(0.1, 'kg'), '100 g'); assert.equal(textoPeso(0.05, 'kg'), '50 g')
  assert.equal(textoPeso(1, 'kg'), '1 kg'); assert.equal(textoPeso(1.5, 'kg'), '1,5 kg'); assert.equal(textoPeso(0.75, 'kg'), '750 g')
  assert.equal(textoPeso(0.5, 'lb'), '0,5 lb'); assert.equal(textoPeso(1, 'und'), '1 unidad'); assert.equal(textoPeso(3, 'und'), '3 unidades')
})
t('el precio de 200 g con el kilo a 5.000 es 1.000; de 1.500 g, 7.500; de 100 g, 500', () => {
  const precio = (kilo, g) => Math.round(kilo * (g / 1000))
  assert.equal(precio(5000, 200), 1000); assert.equal(precio(5000, 1500), 7500); assert.equal(precio(5000, 100), 500)
})
t('sumar pasos de 100 g sin errores de decimales', () => {
  let c = 0.5; for (let i = 0; i < 7; i++) c = Math.round((c + pasoTienda('kg')) * 1000) / 1000
  assert.equal(c, 1.2); assert.equal(textoPeso(c, 'kg'), '1,2 kg')
})
console.log(`\n${n} pruebas correctas`)
