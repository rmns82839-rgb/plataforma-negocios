import { useState } from 'react'
import { dinero } from '../lib/formato'
import { numeroFactura } from '../lib/factura'
import { pedirDueno } from '../lib/autorizarDueno'

// Botones de una reversa: cerrarla (se quita la deuda vieja) o deshacerla (la venta vuelve a como estaba).
// Los dos piden usuario y contraseña del dueño.
export default function AccionesReversa({ reversa: r, cliente, onCambio }) {
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState('')
  const enProceso = r.estado === 'en_proceso'
  const puedeDeshacer = r.tipo === 'reversa' && r.estado !== 'deshecha'
  if (!enProceso && !puedeDeshacer) return null

  const correr = async (rpc, op) => {
    setError('')
    const auth = await pedirDueno(op)
    if (!auth) return
    setTrabajando(true)
    const { error: e } = await auth.cliente.rpc(rpc, { p_reversa_id: r.id })
    await auth.cerrar()
    setTrabajando(false)
    if (e) return setError(e.message)
    onCambio?.()
  }

  const cerrarReversa = () => correr('cerrar_reversa', {
    titulo: `Cerrar la reversa de la factura ${numeroFactura(r.numero)}`,
    texto: `Se quitan ${dinero(r.deuda)} de deuda${cliente ? ` de ${cliente}` : ''}. Hazlo solo si esa venta ya se cobró de nuevo o si de verdad no se debe.`,
    si: 'Autorizar y cerrar',
  })
  const deshacer = () => correr('deshacer_reversa', {
    titulo: `Deshacer la reversa de la factura ${numeroFactura(r.numero)}`,
    texto: 'La venta vuelve a como estaba y su stock se descuenta otra vez. Si ya pusiste sus productos en la Caja, descarta esa venta para no cobrarla doble.',
    si: 'Autorizar y deshacer',
  })

  return (
    <div className="space-y-2">
      <div className={`grid gap-2 ${enProceso && Number(r.deuda) > 0 && puedeDeshacer ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {enProceso && Number(r.deuda) > 0 && (
          <button onClick={cerrarReversa} disabled={trabajando}
            className="min-h-11 rounded-lg bg-negro text-champagne text-sm font-semibold leading-tight px-2 active:opacity-90 disabled:opacity-50">
            Cerrar y quitar la deuda
          </button>
        )}
        {puedeDeshacer && (
          <button onClick={deshacer} disabled={trabajando}
            className="min-h-11 rounded-lg bg-amber-100 text-amber-900 text-sm font-semibold leading-tight px-2 active:bg-amber-200 disabled:opacity-50">
            Deshacer la reversa
          </button>
        )}
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 break-words">{error}</p>}
    </div>
  )
}
