import Cifra from './Cifra'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { dinero, numero, fechaHora } from '../lib/formato'
import { claseInput } from '../lib/estilos'
import { textoMetodo } from '../lib/pagos'
import { coincide } from '../lib/buscar'
import Modal, { Campo } from './Modal'
import Factura from './Factura'
import { numeroFactura, subtotalVenta } from '../lib/factura'
import BarraFija from './BarraFija'
import { leerBorrador, guardarBorrador, DOCE_HORAS } from '../lib/borrador'
import { pedirDueno } from '../lib/autorizarDueno'
import { deudaDeLaVenta, recordarReversa, ESTADOS_REVERSA, lineasHistorial } from '../lib/reversasFiado'
import AccionesReversa from './AccionesReversa'
import { hayVentaEnCurso, hayCupo, ventaEnEspera, totalAproximado } from '../lib/reversaCaja'

// Lista de ventas del periodo. Desde aquí el dueño puede anular una venta (con motivo).
export default function VentasLista({ rango }) {
  const [ventas, setVentas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [texto, setTexto] = useState('')
  const [abierta, setAbierta] = useState(null)
  const [anulando, setAnulando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [errorAnular, setErrorAnular] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [facturaId, setFacturaId] = useState(null)
  const [aviso, setAviso] = useState('')
  const [reversa, setReversa] = useState(null)       // historial de reversa de la venta abierta

  const cargar = useCallback(async () => {
    setCargando(true); setError('')
    let q = supabase.from('ventas')
      .select('*, clientes(nombre, documento), venta_items(nombre, cantidad, precio_unitario, descuento_linea, promo), venta_pagos(metodo, monto)')
      .gte('fecha', rango.desde)
    if (rango.hasta) q = q.lt('fecha', rango.hasta)
    const { data, error: err } = await q.order('fecha', { ascending: false }).range(0, 999)
    if (err) setError(err.message)
    setVentas(data ?? [])
    setCargando(false)
  }, [rango])
  useEffect(() => { cargar() }, [cargar])

  const visibles = ventas.filter(v => coincide(
    [numeroFactura(v.numero), String(v.numero), textoMetodo(v.metodo), v.clientes?.nombre, v.clientes?.documento, v.nota, ...v.venta_items.map(i => i.nombre)], texto))
  const validas = visibles.filter(v => !v.anulada)
  const total = validas.reduce((s, v) => s + Number(v.total), 0)

  useEffect(() => {
    setReversa(null)
    if (!abierta?.id) return
    supabase.from('reversas').select('*').eq('venta_id', abierta.id).order('creada_en', { ascending: false }).limit(1)
      .then(({ data }) => setReversa(data?.[0] ?? null))          // sin la migración v62 no hay historial y no pasa nada
  }, [abierta?.id])

  const abrir = (v) => { setAbierta(v); setAnulando(false); setMotivo(''); setErrorAnular('') }

  // Reversar: la venta se deshace y sus productos quedan esperando en la caja (en la venta en curso)
  const reversar = async () => {
    setErrorAnular('')
    // Si ya hay una venta abierta en la Caja, la reversada no se mezcla con ella: esa pasa a "en espera"
    if (!hayCupo(leerBorrador('borrador-caja', DOCE_HORAS), leerBorrador('borrador-caja-espera', DOCE_HORAS))) {
      return setErrorAnular('Hay 6 ventas abiertas en la Caja. Termina o descarta una y vuelve a reversar.')
    }
    const deuda = await deudaDeLaVenta(supabase, abierta.id)
    const auth = await pedirDueno({
      titulo: `Reversar la factura ${numeroFactura(abierta.numero)}`,
      texto: deuda
        ? `Esta venta dejó ${dinero(deuda.monto)} de fiado de ${deuda.cliente}. La deuda no se pierde: queda «en proceso de reversa» y se quita sola cuando cobres la venta de nuevo en la Caja a ese cliente.`
        : `${dinero(abierta.total)} · el dinero y el stock se devuelven y los productos vuelven a la Caja para cobrarlos bien.`,
      si: 'Autorizar y reversar',
    })
    if (!auth) return
    setEnviando(true)
    let aparto = false
    const { data: r, error: err } = await auth.cliente.rpc('reversar_venta', { p_venta_id: abierta.id, p_motivo: motivo.trim() || null })
    await auth.cerrar()
    setEnviando(false)
    if (err) return setErrorAnular(err.message)
    recordarReversa(r)
    if (!r?.ropa) {
      const enCurso = leerBorrador('borrador-caja', DOCE_HORAS)
      if (hayVentaEnCurso(enCurso)) {
        let precios = new Map()
        try {
          const { data: ps } = await supabase.from('productos').select('id, precio_venta').in('id', enCurso.lineas.map(l => l.id))
          precios = new Map((ps ?? []).map(p => [p.id, Number(p.precio_venta)]))
        } catch { /* sin precios: el total se recalcula al retomar la venta */ }
        guardarBorrador('borrador-caja-espera', ventaEnEspera(enCurso, leerBorrador('borrador-caja-espera', DOCE_HORAS), totalAproximado(enCurso.lineas, precios), crypto.randomUUID()))
        guardarBorrador('borrador-caja', null)
        aparto = true
      }
      const g = leerBorrador('borrador-caja', DOCE_HORAS) ?? { lineas: [] }
      const lineas = [...(g.lineas ?? [])]
      for (const i of r?.items ?? []) {
        if (!i.producto_id) continue
        const x = lineas.find(l => l.id === i.producto_id)
        if (x) x.cantidad = Math.round((Number(x.cantidad) + Number(i.cantidad)) * 1000) / 1000
        else lineas.push({ id: i.producto_id, cantidad: Number(i.cantidad), ...(Number(i.descuento) > 0 && !i.promo ? { descuento: Number(i.descuento) } : {}) })
      }
      guardarBorrador('borrador-caja', { ...g, lineas, clienteId: g.clienteId || r?.cliente_id || '', nota: g.nota || r?.nota || '' })
    }
    setAbierta(null)
    setAviso(r?.ropa
      ? `Factura ${numeroFactura(r?.numero)} reversada. Era de ropa: vuelve a registrarla desde Ropa.`
      : `Factura ${numeroFactura(r?.numero)} reversada. Sus productos te esperan en la Caja.${aparto ? ' La venta que tenias abierta quedo en espera, en Ventas abiertas.' : ''}`)
    cargar()
  }

  const anular = async () => {
    if (motivo.trim().length < 3) return setErrorAnular('Escribe el motivo de la anulación')
    setErrorAnular('')
    const auth = await pedirDueno({
      titulo: `Anular la factura ${numeroFactura(abierta.numero)}`,
      texto: 'La venta se anula para siempre y queda en el historial. Si dejó deuda de fiado, esa deuda se quita.',
      si: 'Autorizar y anular',
    })
    if (!auth) return
    setEnviando(true)
    const { error: err } = await auth.cliente.rpc('anular_venta', { p_venta_id: abierta.id, p_motivo: motivo })
    await auth.cerrar()
    setEnviando(false)
    if (err) return setErrorAnular(err.message)
    setAbierta(null)
    cargar()
  }

  return (
    <div className="space-y-4">
      <BarraFija nivel={3.75}>
      <div className="bg-white rounded-2xl shadow-sm p-4 grid grid-cols-[auto_1fr] gap-3">
        <div>
          <p className="text-xs text-slate-400">Ventas</p>
          <p className="text-2xl font-bold">{validas.length}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-400">Total</p>
          <Cifra className="text-2xl font-bold text-marca">{dinero(total)}</Cifra>
        </div>
      </div>

      <input value={texto} onChange={e => setTexto(e.target.value)}
             placeholder="Buscar cliente, producto o pago" className={claseInput} />
      </BarraFija>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      {aviso && <p className="text-sm text-marca bg-lima/20 rounded-lg px-3 py-2">{aviso}</p>}

      {cargando ? (
        <p className="text-center text-sm text-slate-400 py-8">Cargando…</p>
      ) : visibles.length === 0 ? (
        <p className="text-center text-sm text-slate-400 py-8">No hay ventas {texto.trim() ? 'con esa búsqueda' : 'en este periodo'}</p>
      ) : (
        <ul className="bg-white rounded-2xl shadow-sm divide-y divide-slate-100">
          {visibles.map(v => (
            <li key={v.id}>
              <button onClick={() => abrir(v)}
                className="w-full min-h-14 px-4 py-2 grid grid-cols-[1fr_auto] gap-3 items-center text-left active:bg-slate-50">
                <div className="min-w-0">
                  <p className={`text-sm font-medium break-words ${v.anulada ? 'text-slate-400 line-through' : ''}`}>
                    N.º {numeroFactura(v.numero)} · {textoMetodo(v.metodo)}{v.clientes?.nombre ? ` · ${v.clientes.nombre}` : ''}
                  </p>
                  <p className="text-xs text-slate-400 break-words">
                    {fechaHora(v.fecha)} · {v.venta_items.length} {v.venta_items.length === 1 ? 'producto' : 'productos'}
                    {v.anulada && <span className="text-red-500 font-medium"> · {v.reversada ? "Reversada" : "Anulada"}</span>}
                  </p>
                  {v.nota && <p className="text-xs font-medium text-red-600 break-words">Nota: {v.nota}</p>}
                </div>
                <span className={`text-sm font-semibold ${v.anulada ? 'text-slate-300 line-through' : ''}`}>
                  {dinero(v.total)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {abierta && (
        <Modal titulo="Detalle de la venta" onCerrar={() => setAbierta(null)}>
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <p className="text-xs text-slate-400">N.º {numeroFactura(abierta.numero)} · {fechaHora(abierta.fecha)}</p>
              <p className="text-sm font-medium">
                {textoMetodo(abierta.metodo)}{abierta.clientes?.nombre ? ` · ${abierta.clientes.nombre}` : ''}
              </p>
            </div>
            <p className="text-2xl font-bold text-marca text-right">{dinero(abierta.total)}</p>
          </div>

          <ul className="divide-y divide-slate-100">
            {abierta.venta_items.map((it, i) => (
              <li key={i} className="py-2 grid grid-cols-[1fr_auto] gap-3 text-sm">
                <span className="break-words">{numero(it.cantidad)} × {it.nombre}{it.promo ? ` · ${it.promo}` : ''}</span>
                <span className="font-semibold">{dinero(Math.round(it.precio_unitario * it.cantidad) - Number(it.descuento_linea || 0))}</span>
              </li>
            ))}
          </ul>

          {(abierta.venta_pagos ?? []).length > 1 && (
            <div className="space-y-1 text-sm text-slate-500">
              {abierta.venta_pagos.map((p, i) => (
                <p key={i} className="flex justify-between"><span>{textoMetodo(p.metodo)}</span><span>{dinero(p.monto)}</span></p>
              ))}
            </div>
          )}

          {abierta.nota && (
            <p className="text-sm font-medium text-red-600 bg-red-50 rounded-lg px-3 py-2 break-words">Nota: {abierta.nota}</p>
          )}

          {abierta.domicilio && (
            <p className="text-sm text-slate-500">Domicilio ({abierta.dom_estado?.replace('_', ' ')}): {abierta.dom_direccion} · envío {dinero(abierta.dom_costo)}</p>
          )}

          {Number(abierta.descuento) > 0 && (
            <div className="space-y-1 text-sm text-slate-500">
              <p className="flex justify-between"><span>Subtotal</span><span>{dinero(subtotalVenta(abierta))}</span></p>
              <p className="flex justify-between"><span>Descuento</span><span>− {dinero(abierta.descuento)}</span></p>
            </div>
          )}

          <button onClick={() => setFacturaId(abierta.id)}
            className="w-full h-12 rounded-xl bg-lima/20 text-marca font-semibold active:bg-lima/30">
            Ver e imprimir factura
          </button>

          {reversa && (
            <div className="rounded-xl bg-amber-50 ring-1 ring-amber-200 p-3 space-y-2">
              <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${reversa.tipo === 'anulacion' ? 'bg-red-50 text-red-600' : ESTADOS_REVERSA[reversa.estado].clase}`}>
                {reversa.tipo === 'anulacion' ? 'Anulada' : ESTADOS_REVERSA[reversa.estado].texto}
              </span>
              <div className="space-y-0.5">
                {lineasHistorial(reversa, fechaHora).map((t, n) => <p key={n} className="text-xs text-slate-600 break-words">{t}</p>)}
              </div>
              <AccionesReversa reversa={reversa} cliente={abierta.clientes?.nombre} onCambio={() => { setAbierta(null); cargar() }} />
            </div>
          )}

          {abierta.anulada ? (
            <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">
              Anulada el {fechaHora(abierta.anulada_en)}{abierta.anulada_por ? ` por ${abierta.anulada_por}` : ''}. Motivo: {abierta.motivo_anulacion}
            </p>
          ) : anulando ? (
            <div className="space-y-3">
              <Campo etiqueta="Motivo de la anulación">
                <input autoFocus value={motivo} onChange={e => setMotivo(e.target.value)}
                       placeholder="Error de cobro, devolución…" className={claseInput} />
              </Campo>
              <p className="text-xs text-slate-400">
                Se devuelven las unidades al stock{abierta.metodo === 'fiado' ? ' y se quita la deuda del cliente' : ''}.
              </p>
              {errorAnular && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{errorAnular}</p>}
              <div className="grid grid-cols-2 gap-3">
                <button onClick={() => setAnulando(false)}
                  className="h-12 rounded-xl bg-slate-100 text-slate-600 font-medium">Cancelar</button>
                <button onClick={anular} disabled={enviando}
                  className="h-12 rounded-xl bg-red-500 text-white font-semibold disabled:opacity-40 active:bg-red-600">
                  {enviando ? 'Anulando…' : 'Anular venta'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {errorAnular && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{errorAnular}</p>}
              <button onClick={reversar} disabled={enviando}
                className="w-full h-12 rounded-xl bg-negro text-champagne font-semibold disabled:opacity-40 active:opacity-90">
                {enviando ? 'Reversando…' : '↩️ Reversar a la caja'}
              </button>
              <p className="text-xs text-slate-400 text-center">Devuelve el dinero y el stock, y sus productos vuelven a la Caja para cobrarlos bien.</p>
              <button onClick={() => setAnulando(true)}
                className="w-full h-12 rounded-xl bg-red-50 text-red-600 font-semibold active:bg-red-100">
                Anular esta venta
              </button>
            </div>
          )}
        </Modal>
      )}

      {facturaId && <Factura ventaId={facturaId} onCerrar={() => setFacturaId(null)} />}
    </div>
  )
}
