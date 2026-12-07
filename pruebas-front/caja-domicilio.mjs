import assert from 'node:assert/strict'
import { aplicarClienteADomicilio, prellenarDomicilio, difiereDelCliente } from '../src/cibus/lib/cajaDomicilio.js'
let n = 0; const t = (nom, fn) => { fn(); n++; console.log('✓', nom) }
const vacio = { on: true, direccion: '', telefono: '', costoTxt: '' }
const ana = { nombre: 'Ana Pérez', direccion: 'Cra 9 # 15-31', telefono: '3001112233' }
t('al elegir el cliente, su dirección y teléfono llenan la entrega', () => { const d = aplicarClienteADomicilio(vacio, ana); assert.equal(d.direccion, 'Cra 9 # 15-31'); assert.equal(d.telefono, '3001112233') })
t('al elegir el cliente se reemplaza lo que estaba escrito', () => assert.equal(aplicarClienteADomicilio({ ...vacio, direccion: 'otra' }, ana).direccion, 'Cra 9 # 15-31'))
t('si el cliente no tiene dirección, se conserva lo escrito', () => { const d = aplicarClienteADomicilio({ ...vacio, direccion: 'Calle 1' }, { nombre: 'Luis', direccion: '', telefono: null }); assert.equal(d.direccion, 'Calle 1') })
t('no toca el costo del domicilio ni el resto', () => assert.equal(aplicarClienteADomicilio({ ...vacio, costoTxt: '3000' }, ana).costoTxt, '3000'))
t('sin cliente no cambia nada', () => assert.deepEqual(aplicarClienteADomicilio(vacio, null), vacio))
t('al activar domicilio con cliente ya elegido solo llena los vacíos', () => { const d = prellenarDomicilio({ ...vacio, direccion: 'Mi dirección' }, ana); assert.equal(d.direccion, 'Mi dirección'); assert.equal(d.telefono, '3001112233') })
t('difiere: lo escrito no coincide con el cliente', () => { assert.equal(difiereDelCliente({ ...vacio, direccion: 'x', telefono: '3001112233' }, ana), true); assert.equal(difiereDelCliente(aplicarClienteADomicilio(vacio, ana), ana), false); assert.equal(difiereDelCliente(vacio, null), false) })
console.log(`\n${n}/${n} pruebas correctas`)
