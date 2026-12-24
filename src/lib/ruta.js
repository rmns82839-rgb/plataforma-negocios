import { useEffect, useState } from 'react'

// Router mínimo: /  ·  /tiendas (directorio)  ·  /registro (negocio nuevo)  ·  /solicitudes (administrador)  ·  /admin (centro de control del administrador)  ·  /t/{slug} (tienda)  ·  /t/{slug}/mis-pedidos  ·  /t/{slug}/panel  ·  /t/{slug}/pistola (el celular como pistola)  ·  (/n/{slug} sigue funcionando)
export function ir(path) {
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function useRuta() {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const f = () => setPath(window.location.pathname)
    window.addEventListener('popstate', f)
    return () => window.removeEventListener('popstate', f)
  }, [])
  const partes = path.split('/').filter(Boolean)
  if ((partes[0] === 't' || partes[0] === 'n') && partes[1]) {
    if (partes[2] === 'privacidad' || partes[2] === 'terminos') return { vista: 'legal', slug: partes[1].toLowerCase(), legal: partes[2] }
    const v = partes[2] === 'panel' ? 'panel' : partes[2] === 'mis-pedidos' ? 'mis-pedidos' : partes[2] === 'pistola' ? 'pistola' : 'publico'
    return { vista: v, slug: partes[1].toLowerCase() }
  }
  if (partes[0] === 'tiendas') return { vista: 'directorio', slug: null }
  if (partes[0] === 'privacidad' || partes[0] === 'terminos') return { vista: 'info', slug: null, legal: partes[0] }
  if (partes[0] === 'ingreso') return { vista: 'ingreso', slug: null }
  if (partes[0] === 'registro') return { vista: 'registro', slug: null }
  if (partes[0] === 'domiciliarios') return { vista: 'domiciliario', slug: null }
  if (partes[0] === 'repartidores') return { vista: 'repartidores', slug: null }
  if (partes[0] === 'solicitudes') return { vista: 'solicitudes', slug: null }
  if (partes[0] === 'admin') return { vista: 'admin', slug: null }
  // Enlace corto: matriz.com.co/kyrios  (igual que /t/kyrios). Solo una palabra: sin puntos ni palabras reservadas.
  if (partes.length === 1 && /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/i.test(partes[0]) && !RESERVADAS.has(partes[0].toLowerCase())) {
    return { vista: 'publico', slug: partes[0].toLowerCase() }
  }
  return { vista: 'inicio', slug: null }
}

const RESERVADAS = new Set(['t', 'n', 'api', 'assets', 'tiendas', 'privacidad', 'terminos', 'ingreso', 'registro', 'domiciliarios', 'repartidores', 'solicitudes', 'admin', 'guia', 'index', 'inicio', 'login', 'sw', 'manifest', 'favicon', 'robots', 'sitemap', 'iconos', 'demo-admin'])
