// Modo oscuro del panel (Caja y Fiados): lo enciende cada persona en su propio celular. Por defecto está apagado.
import { useSyncExternalStore } from 'react'

const CLAVE = 'matriz:panel-oscuro'
const EVENTO = 'matriz:panel-oscuro-cambio'
const leer = () => { try { return localStorage.getItem(CLAVE) === '1' } catch { return false } }

export function fijarPanelOscuro(v) {
  try { localStorage.setItem(CLAVE, v ? '1' : '0') } catch { /* sin almacenamiento */ }
  window.dispatchEvent(new Event(EVENTO))
}
const suscribir = (f) => { window.addEventListener(EVENTO, f); window.addEventListener('storage', f); return () => { window.removeEventListener(EVENTO, f); window.removeEventListener('storage', f) } }
export const usePanelOscuro = () => useSyncExternalStore(suscribir, leer, () => false)
