import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { dinero, fechaHora } from '../lib/formato'
import { numeroFactura } from '../lib/factura'
import { ESTADOS_REVERSA, lineasHistorial } from '../lib/reversasFiado'
import { Desplegable } from './BarraFija'
import AccionesReversa from './AccionesReversa'

// Historial de ajustes de un cliente: reversas de ventas (con su estado) y descuentos a la deuda. Nada se borra.
export default function HistorialReversas({ cliente, version = 0, onCambio }) {
  const [items, setItems] = useState(null)

  const cargar = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('reversas').select('*').eq('cliente_id', cliente.id).order('creada_en', { ascending: false }).range(0, 99),
      supabase.from('descuentos_fiado').select('*').eq('cliente_id', cliente.id).order('creada_en', { ascending: false }).range(0, 99),
    ])
    if (a.error && b.error) return setItems([])          // sin la migración v62 no se muestra nada
    const lista = [
      ...(a.data ?? []).map(r => ({ clase: 'reversa', fecha: r.creada_en, r })),
      ...(b.data ?? []).map(d => ({ clase: 'descuento', fecha: d.creada_en, d })),
    ].sort((x, y) => new Date(y.fecha) - new Date(x.fecha))
    setItems(lista)
  }, [cliente.id])
  useEffect(() => { cargar() }, [cargar, version])

  if (!items || items.length === 0) return null
  const cambio = () => { cargar(); onCambio?.() }
  const enProceso = items.filter(i => i.clase === 'reversa' && i.r.estado === 'en_proceso').length

  return (
    <Desplegable titulo="Reversas y descuentos" nota={`${items.length} en el historial${enProceso ? ` · ${enProceso} en proceso` : ''}`}>
      <ul className="space-y-2">
        {items.map(i => i.clase === 'reversa' ? (
          <li key={`r${i.r.id}`} className="rounded-xl bg-slate-50 p-3 space-y-2">
            <div className="grid grid-cols-[1fr_auto] items-start gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 break-words">Factura {numeroFactura(i.r.numero)}</p>
                <span className={`inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${i.r.tipo === 'anulacion' ? 'bg-red-50 text-red-600' : ESTADOS_REVERSA[i.r.estado].clase}`}>
                  {i.r.tipo === 'anulacion' ? 'Anulada' : ESTADOS_REVERSA[i.r.estado].texto}
                </span>
              </div>
              <p className="text-sm font-bold tabular-nums text-slate-700">{dinero(Number(i.r.deuda) > 0 ? i.r.deuda : i.r.total)}</p>
            </div>
            <div className="space-y-0.5">
              {lineasHistorial(i.r, fechaHora).map((t, n) => <p key={n} className="text-xs text-slate-500 break-words">{t}</p>)}
            </div>
            <AccionesReversa reversa={i.r} cliente={cliente.nombre} onCambio={cambio} />
          </li>
        ) : (
          <li key={`d${i.d.id}`} className="rounded-xl bg-emerald-50 p-3 space-y-1">
            <div className="grid grid-cols-[1fr_auto] items-start gap-3">
              <p className="text-sm font-semibold text-emerald-900 break-words">Descuento a la deuda</p>
              <p className="text-sm font-bold tabular-nums text-emerald-800">{dinero(i.d.monto)}</p>
            </div>
            <p className="text-xs text-emerald-900/70 break-words">{fechaHora(i.d.creada_en)}{i.d.creada_por ? ` por ${i.d.creada_por}` : ''}</p>
            {i.d.nota && <p className="text-xs text-emerald-900/70 break-words">Motivo: {i.d.nota}</p>}
          </li>
        ))}
      </ul>
    </Desplegable>
  )
}
