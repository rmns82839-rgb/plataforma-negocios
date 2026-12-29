import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { dinero, fechaHora } from '../lib/formato'
import { numeroFactura } from '../lib/factura'
import AccionesReversa from './AccionesReversa'

// Alerta: reversas de ventas a fiado que siguen «en proceso» (la deuda vieja sigue contando hasta que se cobre de nuevo).
// Sin `clienteId` muestra las de todos los clientes (pantalla de Fiados); con `clienteId`, solo las de ese cliente.
export default function AvisoReversasFiado({ clienteId = null, onCambio }) {
  const [filas, setFilas] = useState([])
  const [abierto, setAbierto] = useState(false)      // cerrado por defecto: una sola línea, para no tapar la pantalla

  const cargar = useCallback(async () => {
    let q = supabase.from('reversas')
      .select('id, tipo, estado, numero, total, deuda, creada_en, creada_por, cliente_id, clientes(nombre)')
      .eq('estado', 'en_proceso').gt('deuda', 0)
    if (clienteId) q = q.eq('cliente_id', clienteId)
    const { data, error } = await q.order('creada_en', { ascending: false }).range(0, 99)
    setFilas(error ? [] : (data ?? []))              // sin la migración v62 simplemente no se muestra
  }, [clienteId])
  useEffect(() => { cargar() }, [cargar])

  if (filas.length === 0) return null
  const suma = filas.reduce((t, f) => t + Number(f.deuda), 0)
  const cambio = () => { cargar(); onCambio?.() }

  return (
    <div className="rounded-2xl bg-amber-50 ring-1 ring-amber-300 p-3 space-y-3" role="alert">
      <button onClick={() => setAbierto(a => !a)} aria-expanded={abierto}
        className="w-full grid grid-cols-[1fr_auto] items-center gap-3 text-left">
        <span className="min-w-0">
          <span className="block text-sm font-bold text-amber-900 break-words">
            ⚠️ {filas.length} {filas.length === 1 ? 'reversa en proceso' : 'reversas en proceso'}
          </span>
          <span className="block text-xs text-amber-900/80 break-words">Deuda que sigue contando hasta cobrar de nuevo: {dinero(suma)}</span>
        </span>
        <span className="rounded-lg bg-amber-200 px-3 py-2 text-sm font-semibold text-amber-900">{abierto ? 'Ocultar' : 'Ver'}</span>
      </button>
      {abierto && (
        <>
          <p className="text-xs text-amber-900/80 break-words">
            Estas ventas fiadas se reversaron para corregirlas. La deuda no se pierde: se quita sola cuando cobras la venta nueva en la Caja al mismo cliente. Si no se va a cobrar de nuevo, ciérrala.
          </p>
          <ul className="space-y-2 max-h-80 overflow-y-auto overscroll-contain">
            {filas.map(v => (
              <li key={v.id} className="rounded-xl bg-white p-3 ring-1 ring-amber-200 space-y-2">
                <div className="grid grid-cols-[1fr_auto] items-start gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800 break-words">{v.clientes?.nombre ?? 'Cliente'}</p>
                    <p className="text-xs text-slate-500 break-words">Factura {numeroFactura(v.numero)} · reversada {fechaHora(v.creada_en)}{v.creada_por ? ` por ${v.creada_por}` : ''}</p>
                  </div>
                  <p className="text-base font-bold tabular-nums text-amber-800">{dinero(v.deuda)}</p>
                </div>
                <AccionesReversa reversa={v} cliente={v.clientes?.nombre} onCambio={cambio} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
