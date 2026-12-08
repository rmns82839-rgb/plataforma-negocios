// Centro de control del administrador: avisos (campanita), sonido y pantalla encendida. Archivo .js aparte (Fast Refresh).
import { supabase } from './supabase'
export { TIPOS_AVISO, avisosNuevos, hace } from './avisosTexto.js'

export async function cargarAvisos(limite = 40) {
  const { data, error } = await supabase.rpc('listar_avisos_admin', { p_limite: limite })
  if (error) throw new Error(/could not find the function|schema cache/i.test(error.message) ? 'Falta ejecutar el SQL 68 en Supabase' : error.message)
  return { sinLeer: Number(data?.sin_leer) || 0, avisos: Array.isArray(data?.avisos) ? data.avisos : [] }
}

export async function marcarAvisos(ids = null) {
  const { error } = await supabase.rpc('marcar_avisos_admin', { p_ids: ids && ids.length ? ids : null })
  if (error) throw new Error(error.message)
}

// ---------- Sonido: el navegador solo lo permite después de un toque, por eso se «desbloquea» con el primero ----------
let ctx = null
export function desbloquearSonido() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return false
    if (!ctx) ctx = new AC()
    if (ctx.state === 'suspended') ctx.resume()
    return ctx.state !== 'closed'
  } catch { return false }
}
export function sonidoListo() { return !!ctx && ctx.state === 'running' }
/** Dos notas suaves («din-don»). */
export function sonarAviso() {
  try {
    if (!ctx || ctx.state !== 'running') return false
    const t0 = ctx.currentTime
    for (const [f, ini] of [[880, 0], [1175, 0.18]]) {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t0 + ini); g.gain.exponentialRampToValueAtTime(0.25, t0 + ini + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + ini + 0.5)
      o.connect(g); g.connect(ctx.destination); o.start(t0 + ini); o.stop(t0 + ini + 0.55)
    }
    return true
  } catch { return false }
}
export function vibrarAviso() { try { navigator.vibrate?.([200, 100, 200]) } catch { /* sin vibración */ } }

// ---------- Pantalla encendida (para dejar el celular o el computador mostrando el centro) ----------
export const pantallaSoportada = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator
export async function pedirPantalla() {
  try { return await navigator.wakeLock.request('screen') } catch { return null }
}

export function ponerInsignia(n) {
  try { if (n > 0) navigator.setAppBadge?.(n); else navigator.clearAppBadge?.() } catch { /* sin insignia */ }
}
