// Franja de arriba de los catálogos públicos: el logo y el nombre de LA TIENDA (no el de Matriz), con su color y si está abierta.
// El botón "Descargar app" aparece solo si el navegador permite instalarla.
import Marca from './Marca'
import InstalarApp from './InstalarApp'
import LogoTienda from './LogoTienda'
import { useNegocioPublico } from '../lib/useNegocioPublico'
import { textoEstado } from '../../lib/horario'
import { TEMA_NEO } from '../lib/catalogoOpciones'

// Portada automática: mosaico de fotos de los productos de la tienda, muy desenfocado y oscurecido (fondo de ambiente, estilo premium).
export default function CabeceraPublica({ subtitulo, tema = 'ropa', fotos = [] }) {
  const fondo = tema === 'tienda' && fotos.length >= 4 ? fotos.slice(0, 8) : []
  const tienda = tema === 'tienda'
  const neo = TEMA_NEO && fondo.length > 0
  const n = useNegocioPublico()
  const estado = textoEstado(n?.estado_horario)
  return (
    <header className={`${neo ? 'bg-transparent' : tienda ? 'bg-gradient-to-b from-cibus-profundo to-cibus-oscuro' : 'bg-negro'} px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 lg:pt-5 lg:pb-5 text-center space-y-2 relative overflow-hidden`}>
      {fondo.length > 0 && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden" style={neo ? { WebkitMaskImage: 'linear-gradient(to bottom, #000 62%, transparent)', maskImage: 'linear-gradient(to bottom, #000 62%, transparent)' } : undefined}>
          <div className="absolute -inset-8 grid grid-cols-4 grid-rows-2 blur-2xl saturate-150 brightness-[0.55]">
            {Array.from({ length: 8 }, (_, i) => fondo[i % fondo.length]).map((src, i) => (
              <img key={i} src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
            ))}
          </div>
          <div className="absolute inset-0 bg-cibus-profundo/45" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_28%,rgba(40,100,255,0.30)_0%,rgba(40,100,255,0)_60%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-cibus-profundo/30 to-cibus-profundo/90" />
        </div>
      )}
      {n ? (
        <div className="space-y-2 relative">
          <LogoTienda n={n} tam={150} />
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-champagne leading-tight break-words">{n.nombre}</h1>
          {n.eslogan && <p className="text-sm text-hueso/80 break-words">{n.eslogan}</p>}
        </div>
      ) : (
        <Marca tam="md" eslogan />
      )}
      <p className="text-xs lg:text-sm text-champagne/80 tracking-wide relative">{subtitulo}</p>
      {estado && (
        <p className="flex justify-center relative">
          <span className={`inline-flex max-w-full items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold ${estado.abierto ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'}`}>
            <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${estado.abierto ? 'bg-emerald-600' : 'bg-red-600'}`} />
            <span className="break-words text-left">{estado.texto}</span>
          </span>
        </p>
      )}
      {n && (
        <p className="relative flex items-center justify-center gap-2 text-[10px] uppercase tracking-[0.28em] text-champagne/60">
          <img src="/isotipo-oro.png" alt="" className="h-4 w-4 object-contain" /> Catálogo en línea Matriz
        </p>
      )}
      <div className="flex justify-center relative">
        <InstalarApp auto={false} texto="Descargar app" clase="h-9 px-5 rounded-full" icono />
      </div>
    </header>
  )
}
