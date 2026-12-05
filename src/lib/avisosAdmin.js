// Avisos de «nueva solicitud de registro» en el celular del administrador de la plataforma. Archivo .js aparte (Fast Refresh).
import { supabase } from './supabase'

const LLAVE = import.meta.env.VITE_VAPID_PUBLICA || ''
const CLAVE = 'matriz-avisos-admin'
const aBytes = (b64) => {
  const p = '='.repeat((4 - (b64.length % 4)) % 4)
  const s = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...s].map((c) => c.charCodeAt(0)))
}
const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

/** 'activo' | 'inactivo' | 'bloqueado' | 'ios_instalar' | 'no_soportado' | 'sin_llave' */
export async function estadoAvisosAdmin() {
  if (!LLAVE) return 'sin_llave'
  if (esIOS() && !instalada()) return 'ios_instalar'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'no_soportado'
  if (Notification.permission === 'denied') return 'bloqueado'
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (!sub || Notification.permission !== 'granted') return 'inactivo'
    return localStorage.getItem(CLAVE) === sub.endpoint ? 'activo' : 'inactivo'
  } catch { return 'no_soportado' }
}

export async function activarAvisosAdmin() {
  const permiso = await Notification.requestPermission()
  if (permiso !== 'granted') throw new Error('No diste permiso para los avisos')
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(LLAVE) })
  const j = sub.toJSON()
  const { error } = await supabase.rpc('guardar_suscripcion_admin', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth })
  if (error) throw new Error(/could not find the function|schema cache/i.test(error.message) ? 'Falta ejecutar el SQL 66 en Supabase' : error.message)
  try { localStorage.setItem(CLAVE, j.endpoint) } catch { /* sin almacenamiento */ }
}

export async function desactivarAvisosAdmin() {
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  try { localStorage.removeItem(CLAVE) } catch { /* sin almacenamiento */ }
  if (!sub) return
  await supabase.rpc('borrar_suscripcion_admin', { p_endpoint: sub.endpoint })
}

/** Lo llama el registro al enviar la solicitud: le avisa al administrador. Nunca estorba ni muestra errores. */
export function avisarNuevaSolicitud(id) {
  if (!id) return
  try { fetch('/api/avisar-solicitud', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }), keepalive: true }).catch(() => {}) } catch { /* sin red */ }
}
