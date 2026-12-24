// Secciones de la portada que dependen de contenido: videos tutoriales (YouTube) y testimonios.
import { useState } from 'react'
import { VIDEOS, TESTIMONIOS, CANAL_YOUTUBE } from '../lib/contenidoPortada'

function Video({ v, indice }) {
  const [ver, setVer] = useState(false)
  const hay = Boolean(v.id)
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-black/5 bg-white shadow-sm">
      <div className="relative aspect-video w-full bg-negro">
        {hay && ver ? (
          <iframe title={v.titulo} className="absolute inset-0 h-full w-full" allow="encrypted-media; picture-in-picture" allowFullScreen loading="lazy"
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}?autoplay=1&rel=0&modestbranding=1`} />
        ) : (
          <button type="button" disabled={!hay} onClick={() => setVer(true)} aria-label={hay ? `Ver video: ${v.titulo}` : `${v.titulo} (muy pronto)`}
            className="group absolute inset-0 flex items-center justify-center disabled:cursor-default">
            {hay ? <img src={`https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-80" />
              : <span className="absolute inset-0 bg-gradient-to-br from-negro via-marca-claro to-negro" />}
            <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-champagne text-2xl text-negro shadow-lg transition group-active:scale-95" aria-hidden="true">{hay ? '▶' : indice + 1}</span>
          </button>
        )}
        {hay && !ver && v.duracion && <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/70 px-3 py-0.5 text-sm font-semibold text-white">{v.duracion}</span>}
      </div>
      <div className="p-3">
        <h3 className="break-words text-lg font-bold leading-tight">{v.titulo}</h3>
        <p className="mt-1 break-words text-base leading-snug text-tinta/70">{v.descripcion}</p>
        {!hay && <span className="mt-2 inline-block rounded-full bg-champagne/30 px-3 py-0.5 text-sm font-semibold text-oro-oscuro">Muy pronto</span>}
      </div>
    </div>
  )
}

export function Tutoriales() {
  if (VIDEOS.length === 0) return null
  return (
    <>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 165px), 1fr))' }}>
        {VIDEOS.map((v, i) => <Video key={v.titulo} v={v} indice={i} />)}
      </div>
      {CANAL_YOUTUBE && <a href={CANAL_YOUTUBE} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex min-h-[56px] items-center justify-center rounded-2xl bg-negro px-6 text-lg font-semibold text-white">Ver todos en nuestro canal de YouTube</a>}
    </>
  )
}

export const hayTestimonios = () => TESTIMONIOS.length > 0

export function Testimonios() {
  return (
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
      {TESTIMONIOS.map((t) => (
        <figure key={t.nombre + t.negocio} className="flex flex-col justify-between rounded-3xl border-2 border-champagne/40 bg-white p-5 shadow-sm">
          <blockquote className="break-words text-lg leading-snug"><span className="mr-1 text-3xl font-bold leading-none text-champagne" aria-hidden="true">“</span>{t.frase}</blockquote>
          <figcaption className="mt-4 grid grid-cols-[auto_1fr] items-center gap-3">
            {t.foto ? <img src={t.foto} alt="" loading="lazy" className="h-12 w-12 rounded-full object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-full bg-negro text-xl font-bold text-champagne" aria-hidden="true">{t.nombre.slice(0, 1)}</span>}
            <span className="min-w-0">
              <span className="block break-words text-base font-bold leading-tight">{t.nombre}</span>
              <span className="block break-words text-base leading-snug text-tinta/60">{t.negocio}{t.ciudad ? ` · ${t.ciudad}` : ''}</span>
              {t.enlace && <a href={t.enlace} className="text-base font-semibold text-principal underline">Ver su tienda</a>}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  )
}
