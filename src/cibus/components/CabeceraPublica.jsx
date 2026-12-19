// Franja de arriba de los catálogos públicos: el logo y el nombre de LA TIENDA (no el de Matriz), con su color y si está abierta.
// El botón "Descargar app" aparece solo si el navegador permite instalarla.
import Marca from './Marca'
import InstalarApp from './InstalarApp'
import LogoTienda from './LogoTienda'
import { useNegocioPublico } from '../lib/useNegocioPublico'
import { textoEstado } from '../../lib/horario'

// Fotos de fondo (portada automática): posición, tamaño y giro de cada tarjeta. Las 4 primeras van a la izquierda y las 4 siguientes a la derecha.
const TARJETAS = [
  'left-[2%] top-[8%] w-[17%] max-w-[170px] -rotate-6', 'left-[15%] bottom-[6%] w-[14%] max-w-[140px] rotate-6 hidden sm:block',
  'left-[-3%] bottom-[4%] w-[16%] max-w-[160px] rotate-3 sm:left-[4%]', 'left-[22%] top-[4%] w-[13%] max-w-[130px] rotate-[8deg] hidden lg:block',
  'right-[2%] top-[8%] w-[17%] max-w-[170px] rotate-6', 'right-[15%] bottom-[6%] w-[14%] max-w-[140px] -rotate-6 hidden sm:block',
  'right-[-3%] bottom-[4%] w-[16%] max-w-[160px] -rotate-3 sm:right-[4%]', 'right-[22%] top-[4%] w-[13%] max-w-[130px] -rotate-[8deg] hidden lg:block',
]
const intercalar = (f) => [f[0], f[2], f[4], f[6], f[1], f[3], f[5], f[7]].filter(Boolean)

export default function CabeceraPublica({ subtitulo, tema = 'ropa', fotos = [] }) {
  const fondo = tema === 'tienda' && fotos.length >= 4 ? intercalar(fotos.slice(0, 8)) : []
  const tienda = tema === 'tienda'
  const n = useNegocioPublico()
  const estado = textoEstado(n?.estado_horario)
  return (
    <header className={`${tienda ? 'bg-gradient-to-b from-cibus-profundo to-cibus-oscuro' : 'bg-negro'} px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 lg:pt-5 lg:pb-5 text-center space-y-2 relative overflow-hidden`}>
      {fondo.length > 0 && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {fondo.map((src, i) => (
            <div key={src} className={`absolute aspect-square rounded-2xl bg-white p-1.5 shadow-xl shadow-black/40 opacity-90 ${TARJETAS[i]}`}>
              <img src={src} alt="" loading="lazy" className="h-full w-full rounded-xl object-contain" />
            </div>
          ))}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(8,20,45,0.92)_0%,rgba(8,20,45,0.78)_32%,rgba(8,20,45,0)_68%)]" />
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
