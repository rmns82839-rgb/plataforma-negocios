// Domicilio en la Caja: los datos del cliente elegido se pasan solos a la entrega. Funciones puras (se prueban aparte).
const limpio = (t) => String(t ?? '').trim()

/** Al ELEGIR un cliente: su dirección y teléfono reemplazan lo escrito (si los tiene; si no, se deja lo que había). */
export function aplicarClienteADomicilio(dom, cliente) {
  if (!cliente) return dom
  return { ...dom, direccion: limpio(cliente.direccion) || dom.direccion, telefono: limpio(cliente.telefono) || dom.telefono }
}

/** Al ACTIVAR «Con domicilio» con un cliente ya elegido: solo se llenan los campos que están vacíos (no pisa lo escrito). */
export function prellenarDomicilio(dom, cliente) {
  if (!cliente) return dom
  return { ...dom, direccion: limpio(dom.direccion) ? dom.direccion : limpio(cliente.direccion), telefono: limpio(dom.telefono) ? dom.telefono : limpio(cliente.telefono) }
}

/** ¿Lo escrito en la entrega es distinto de lo que tiene el cliente? (para ofrecer «Volver a los datos del cliente») */
export function difiereDelCliente(dom, cliente) {
  if (!cliente) return false
  const d = limpio(cliente.direccion), t = limpio(cliente.telefono)
  return Boolean((d && d !== limpio(dom.direccion)) || (t && t !== limpio(dom.telefono)))
}
