// Contenido editable de la portada (sin tocar el diseño). Archivo .js aparte por el Fast Refresh de Vite.
// Regla de la casa: aquí solo va lo REAL, con permiso de quien habla. Mientras una lista esté vacía, su sección no se muestra.

// Testimonios: { nombre, negocio, ciudad, frase, foto (opcional, ruta o URL https), enlace (opcional, /kyrios) }
export const TESTIMONIOS = [
  // { nombre: 'María Elena Montes', negocio: 'Kyrios Accesorios', ciudad: 'Barranquilla', frase: 'Escribe aquí lo que ella te diga, con sus palabras.', enlace: '/kyrios' },
]

// Videos del canal de YouTube de Matriz: pega solo el id del video (lo que va después de v= en el enlace). Sin id = «muy pronto».
export const VIDEOS = [
  { titulo: 'Regístrate en 2 minutos', descripcion: 'Cómo pedir tu tienda, paso a paso.', id: '', duracion: '2 min' },
  { titulo: 'Sube tus productos', descripcion: 'Con foto, precio y categoría. También en lote.', id: '', duracion: '3 min' },
  { titulo: 'Haz tu primera venta', descripcion: 'Del pedido por WhatsApp al pago confirmado.', id: '', duracion: '3 min' },
  { titulo: 'Comparte tu tienda', descripcion: 'Enlace corto, código QR y cartel para el mostrador.', id: '', duracion: '2 min' },
]
export const CANAL_YOUTUBE = ''   // por ejemplo https://www.youtube.com/@matrizcolombia  (vacío = no se muestra el botón)

// Videos de ayuda dentro del panel (botón «Ver cómo» de cada paso). Sin id = el botón no aparece.
export const AYUDA_PASOS = {
  datos: '', logo: '', productos: '', fotos: '', publicar: '', compartir: '', venta: '',
}
