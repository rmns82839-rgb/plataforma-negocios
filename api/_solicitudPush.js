// Aviso al administrador cuando entra una solicitud de registro. Lógica pura: la red y el envío push se inyectan, así se prueba sola.
// Nadie de afuera puede disparar avisos a voluntad: la base entrega las suscripciones solo si la solicitud EXISTE, sigue pendiente,
// es de hace menos de 10 minutos y todavía no se avisó. Cada solicitud avisa una sola vez.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Texto del aviso. */
export function cargaSolicitud(r) {
  const ciudad = r.ciudad ? ` · ${r.ciudad}` : ''
  return { titulo: '🆕 Nueva solicitud de registro', cuerpo: `${r.nombre_negocio}${ciudad}`, url: '/solicitudes', tag: 'solicitud-nueva' }
}

export async function avisarSolicitud({ cuerpo, base, servicio, vapid }, f = fetch, enviar) {
  const fin = (http, c) => ({ http, cuerpo: c })
  if (!base || !servicio) return fin(503, { error: 'Falta SUPABASE_SERVICE_ROLE_KEY en Vercel' })
  if (!vapid?.pub || !vapid?.priv) return fin(503, { error: 'Faltan las llaves VAPID en Vercel' })
  const id = String(cuerpo?.id || '')
  if (!UUID.test(id)) return fin(400, { error: 'Solicitud no válida' })

  const rpc = (nombre, args) => f(`${base}/rest/v1/rpc/${nombre}`, {
    method: 'POST', headers: { apikey: servicio, Authorization: `Bearer ${servicio}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  })
  const r = await rpc('reclamar_aviso_solicitud', { p_id: id }).catch(() => null)
  if (!r || !r.ok) return fin(502, { error: 'No se pudo consultar la solicitud' })
  const info = await r.json().catch(() => null)
  if (!info) return fin(200, { ok: true, avisados: 0 })          // no existe, ya se avisó o es vieja

  const carga = JSON.stringify(cargaSolicitud(info))
  const muertas = []
  let avisados = 0
  await Promise.all((info.suscripciones || []).map(async (s) => {
    try {
      await enviar({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, carga, { TTL: 60 * 60 * 12, urgency: 'high' })
      avisados++
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) muertas.push(s.endpoint)
    }
  }))
  if (muertas.length) await rpc('retirar_suscripciones_admin', { p_endpoints: muertas }).catch(() => {})
  return fin(200, { ok: true, avisados })
}
