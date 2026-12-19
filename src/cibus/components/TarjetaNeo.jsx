// Tarjeta de producto del tema Neo: vidrio oscuro, foto sobre "escenario" claro, precio con degradado y botón neón.
// Anima su entrada al hacerse visible, y reacciona al toque (librería "motion"). Respeta "reducir movimiento".
import { motion, useReducedMotion } from 'motion/react'
import SinFoto from './SinFoto'
import { dinero } from '../lib/formato'

export default function TarjetaNeo({ p, href, onAbrir, oferta, cantidadTxt, unidadTxt = '', ahorroTxt = '', pie, quedan, indice = 0 }) {
  const quieto = useReducedMotion()
  const foto = p.imagenes?.[0]
  return (
    <motion.div
      initial={quieto ? false : { opacity: 0, y: 26, scale: 0.97 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.12, margin: '0px 0px -30px 0px' }}
      transition={{ duration: 0.55, delay: (indice % 2) * 0.08, ease: [0.2, 0.7, 0.2, 1] }}
      whileTap={quieto ? undefined : { scale: 0.975 }}
      whileHover={quieto ? undefined : { y: -4 }}
      className="neo-card flex-1 flex flex-col">
      <a href={href} onClick={(e) => { e.preventDefault(); onAbrir() }} className="group block flex-1">
        <div className="neo-escenario aspect-square">
          {foto
            ? <img src={foto} alt={p.nombre} loading="lazy" className={`absolute inset-0 h-full w-full object-contain p-2 transition duration-500 group-hover:scale-105 ${p.disponible ? '' : 'opacity-50 grayscale'}`} />
            : <SinFoto />}
          {p.categoria && (
            <span className="neo-chip absolute top-2 left-2 max-w-[72%] break-words rounded-2xl px-2.5 py-1 text-[10px] font-semibold uppercase leading-tight tracking-[0.12em]">{p.categoria}</span>
          )}
          {cantidadTxt && (
            <span aria-label={`${cantidadTxt} en tu pedido`} className="pop-cantidad neo-btn absolute bottom-2 left-2 grid h-7 min-w-7 place-items-center rounded-full px-2 text-xs font-bold ring-2 ring-white">{cantidadTxt}</span>
          )}
          {p.disponible && oferta && (
            <span className="neo-oferta absolute top-2 right-2 rounded-full px-2.5 py-1 text-[11px] font-bold">{oferta.etiqueta}</span>
          )}
          {!p.disponible && <span className="absolute bottom-2 right-2 rounded-full bg-slate-900/85 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-200">Agotado</span>}
        </div>
        <div className="space-y-1 px-3.5 pb-2 pt-3">
          <p className="min-h-[2.5rem] text-[13.5px] font-medium leading-snug text-slate-100 break-words">{p.nombre}</p>
          {oferta?.precio != null ? (
            <div>
              <p className="neo-precio text-lg leading-tight">{dinero(oferta.precio)}<span className="text-xs font-medium text-sky-200/60">{unidadTxt}</span></p>
              <p className="text-xs text-slate-400 line-through">{dinero(p.precio_venta)}</p>
              {ahorroTxt && <p className="text-xs font-medium text-emerald-300">{ahorroTxt}</p>}
            </div>
          ) : (
            <p className="neo-precio text-lg leading-tight">{dinero(p.precio_venta)}<span className="text-xs font-medium text-sky-200/60">{unidadTxt}</span></p>
          )}
          {quedan}
        </div>
      </a>
      {pie}
    </motion.div>
  )
}
