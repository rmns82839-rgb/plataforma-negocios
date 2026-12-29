// «Tu tienda está al X %»: lista de pasos para dejar la tienda lista, con avance real (se calcula con los datos del negocio).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { enlaceTienda, slugActual } from '../lib/enlaces'
import { calcularPasos, porcentaje } from '../lib/productosDeFotos'
import { AYUDA_PASOS } from '../../lib/contenidoPortada'
import { useCopiado } from '../lib/useCopiado'
import Modal from './Modal'

const guardado = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const guardar = (k, v) => { try { localStorage.setItem(k, v) } catch { /* sin almacenamiento: no pasa nada */ } }

function VideoAyuda({ id, titulo, onCerrar }) {
  return (
    <Modal titulo={titulo} onCerrar={onCerrar}>
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
        <iframe title={titulo} className="absolute inset-0 h-full w-full" allow="encrypted-media; picture-in-picture" allowFullScreen
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1`} />
      </div>
    </Modal>
  )
}

export default function PasosTienda({ onIrA, onIrSub, onFotos }) {
  const slug = slugActual()
  const kOculto = `pasos:oculto:${slug}`, kCompartida = `pasos:compartida:${slug}`
  const [oculto, setOculto] = useState(() => guardado(kOculto) === '1')
  const [compartida, setCompartida] = useState(() => guardado(kCompartida) === '1')
  const [datos, setDatos] = useState(null)
  const [abierto, setAbierto] = useState(false)
  const [video, setVideo] = useState(null)
  const [copiado, copiar] = useCopiado()

  const leer = useCallback(async () => {
    try {
      const [n, p, v] = await Promise.all([
        supabase.from('negocio').select('*').maybeSingle(),
        supabase.from('productos').select('id, precio_venta, imagenes, imagen_url, publicado').eq('activo', true).range(0, 2999),
        supabase.from('ventas').select('id').limit(30),
      ])
      setDatos({ negocio: n.data, productos: p.data ?? [], hayVentas: (v.data?.length ?? 0) > 0, establecida: (v.data?.length ?? 0) >= 30 })
    } catch { setDatos(undefined) }
  }, [])
  useEffect(() => { if (!oculto) leer() }, [oculto, leer])

  const pasos = useMemo(() => datos ? calcularPasos({ ...datos, compartida }) : null, [datos, compartida])
  if (oculto || !pasos || datos?.establecida) return null      // una tienda con 30 o más ventas ya funciona: no necesita la lista de arranque
  const pct = porcentaje(pasos)
  if (pct >= 100) return null
  const siguiente = pasos.find(p => !p.hecho)

  const hacer = (paso) => {
    if (paso.accion === 'negocio') return onIrSub('negocio')
    if (paso.accion === 'fotos') return onFotos()
    if (paso.accion === 'compartir') { copiar(enlaceTienda()); guardar(kCompartida, '1'); setCompartida(true); return }
    return onIrA(paso.accion)
  }

  return (
    <div className="rounded-2xl bg-negro ring-1 ring-champagne/30 p-3 grid gap-3">
      <button onClick={() => setAbierto(a => !a)} className="grid gap-2 text-left" aria-expanded={abierto}>
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-base font-bold leading-tight text-champagne">Tu tienda está al {pct} %</span>
          <span className="text-sm font-semibold text-hueso/70">{copiado === 'ok' ? 'Enlace copiado ✓' : abierto ? 'Ocultar pasos ▲' : 'Ver pasos ▼'}</span>
        </span>
        <span className="block h-2.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span className="block h-full rounded-full bg-champagne transition-all" style={{ width: `${pct}%` }} />
        </span>
        {!abierto && siguiente && <span className="text-sm leading-snug text-hueso/80">Siguiente: {siguiente.titulo}</span>}
      </button>

      {abierto && (
        <>
          <ul className="grid gap-2">
            {pasos.map(p => {
              const video = AYUDA_PASOS[p.id]
              return (
                <li key={p.id} className={`grid grid-cols-[28px_1fr] gap-3 rounded-xl p-2.5 ${p.hecho ? 'bg-white/5' : 'bg-white/10'}`}>
                  <span className={`grid h-7 w-7 place-items-center rounded-full text-sm font-bold ${p.hecho ? 'bg-champagne text-negro' : 'ring-2 ring-champagne/50 text-champagne'}`} aria-hidden="true">{p.hecho ? '✓' : ''}</span>
                  <span className="grid gap-1.5 min-w-0">
                    <span className={`block break-words text-base font-semibold leading-tight ${p.hecho ? 'text-hueso/60 line-through' : 'text-hueso'}`}>{p.titulo}</span>
                    <span className="block break-words text-sm leading-snug text-hueso/60">{p.detalle}</span>
                    {!p.hecho && (
                      <span className={`grid gap-2 ${video ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        <button onClick={() => hacer(p)} className="min-h-10 rounded-lg bg-champagne px-3 text-sm font-bold text-negro active:opacity-90">{p.accion === 'compartir' ? 'Copiar mi enlace' : p.accion === 'fotos' ? 'Subir con fotos' : 'Hacerlo ahora'}</button>
                        {video && <button onClick={() => setVideo({ id: video, titulo: p.titulo })} className="min-h-10 rounded-lg bg-white/10 px-3 text-sm font-semibold text-hueso active:bg-white/20">▶ Ver cómo</button>}
                      </span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
          <button onClick={() => { guardar(kOculto, '1'); setOculto(true) }} className="min-h-10 rounded-lg bg-white/10 text-sm font-medium text-hueso/80 active:bg-white/20">No mostrar más esta lista</button>
        </>
      )}
      {video && <VideoAyuda id={video.id} titulo={video.titulo} onCerrar={() => setVideo(null)} />}
    </div>
  )
}
