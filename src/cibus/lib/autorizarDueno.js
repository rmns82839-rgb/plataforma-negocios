// Acciones que solo puede hacer el dueño (reversar, anular, deshacer, dar descuentos): la app pide su usuario y su contraseña.
// La contraseña se comprueba con una sesión aparte, que no toca la de quien está en la Caja. La base de datos también
// exige que quien ejecuta sea el dueño DE ESTE NEGOCIO, así que no basta con saltarse la pantalla.
import { createClient } from '@supabase/supabase-js'
import { supabase, negocioActual } from './supabase'
import { supabase as plataforma } from '../../lib/supabase'
import { dbDe } from '../../lib/negocioDb'
import { practicaActiva } from './practica'

const env = import.meta.env || {}
const URL = (env.VITE_SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '')
const ANON = (env.VITE_SUPABASE_ANON_KEY || '').trim()

let escuchar = null
export const registrarPedirDueno = (fn) => {
  escuchar = fn
  return () => { if (escuchar === fn) escuchar = null }
}

/** @param op { titulo, texto?, si?: 'Autorizar' } → Promise<{ cliente, cerrar } | null>  (null = canceló).
 *  Con `cliente.rpc(...)` se ejecuta la acción como dueño (el negocio se agrega solo); al terminar se llama `cerrar()`. */
export const pedirDueno = (op) => new Promise((resolver) => {
  if (practicaActiva()) return resolver({ cliente: supabase, cerrar: async () => {} })      // en modo práctica todo se simula
  if (!escuchar) return resolver(null)
  escuchar({ ...op, resolver })
})

/** Comprueba usuario y contraseña. Devuelve { cliente, cerrar } o lanza un Error con el motivo. */
export async function verificarDueno(correo, clave) {
  const negocio = negocioActual()
  if (!negocio) throw new Error('No hay un negocio abierto')
  const aparte = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sb-autorizar-dueno' },
  })
  const cerrar = async () => { try { await aparte.auth.signOut({ scope: 'local' }) } catch { /* nada */ } }
  const { data, error } = await aparte.auth.signInWithPassword({ email: String(correo).trim(), password: clave })
  if (error) throw new Error('Usuario o contraseña incorrectos')
  const r = await aparte.rpc('es_dueno', { p_negocio_id: negocio })
  if (r.data === true) return { cliente: dbDe(negocio, aparte), cerrar }

  // Si la cuenta del dueño tiene verificación en dos pasos, esta sesión aparte no alcanza. Si es el mismo dueño
  // quien está usando la app, su sesión ya cumple y la contraseña quedó comprobada.
  await cerrar()
  const yo = await plataforma.rpc('es_dueno', { p_negocio_id: negocio })
  const { data: u } = await plataforma.auth.getUser()
  if (yo.data === true && u?.user?.id && u.user.id === data?.user?.id) return { cliente: supabase, cerrar: async () => {} }
  throw new Error('Ese usuario no es el dueño de este negocio')
}

/** ¿La sesión actual es la del dueño de este negocio? (para sugerir su correo en la ventana) */
export async function correoDelDuenoActual() {
  try {
    const negocio = negocioActual()
    if (!negocio) return ''
    const yo = await plataforma.rpc('es_dueno', { p_negocio_id: negocio })
    if (yo.data !== true) return ''
    const { data } = await plataforma.auth.getUser()
    return data?.user?.email ?? ''
  } catch { return '' }
}
