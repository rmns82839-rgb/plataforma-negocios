// Crear productos a partir de fotos: ayudas puras (archivo .js aparte por el Fast Refresh de Vite).
export const MAX_FOTOS_TANDA = 40

/** Sugiere un nombre a partir del nombre del archivo; si parece de cámara (IMG_1234, WhatsApp Image…) no sugiere nada. */
export function nombreDesdeArchivo(nombreArchivo) {
  const base = String(nombreArchivo ?? '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!base || base.length < 3) return ''
  if (/^(img|dsc|dscn|pxl|mvimg|photo|foto|image|imagen|whatsapp|screenshot|captura|wa)\b/i.test(base)) return ''
  if (/^[\d\s]+$/.test(base)) return ''
  return base.charAt(0).toUpperCase() + base.slice(1)
}

/** Número a partir de lo que escribe la persona: «12.500», «12 500», «$12500», «12,5» */
export function precioDeTexto(t) {
  const s = String(t ?? '').replace(/[^\d,.]/g, '')
  if (!s) return NaN
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''))     // separadores de miles
  return Number(s.replace(',', '.'))
}

export const estaListo = (it) => it.nombre.trim().length > 0 && Number.isFinite(precioDeTexto(it.precio)) && precioDeTexto(it.precio) > 0

// Pasos de «Tu tienda está al X %». Puro: recibe los datos ya leídos.
export function calcularPasos({ negocio, productos, hayVentas, compartida }) {
  const lista = productos ?? []
  const n = lista.length
  const conFoto = lista.filter(p => (p.imagenes?.length ?? 0) > 0 || p.imagen_url).length
  const conPrecio = lista.filter(p => Number(p.precio_venta) > 0).length
  const publicados = lista.filter(p => p.publicado).length
  return [
    { id: 'datos', titulo: 'Completa los datos de tu negocio', detalle: 'Nombre, WhatsApp y dirección', hecho: Boolean(negocio?.whatsapp && negocio?.direccion), accion: 'negocio' },
    { id: 'logo', titulo: 'Pon tu logo', detalle: 'Así tus clientes te reconocen', hecho: Boolean(negocio?.logo), accion: 'negocio' },
    { id: 'productos', titulo: 'Sube tus primeros 5 productos', detalle: n >= 5 ? `Ya tienes ${n}` : `Llevas ${n} de 5. Con fotos es más rápido`, hecho: n >= 5, accion: 'fotos' },
    { id: 'fotos', titulo: 'Ponles foto y precio', detalle: n ? `${conFoto} con foto · ${conPrecio} con precio de ${n}` : 'Primero sube productos', hecho: n >= 5 && conFoto >= n * 0.8 && conPrecio >= n * 0.8, accion: 'productos' },
    { id: 'publicar', titulo: 'Muéstralos en tu tienda en línea', detalle: publicados ? `${publicados} publicados` : 'Aún ninguno publicado', hecho: publicados >= 1, accion: 'productos' },
    { id: 'compartir', titulo: 'Comparte tu tienda', detalle: 'Copia tu enlace y mándalo por WhatsApp', hecho: Boolean(compartida), accion: 'compartir' },
    { id: 'venta', titulo: 'Haz tu primera venta', detalle: 'En la caja o con un pedido en línea', hecho: Boolean(hayVentas), accion: 'caja' },
  ]
}
export const porcentaje = (pasos) => Math.round((pasos.filter(p => p.hecho).length / pasos.length) * 100)
