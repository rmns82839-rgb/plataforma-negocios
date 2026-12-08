// Centro de control del administrador de la plataforma (/admin): campanita, ventana de aviso, sonido y resumen. Se deja abierto.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useSesion } from '../lib/sesion'
import { ir } from '../lib/ruta'
import { Btn, Aviso } from '../tienda/ui'
import MarcaMatriz from '../tienda/MarcaMatriz'
import Login from './Login'
import { Cargando } from './Piezas'
import AvisosAdmin from './AvisosAdmin'
import {
  TIPOS_AVISO, cargarAvisos, marcarAvisos, avisosNuevos, hace,
  desbloquearSonido, sonidoListo, sonarAviso, vibrarAviso, pantallaSoportada, pedirPantalla, ponerInsignia,
} from '../lib/centroAdmin'

const CADA_MS = 12000
const guardado = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v) } catch { return null } }

function Dato({ n, t }) {
  return (
    <div className="grid min-h-[84px] content-center rounded-2xl bg-white p-3 text-center shadow-sm">
      <p className="text-3xl font-bold leading-none">{n ?? '–'}</p>
      <p className="mt-1 text-base leading-tight text-tinta/70">{t}</p>
    </div>
  )
}

function FilaAviso({ a, ahora, onClick }) {
  const t = TIPOS_AVISO[a.tipo] || { icono: '🔔', nombre: 'Aviso' }
  const nuevo = !a.leido_en
  return (
    <button type="button" onClick={onClick}
      className={`grid w-full grid-cols-[2.25rem_1fr] gap-3 rounded-2xl p-3 text-left ${nuevo ? 'bg-principal/10 ring-2 ring-principal/30' : 'bg-white shadow-sm'}`}>
      <span className="text-2xl leading-none" aria-hidden="true">{t.icono}</span>
      <span className="min-w-0">
        <span className="block break-words text-base font-bold leading-tight">{a.titulo.replace(/^\p{Extended_Pictographic}\s*/u, '')}</span>
        {a.detalle && <span className="mt-0.5 block break-words text-base leading-snug text-tinta/70">{a.detalle}</span>}
        <span className="mt-1 block text-sm text-tinta/60">{t.nombre} · {hace(a.creado_en, ahora)}{nuevo ? ' · sin leer' : ''}</span>
      </span>
    </button>
  )
}

export default function CentroAdmin() {
  const sesion = useSesion()
  const [admin, setAdmin] = useState(null)             // null cargando · true · false
  const [avisos, setAvisos] = useState([])
  const [sinLeer, setSinLeer] = useState(0)
  const [resumen, setResumen] = useState(null)
  const [error, setError] = useState('')
  const [ultima, setUltima] = useState(null)
  const [ahora, setAhora] = useState(Date.now())
  const [campana, setCampana] = useState(false)
  const [cola, setCola] = useState([])                 // avisos esperando su ventana
  const [sonido, setSonido] = useState(false)
  const [pantalla, setPantalla] = useState(() => guardado('matriz-admin-pantalla') === '1')
  const conocidos = useRef(null)                       // null hasta la primera carga
  const candado = useRef(null)

  // Se instala como app aparte («Matriz Admin») y vuelve al manifiesto normal al salir
  useEffect(() => {
    const m = document.head.querySelector('link[rel="manifest"]'); const antes = m?.href
    if (m) m.href = '/manifest-admin.webmanifest'
    return () => { const x = document.head.querySelector('link[rel="manifest"]'); if (x) x.href = antes || '/manifest-matriz.webmanifest' }
  }, [])

  useEffect(() => {
    if (!sesion || !supabase) return
    supabase.rpc('soy_administrador_plataforma').then(({ data }) => setAdmin(data === true), () => setAdmin(false))
  }, [sesion?.user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const refrescar = useCallback(async () => {
    try {
      const { sinLeer: n, avisos: lista } = await cargarAvisos(40)
      setAvisos(lista); setSinLeer(n); setError(''); setUltima(Date.now())
      if (conocidos.current === null) {
        conocidos.current = new Set(lista.map((a) => a.id))
        const pendientes = lista.filter((a) => !a.leido_en && a.tipo === 'solicitud').reverse()      // al abrir: las solicitudes sin revisar
        if (pendientes.length) setCola(pendientes)
      } else {
        const nuevos = avisosNuevos(conocidos.current, lista)
        if (nuevos.length) {
          nuevos.forEach((a) => conocidos.current.add(a.id))
          setCola((c) => [...c, ...nuevos.filter((a) => a.tipo !== 'usuario')])      // las cuentas nuevas suenan pero no abren ventana
          sonarAviso(); vibrarAviso()
        }
      }
    } catch (e) { setError(e.message || 'Sin conexión') }
  }, [])

  const cargarResumen = useCallback(() => {
    supabase.rpc('resumen_plataforma').then(({ data }) => { if (data && typeof data === 'object') setResumen(data) }, () => {})
  }, [])

  useEffect(() => {
    if (admin !== true) return
    refrescar(); cargarResumen()
    const a = setInterval(() => { refrescar(); setAhora(Date.now()) }, CADA_MS)
    const r = setInterval(cargarResumen, 60000)
    const volver = () => { if (document.visibilityState === 'visible') { refrescar(); cargarResumen() } }
    document.addEventListener('visibilitychange', volver); window.addEventListener('online', volver); window.addEventListener('focus', volver)
    return () => { clearInterval(a); clearInterval(r); document.removeEventListener('visibilitychange', volver); window.removeEventListener('online', volver); window.removeEventListener('focus', volver) }
  }, [admin, refrescar, cargarResumen])

  // El primer toque en la pantalla activa el sonido (el navegador no deja sonar antes)
  useEffect(() => {
    const abrir = () => { desbloquearSonido(); setSonido(sonidoListo()) }
    window.addEventListener('pointerdown', abrir, { once: true })
    return () => window.removeEventListener('pointerdown', abrir)
  }, [])

  useEffect(() => { document.title = sinLeer > 0 ? `(${sinLeer}) Matriz · Centro de control` : 'Matriz · Centro de control'; ponerInsignia(sinLeer) }, [sinLeer])
  useEffect(() => () => { document.title = 'Matriz'; ponerInsignia(0) }, [])

  // Pantalla encendida
  useEffect(() => {
    if (!pantalla || !pantallaSoportada()) return
    let vivo = true
    const tomar = async () => { const l = await pedirPantalla(); if (!vivo) { l?.release?.(); return } candado.current = l }
    tomar()
    const v = () => { if (document.visibilityState === 'visible') tomar() }
    document.addEventListener('visibilitychange', v)
    return () => { vivo = false; document.removeEventListener('visibilitychange', v); candado.current?.release?.(); candado.current = null }
  }, [pantalla])

  const ventana = cola[0]
  async function leer(ids) { try { await marcarAvisos(ids); await refrescar() } catch (e) { setError(e.message) } }
  function abrir(a) {
    leer([a.id])
    if (a.tipo === 'solicitud') ir('/solicitudes')
    else { const n = resumen?.ultimos?.find((x) => x.id === a.ref_id); if (n) ir(`/t/${n.slug}/panel`) }
  }
  function cerrarVentana(revisar) {
    const a = cola[0]; setCola((c) => c.slice(1))
    if (revisar && a) abrir(a); else if (a) leer([a.id])
  }

  if (sesion === undefined) return <Cargando />
  if (!sesion) return <Login />
  if (admin === null) return <Cargando />
  if (admin === false) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-10 text-lg">
        <MarcaMatriz tamano={56} />
        <Aviso tipo="error">Esta pantalla es solo para el administrador de la plataforma.</Aviso>
        <Btn onClick={() => ir('/')}>Volver al inicio</Btn>
      </main>
    )
  }

  const vivo = ultima && ahora - ultima < CADA_MS * 3 && !error
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-10 text-lg">
      <header className="sticky top-0 z-30 -mx-4 mb-5 flex items-center justify-between gap-3 border-b border-black/10 bg-[#F7F4EC]/95 px-4 py-3 backdrop-blur">
        <div className="min-w-0">
          <MarcaMatriz tamano={36} />
          <p className="mt-1 flex items-center gap-2 text-sm leading-tight text-tinta/70">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${vivo ? 'bg-green-600' : 'bg-red-600'}`} aria-hidden="true" />
            {vivo ? `En vivo · actualizado ${hace(ultima, ahora)}` : 'Sin conexión, reintentando…'}
          </p>
        </div>
        <button type="button" onClick={() => setCampana((v) => !v)} aria-label={`Avisos, ${sinLeer} sin leer`} aria-expanded={campana}
          className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-negro text-2xl text-champagne">
          <span aria-hidden="true">🔔</span>
          {sinLeer > 0 && <span className="absolute -right-1 -top-1 grid min-h-[1.5rem] min-w-[1.5rem] place-items-center rounded-full bg-red-600 px-1 text-sm font-bold text-white">{sinLeer > 99 ? '99+' : sinLeer}</span>}
        </button>
      </header>

      {campana && (
        <section className="mb-5 space-y-2 rounded-2xl border-2 border-black/10 bg-white p-3 shadow-lg" aria-label="Avisos recientes">
          <div className="grid grid-cols-[1fr_auto] items-center gap-3">
            <h2 className="text-xl font-bold leading-tight">Avisos</h2>
            <button type="button" disabled={sinLeer === 0} onClick={() => leer(null)} className="min-h-11 rounded-xl px-3 text-base font-semibold text-principal disabled:opacity-40">Marcar todo como leído</button>
          </div>
          {avisos.length === 0 && <p className="py-4 text-center text-tinta/60">Todavía no hay avisos.</p>}
          {avisos.slice(0, 8).map((a) => <FilaAviso key={a.id} a={a} ahora={ahora} onClick={() => { setCampana(false); abrir(a) }} />)}
        </section>
      )}

      {error && <div className="mb-4"><Aviso tipo="error">{error}</Aviso></div>}

      <section className="mb-5 grid grid-cols-3 gap-2" aria-label="Resumen">
        <Dato n={resumen?.negocios} t="Negocios" />
        <Dato n={resumen?.publicados} t="Publicados" />
        <Dato n={resumen?.solicitudes_pendientes} t="Por revisar" />
      </section>
      {resumen?.promo && (
        <p className="mb-5 rounded-2xl bg-white p-3 text-center text-base leading-snug shadow-sm">
          🎁 Cupos de lanzamiento: <b>{resumen.promo.usados} de {resumen.promo.cupos}</b> usados{resumen.promo.activa ? '' : ' (oferta apagada)'}
        </p>
      )}
      <div className="mb-5"><Btn onClick={() => ir('/solicitudes')}>Solicitudes de negocios{resumen?.solicitudes_pendientes > 0 ? ` (${resumen.solicitudes_pendientes} por revisar)` : ''}</Btn></div>

      <AvisosAdmin />

      <section className="mb-5 space-y-3 rounded-2xl border-2 border-black/5 bg-white p-4">
        <h2 className="break-words text-xl font-bold leading-tight">Para dejarlo abierto</h2>
        <p className="text-base leading-snug text-tinta/70">
          {sonido ? '🔊 El sonido de avisos está activo.' : '🔇 Toca cualquier parte de la pantalla una vez para activar el sonido de los avisos.'}
        </p>
        {pantallaSoportada() && (
          <label className="grid min-h-12 cursor-pointer grid-cols-[1fr_auto] items-center gap-3 text-base font-semibold leading-tight">
            Mantener la pantalla encendida
            <input type="checkbox" checked={pantalla} className="h-7 w-7"
              onChange={(e) => { setPantalla(e.target.checked); guardado('matriz-admin-pantalla', e.target.checked ? '1' : '0') }} />
          </label>
        )}
        <p className="text-base leading-snug text-tinta/60">Instálala como app («Agregar a pantalla de inicio» o «Instalar app»): se abre aparte, como «Matriz Admin», y la campanita te muestra los avisos con el número.</p>
      </section>

      <section className="space-y-2" aria-label="Lo último que pasó">
        <h2 className="text-2xl font-bold leading-tight">Lo último que pasó</h2>
        {avisos.length === 0 && !error && <p className="py-6 text-center text-tinta/60">Cuando alguien pida registrar su negocio, o entre una tienda o una cuenta nueva, lo verás aquí al instante.</p>}
        {avisos.map((a) => <FilaAviso key={a.id} a={a} ahora={ahora} onClick={() => abrir(a)} />)}
      </section>

      {ventana && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="titulo-aviso">
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 text-center shadow-2xl">
            <div className="relative mx-auto h-20 w-20" aria-hidden="true">
              <img src="/isotipo-oro.png" alt="" className="h-20 w-20 object-contain" />
              <span className="absolute -bottom-2 -right-3 text-3xl leading-none">{TIPOS_AVISO[ventana.tipo]?.icono || '🔔'}</span>
            </div>
            <h2 id="titulo-aviso" className="break-words text-2xl font-bold leading-tight">{ventana.titulo.replace(/^\p{Extended_Pictographic}\s*/u, '')}</h2>
            {ventana.detalle && <p className="break-words text-lg leading-snug text-tinta/70">{ventana.detalle}</p>}
            <p className="text-sm text-tinta/60">{hace(ventana.creado_en, ahora)}{cola.length > 1 ? ` · quedan ${cola.length - 1} más` : ''}</p>
            <div className="grid gap-2">
              <Btn onClick={() => cerrarVentana(true)}>{ventana.tipo === 'solicitud' ? 'Revisar solicitud' : 'Ver'}</Btn>
              <Btn variante="suave" onClick={() => cerrarVentana(false)}>Marcar como leído</Btn>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
