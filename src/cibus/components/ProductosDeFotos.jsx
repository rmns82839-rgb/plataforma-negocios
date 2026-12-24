// Crear productos desde fotos: se eligen muchas fotos de una vez, se escribe solo nombre y precio de cada una y se guardan juntas.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { comprimirImagen } from '../lib/imagen'
import { filaProducto } from '../lib/cargaMasiva'
import { MAX_FOTOS_TANDA, nombreDesdeArchivo, precioDeTexto, estaListo } from '../lib/productosDeFotos'
import { claseInput } from '../lib/estilos'
import Modal from './Modal'

export default function ProductosDeFotos({ onCerrar, onGuardado }) {
  const [items, setItems] = useState([])          // { id, vista, blob, nombre, precio }
  const [leyendo, setLeyendo] = useState(0)
  const [publicar, setPublicar] = useState(true)
  const [unidades, setUnidades] = useState('1')
  const [guardando, setGuardando] = useState(false)
  const [avance, setAvance] = useState(0)
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState(null)         // { creados, fallidos }
  const ref = useRef([]); ref.current = items
  useEffect(() => () => ref.current.forEach(i => URL.revokeObjectURL(i.vista)), [])

  const agregar = async (e) => {
    const archivos = [...(e.target.files ?? [])]; e.target.value = ''
    if (!archivos.length) return
    setError('')
    const cupo = MAX_FOTOS_TANDA - ref.current.length
    if (archivos.length > cupo) setError(`Se agregaron ${Math.max(cupo, 0)} fotos: el máximo por tanda es ${MAX_FOTOS_TANDA}. Guarda estas y sigue con las demás.`)
    const usar = archivos.slice(0, Math.max(cupo, 0))
    setLeyendo(usar.length)
    for (const f of usar) {
      try {
        const blob = await comprimirImagen(f, 1000, 0.8)
        setItems(prev => [...prev, { id: crypto.randomUUID(), vista: URL.createObjectURL(blob), blob, nombre: nombreDesdeArchivo(f.name), precio: '' }])
      } catch { setError('Una de las fotos no se pudo leer y se saltó.') }
      setLeyendo(n => n - 1)
    }
  }
  const cambiar = (id, campo, valor) => setItems(prev => prev.map(i => i.id === id ? { ...i, [campo]: valor } : i))
  const quitar = (id) => setItems(prev => { const q = prev.find(i => i.id === id); if (q) URL.revokeObjectURL(q.vista); return prev.filter(i => i.id !== id) })

  const listos = items.filter(estaListo)
  const faltan = items.length - listos.length
  const u = Math.max(0, Math.min(9999, Math.floor(Number(unidades) || 0)))

  const guardar = async () => {
    setGuardando(true); setError(''); setAvance(0)
    const hechos = new Set(); const fallidos = []
    for (const [n, it] of listos.entries()) {
      try {
        const ruta = `productos/${crypto.randomUUID()}.jpg`
        const { error: e1 } = await supabase.storage.from('prendas').upload(ruta, it.blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
        if (e1) throw e1
        const url = supabase.storage.from('prendas').getPublicUrl(ruta).data.publicUrl
        const fila = { ...filaProducto({ nombre: it.nombre.trim().slice(0, 120), precio_venta: precioDeTexto(it.precio), precio_compra: 0, stock: u }, publicar), imagenes: [url] }
        const { error: e2 } = await supabase.from('productos').insert(fila)
        if (e2) throw e2
        hechos.add(it.id)
      } catch (err) { fallidos.push(`${it.nombre.trim()}: ${err?.message || 'no se pudo guardar'}`) }
      setAvance(n + 1)
    }
    setGuardando(false)
    hechos.forEach(id => quitar(id))
    setHecho({ creados: hechos.size, fallidos })
    if (hechos.size > 0) onGuardado?.()
  }

  if (hecho) return (
    <Modal titulo="Productos creados" onCerrar={onCerrar}>
      <div className="space-y-4 text-center py-2">
        <p className="text-5xl" aria-hidden="true">{hecho.creados > 0 ? '✓' : '⚠️'}</p>
        <p className="text-xl font-semibold text-slate-800">{hecho.creados} producto{hecho.creados === 1 ? '' : 's'} creado{hecho.creados === 1 ? '' : 's'}</p>
        {hecho.creados > 0 && publicar && <p className="text-base text-slate-600">Ya se ven en tu tienda en línea.</p>}
        {hecho.fallidos.length > 0 && (
          <div className="text-left rounded-xl bg-red-50 p-3 space-y-1">
            <p className="text-base font-semibold text-red-700">No se pudieron guardar {hecho.fallidos.length}:</p>
            <ul className="text-sm text-red-700 space-y-0.5 break-words">{hecho.fallidos.slice(0, 8).map((m, i) => <li key={i}>{m}</li>)}</ul>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 pt-1">
          {items.length > 0 ? <button onClick={() => setHecho(null)} className="min-h-12 rounded-xl bg-slate-100 text-base font-semibold text-slate-700">Volver a la lista</button>
            : <button onClick={() => setHecho(null)} className="min-h-12 rounded-xl bg-champagne text-negro text-base font-semibold">Subir más fotos</button>}
          <button onClick={onCerrar} className="min-h-12 rounded-xl bg-negro text-champagne text-base font-semibold">Listo</button>
        </div>
      </div>
    </Modal>
  )

  return (
    <Modal titulo="Crear productos con fotos" onCerrar={guardando ? () => {} : onCerrar}>
      <div className="space-y-3 pb-24">
        {items.length === 0 && (
          <div className="space-y-3 text-center">
            <p className="text-base leading-snug text-slate-600">Elige las fotos de tus productos, todas de una vez. Después solo escribes el nombre y el precio de cada uno.</p>
            <label className="min-h-14 rounded-2xl bg-champagne text-negro text-lg font-bold grid place-items-center cursor-pointer active:opacity-90">
              🖼️ Elegir fotos de la galería
              <input type="file" accept="image/*" multiple className="hidden" onChange={agregar} />
            </label>
            <label className="min-h-14 rounded-2xl bg-slate-100 text-slate-800 text-lg font-semibold grid place-items-center cursor-pointer active:bg-slate-200">
              📷 Tomar una foto
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={agregar} />
            </label>
            <p className="text-sm text-slate-500">Hasta {MAX_FOTOS_TANDA} fotos por tanda.</p>
          </div>
        )}

        {leyendo > 0 && <p className="text-center text-base font-semibold text-slate-600">Preparando {leyendo} foto{leyendo === 1 ? '' : 's'}…</p>}
        {error && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-800">{error}</p>}

        {items.length > 0 && (
          <>
            <p className="text-base leading-snug text-slate-600">Escribe el <b>nombre</b> y el <b>precio</b> de cada producto. Los que queden sin completar se quedan aquí para después.</p>
            <div className="grid gap-3">
              {items.map((it, n) => (
                <div key={it.id} className="grid grid-cols-[96px_1fr] gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                  <div className="relative">
                    <img src={it.vista} alt="" className="aspect-square w-full rounded-xl bg-slate-100 object-contain" />
                    <span className="absolute left-1 top-1 grid h-6 min-w-6 place-items-center rounded-full bg-negro px-1 text-xs font-bold text-champagne">{n + 1}</span>
                  </div>
                  <div className="grid gap-2 min-w-0">
                    <input value={it.nombre} onChange={e => cambiar(it.id, 'nombre', e.target.value)} placeholder="Nombre del producto" maxLength={120} disabled={guardando} className={claseInput} aria-label={`Nombre del producto ${n + 1}`} />
                    <div className="grid grid-cols-[1fr_auto] gap-2">
                      <input value={it.precio} onChange={e => cambiar(it.id, 'precio', e.target.value)} placeholder="Precio $" inputMode="numeric" disabled={guardando} className={claseInput} aria-label={`Precio del producto ${n + 1}`} />
                      <button onClick={() => quitar(it.id)} disabled={guardando} className="min-h-11 rounded-xl bg-slate-100 px-3 text-sm font-semibold text-slate-600" aria-label={`Quitar la foto ${n + 1}`}>Quitar</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="min-h-12 rounded-xl bg-slate-100 text-base font-semibold text-slate-800 grid place-items-center cursor-pointer text-center">
                + Más fotos
                <input type="file" accept="image/*" multiple className="hidden" onChange={agregar} disabled={guardando || items.length >= MAX_FOTOS_TANDA} />
              </label>
              <label className="min-h-12 rounded-xl bg-slate-100 text-base font-semibold text-slate-800 grid place-items-center cursor-pointer text-center">
                📷 Tomar foto
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={agregar} disabled={guardando || items.length >= MAX_FOTOS_TANDA} />
              </label>
            </div>

            <div className="grid gap-3 rounded-2xl bg-slate-50 p-3">
              <label className="grid grid-cols-[1fr_96px] items-center gap-3 text-base text-slate-700">
                <span>Unidades que tienes de cada producto</span>
                <input value={unidades} onChange={e => setUnidades(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className={claseInput} disabled={guardando} />
              </label>
              <label className="grid grid-cols-[auto_1fr] items-center gap-3 text-base text-slate-700">
                <input type="checkbox" checked={publicar} onChange={e => setPublicar(e.target.checked)} className="h-6 w-6" disabled={guardando} />
                <span>Mostrarlos en la tienda en línea</span>
              </label>
              <p className="text-sm text-slate-500">Podrás cambiar las unidades, el costo y la categoría de cada producto después.</p>
            </div>
          </>
        )}
      </div>

      {items.length > 0 && (
        <div className="sticky bottom-0 -mx-4 -mb-4 grid grid-cols-[auto_1fr] gap-2 border-t border-slate-200 bg-white p-3">
          <button onClick={onCerrar} disabled={guardando} className="min-h-12 rounded-xl bg-slate-100 px-4 text-base font-semibold text-slate-700">← Volver</button>
          <button onClick={guardar} disabled={guardando || listos.length === 0} className="min-h-12 rounded-xl bg-negro text-champagne text-base font-bold disabled:opacity-40 leading-tight">
            {guardando ? `Guardando ${avance} de ${listos.length}…` : listos.length === 0 ? 'Escribe nombre y precio' : `Guardar ${listos.length} producto${listos.length === 1 ? '' : 's'}${faltan > 0 ? ` · faltan ${faltan}` : ''}`}
          </button>
        </div>
      )}
    </Modal>
  )
}
