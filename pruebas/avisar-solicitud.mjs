// Pruebas de /api/avisar-solicitud (sin red: Supabase y push simulados)
import assert from 'node:assert/strict'
import { avisarSolicitud, cargaSolicitud } from '../api/_solicitudPush.js'
const t = async (n, f) => { try { await f(); console.log('✓', n) } catch (e) { console.log('✗', n, '→', e.message); process.exitCode = 1 } }
const base = 'https://x.supabase.co', vapid = { pub: 'pub', priv: 'priv' }
const ID = '3f2b8c1e-5a4d-4e8f-9b7a-1c2d3e4f5a6b'
const INFO = { nombre_negocio: 'Abarrotes La 8', ciudad: 'Barranquilla', suscripciones: [{ endpoint: 'https://a', p256dh: 'p', auth: 'a' }, { endpoint: 'https://muerta', p256dh: 'p', auth: 'a' }] }
const sim = (info = INFO, ok = true) => { const llamadas = []; return { llamadas, f: async (url, init) => { llamadas.push({ n: url.split('/').pop(), c: JSON.parse(init.body), a: init.headers.Authorization }); return { ok, status: ok ? 200 : 500, json: async () => info } } } }
const b = { cuerpo: { id: ID }, base, servicio: 'srv', vapid }

await t('texto del aviso', () => { const c = cargaSolicitud(INFO); assert.equal(c.titulo, '🆕 Nueva solicitud de registro'); assert.equal(c.cuerpo, 'Abarrotes La 8 · Barranquilla'); assert.equal(c.url, '/solicitudes') })
await t('solicitud real: avisa a cada aparato y usa la llave de servicio', async () => {
  const s = sim(); const env = []
  const r = await avisarSolicitud(b, s.f, async (sub, c) => { env.push(JSON.parse(c)) })
  assert.equal(r.http, 200); assert.equal(r.cuerpo.avisados, 2); assert.equal(s.llamadas[0].n, 'reclamar_aviso_solicitud'); assert.equal(s.llamadas[0].c.p_id, ID); assert.equal(s.llamadas[0].a, 'Bearer srv')
})
await t('ya avisada / inexistente / vieja (la base responde null): no avisa a nadie', async () => {
  let n = 0; const r = await avisarSolicitud(b, sim(null).f, async () => { n++ }); assert.equal(r.http, 200); assert.equal(r.cuerpo.avisados, 0); assert.equal(n, 0)
})
await t('id que no es un uuid: 400 y ni siquiera consulta la base', async () => {
  const s = sim(); const r = await avisarSolicitud({ ...b, cuerpo: { id: "x'; drop table" } }, s.f, async () => {}); assert.equal(r.http, 400); assert.equal(s.llamadas.length, 0)
})
await t('sin llaves: 503', async () => { assert.equal((await avisarSolicitud({ ...b, servicio: '' }, sim().f, async () => {})).http, 503); assert.equal((await avisarSolicitud({ ...b, vapid: {} }, sim().f, async () => {})).http, 503) })
await t('aparato muerto (410) se retira y los demás siguen', async () => {
  const s = sim(); const r = await avisarSolicitud(b, s.f, async (sub) => { if (sub.endpoint === 'https://muerta') { const e = new Error('gone'); e.statusCode = 410; throw e } })
  assert.equal(r.cuerpo.avisados, 1); const ret = s.llamadas.find((x) => x.n === 'retirar_suscripciones_admin'); assert.deepEqual(ret.c.p_endpoints, ['https://muerta'])
})
await t('la base caída da 502', async () => { assert.equal((await avisarSolicitud(b, sim(INFO, false).f, async () => {})).http, 502) })
