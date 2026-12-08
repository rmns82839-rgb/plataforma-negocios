// Piezas puras del centro de control (sin base de datos): textos y comparaciones. Archivo .js aparte (Fast Refresh).
export const TIPOS_AVISO = {
  solicitud: { icono: '📩', nombre: 'Solicitud' },
  tienda: { icono: '🏪', nombre: 'Tienda nueva' },
  publicada: { icono: '🚀', nombre: 'Tienda publicada' },
  usuario: { icono: '👤', nombre: 'Cuenta nueva' },
}

/** De la lista nueva, los avisos que antes no se conocían (más viejo primero). */
export function avisosNuevos(conocidos, avisos) {
  return avisos.filter((a) => !conocidos.has(a.id)).sort((a, b) => new Date(a.creado_en) - new Date(b.creado_en))
}

export function hace(iso, ahora = Date.now()) {
  const s = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'ahora mismo'
  const m = Math.round(s / 60); if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60); if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24); return `hace ${d} ${d === 1 ? 'día' : 'días'}`
}

