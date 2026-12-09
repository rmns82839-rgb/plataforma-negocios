import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { dinero, numero, aNumero } from '../lib/formato'
import { claseInput } from '../lib/estilos'
import { usePersistido, borrarBorradores, TREINTA_MIN } from '../lib/usePersistido'
import { enlaceWhatsApp } from '../lib/datosCliente'
import { estimarEntrega, mensajeRecibido, explicarEstimado } from '../lib/avisoPedido'
import Modal from './Modal'
import DesgloseDomicilio from './DesgloseDomicilio'
import ItemsConFoto from './ItemsConFoto'

const hora = (iso) => new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

// Al recibir un pedido de la tienda en línea: desglose de productos como en la Caja y el valor del domicilio, que se puede poner o cambiar aquí.
export default function PedidoDetalle({ pedido: p, onCerrar, onCobrar, onCambio }) {
  const domicilio = p.entrega !== 'recoger'
  const base = `pedidotienda:${p.id}:`
  const [costoTxt, setCostoTxt] = usePersistido(base + 'costo', String(Math.round(Number(p.domicilio) || 0)), true, TREINTA_MIN)
  const [sugerido, setSugerido] = useState(null)       // costo de domicilio que el dueño configuró en Datos del negocio
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [avisando, setAvisando] = useState(false)     // ventana «Avisar al cliente» antes de pasar a la Caja
  const [texto, setTexto] = useState('')              // el mensaje de WhatsApp, editable
  const [tienda, setTienda] = useState('')
  const [delante, setDelante] = useState(0)           // pedidos que van antes: en caja, preparando o en camino (últimas 3 horas)

  useEffect(() => {
    supabase.from('negocio').select('domicilio_costo, nombre').eq('id', 1).maybeSingle()
      .then(({ data }) => { setSugerido(data?.domicilio_costo != null ? Number(data.domicilio_costo) : null); setTienda(data?.nombre ?? '') })
  }, [])

  useEffect(() => {
    const desde = new Date(Date.now() - 3 * 3600000).toISOString()
    const cols = 'id, estado, seguimiento, creado_en'
    ;(async () => {
      let r = await supabase.from('pedidos_tienda').select(cols + ', en_caja').gte('creado_en', desde)
      if (r.error) r = await supabase.from('pedidos_tienda').select(cols).gte('creado_en', desde)       // sin la columna en_caja
      setDelante((r.data ?? []).filter(x => x.id !== p.id && ((x.estado === 'pendiente' && x.en_caja) || (x.estado === 'atendido' && x.seguimiento !== 'entregado'))).length)
    })()
  }, [p.id])

  const items = p.pedido_tienda_items ?? []
  const lineas = items.map(it => {
    const bruto = Math.round(Number(it.precio_unitario) * Number(it.cantidad))
    const desc = Number(it.descuento ?? 0)
    return { ...it, bruto, desc, neto: bruto - desc }
  })
  const productos = Number(p.total) - Number(p.domicilio ?? 0)
  const ahorro = lineas.reduce((s, l) => s + l.desc, 0)
  const costo = domicilio ? Math.max(0, Math.round(aNumero(costoTxt))) : 0
  const total = productos + costo
  const atajos = useMemo(() => [...new Set([0, sugerido, Number(p.domicilio) || 0].filter(v => v != null))].sort((a, b) => a - b).slice(0, 4), [sugerido, p.domicilio])
  const km = Number(p.dom_km) > 0 ? Number(p.dom_km) : Number(p.km_informado) > 0 ? Number(p.km_informado) : null
  const estimado = estimarEntrega({ recoge: !domicilio, km, delante })
  const textoInicial = () => mensajeRecibido({ nombre: p.nombre, numero: p.numero, tienda, recoge: !domicilio, totalTxt: dinero(total), domicilioTxt: costo > 0 ? dinero(costo) : 'sin costo', estimado })
  const wa = enlaceWhatsApp(p.telefono, textoInicial())
  const abrirAviso = () => { setTexto(textoInicial()); setError(''); setAvisando(true) }

  const seguir = async (avisar = false) => {
    // el WhatsApp se abre ANTES de esperar nada: así el navegador no lo bloquea
    if (avisar) { const u = enlaceWhatsApp(p.telefono, texto); if (u) window.open(u, '_blank', 'noopener') }
    setGuardando(true); setError('')
    if (domicilio && costo !== Math.round(Number(p.domicilio) || 0)) {
      // queda guardado en el pedido; si no se pudo, igual pasa a la Caja con el valor nuevo
      await supabase.from('pedidos_tienda').update({ domicilio: costo, total }).eq('id', p.id)
    }
    setGuardando(false)
    borrarBorradores(base)
    await onCobrar(p, costo)
    onCambio?.()
  }

  return (
    <>
    <Modal titulo={`Pedido N.º ${p.numero}`} onCerrar={onCerrar}>
      <div className="rounded-2xl bg-slate-50 p-3 space-y-0.5">
        <p className="text-sm font-semibold break-words">{p.nombre}</p>
        <p className="text-xs text-slate-500">{p.telefono} · {hora(p.creado_en)}</p>
        <p className="text-xs text-slate-500 break-words">{domicilio ? p.direccion : 'Recoge en la tienda'}</p>
        {p.nota && <p className="text-xs text-slate-500 break-words">Nota: {p.nota}</p>}
      </div>

      <div className="space-y-1">
        <p className="text-xs font-medium text-slate-500">Productos ({lineas.length})</p>
        <div className="rounded-xl ring-1 ring-slate-100 p-3">
          <ItemsConFoto items={lineas.map(l => ({ id: l.id, nombre: l.nombre, cantidad: l.cantidad, unidad: l.unidad, precio: l.precio_unitario, total: l.neto, imagenes: l.imagenes, nota: l.promo, descuento: l.desc }))} />
        </div>
      </div>

      {domicilio && (
        <div className="rounded-2xl bg-slate-50 p-3 space-y-2">
          <p className="text-sm font-semibold">Valor del domicilio</p>
          {p.dom_por_confirmar && (
            <p className="text-xs rounded-lg px-3 py-2 bg-champagne/30 text-negro break-words">El cliente pidió que tú confirmes el domicilio: no se pudo calcular la ruta. Pon el valor aquí abajo.</p>
          )}
          <DesgloseDomicilio pedido={p} direccion={p.direccion} cobrado={costo} />
          {atajos.length > 0 && (
            <div className={`grid gap-2 ${atajos.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {atajos.map(v => (
                <button key={v} onClick={() => setCostoTxt(String(v))}
                  className={`h-10 rounded-lg text-xs font-medium ${costo === v ? 'bg-negro text-champagne' : 'bg-white ring-1 ring-slate-200 text-slate-600'}`}>
                  {v === 0 ? 'Sin costo' : dinero(v)}
                </button>
              ))}
            </div>
          )}
          <input value={costoTxt} onChange={e => setCostoTxt(e.target.value)} inputMode="numeric" placeholder="Valor en pesos" className={claseInput} />
          {Number(p.domicilio) > 0 && costo !== Math.round(Number(p.domicilio)) && (
            <p className="text-[11px] text-slate-400">El cliente vio {dinero(p.domicilio)} al pedir.</p>
          )}
        </div>
      )}

      <div className="rounded-2xl bg-white ring-1 ring-slate-100 p-3 space-y-1 text-sm">
        <p className="grid grid-cols-[1fr_auto] text-slate-500"><span>Productos</span><span className="tabular-nums">{dinero(productos)}</span></p>
        {ahorro > 0 && <p className="grid grid-cols-[1fr_auto] text-xs text-marca"><span>Incluye descuentos por</span><span className="tabular-nums">{dinero(ahorro)}</span></p>}
        {domicilio && <p className="grid grid-cols-[1fr_auto] text-slate-500"><span>Domicilio</span><span className="tabular-nums">{costo > 0 ? dinero(costo) : 'Sin costo'}</span></p>}
        <p className="grid grid-cols-[1fr_auto] text-lg font-bold pt-1 border-t border-slate-100"><span>Total</span><span className="tabular-nums">{dinero(total)}</span></p>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

      <div className="grid gap-2">
        <button onClick={wa ? abrirAviso : () => seguir(false)} disabled={guardando} className="h-14 rounded-2xl bg-negro text-champagne font-semibold disabled:opacity-50">
          {guardando ? 'Guardando…' : `Pasar a la Caja · ${dinero(total)}`}
        </button>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <button onClick={onCerrar} className="min-h-11 px-4 rounded-xl bg-slate-100 text-slate-600 text-sm font-medium">Volver</button>
          {wa ? <a href={wa} target="_blank" rel="noopener noreferrer" className="min-h-11 rounded-xl bg-lima/20 text-marca text-sm font-semibold grid place-items-center">Avisar al cliente por WhatsApp</a>
              : <span className="min-h-11 rounded-xl bg-slate-50 text-slate-300 text-sm font-medium grid place-items-center">Sin teléfono</span>}
        </div>
      </div>
    </Modal>
    {avisando && (
      <Modal titulo="Avisar al cliente" onCerrar={() => setAvisando(false)}>
        <div className="rounded-2xl bg-slate-50 p-3 space-y-0.5">
          <p className="text-sm font-semibold break-words">{p.nombre}</p>
          <p className="text-xs text-slate-500">{p.telefono}{domicilio && p.direccion ? ` · ${p.direccion}` : ''}</p>
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-500">Mensaje por WhatsApp (puedes cambiarlo antes de enviar)</span>
          <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={9} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-base leading-snug outline-none focus:border-marca" />
        </label>
        <p className="text-xs text-slate-500 break-words">Así se calculó el tiempo: {explicarEstimado(estimado)}.</p>
        {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
        <div className="grid gap-2">
          <button onClick={() => seguir(true)} disabled={guardando || !texto.trim()} className="min-h-14 rounded-2xl bg-negro px-3 text-champagne font-semibold disabled:opacity-50">
            {guardando ? 'Pasando a la Caja…' : 'Enviar por WhatsApp y pasar a la Caja'}
          </button>
          <button onClick={() => seguir(false)} disabled={guardando} className="min-h-12 rounded-xl bg-champagne/40 px-3 text-sm font-semibold text-negro disabled:opacity-50">Pasar a la Caja sin avisar</button>
          <button onClick={() => setAvisando(false)} disabled={guardando} className="min-h-11 rounded-xl bg-slate-100 text-sm font-medium text-slate-600">Volver</button>
        </div>
      </Modal>
    )}
    </>
  )
}
