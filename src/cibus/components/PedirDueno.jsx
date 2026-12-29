// Ventana que pide usuario y contraseña del dueño (ver lib/autorizarDueno.js). Se monta una vez en el panel.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { registrarPedirDueno, verificarDueno, correoDelDuenoActual } from '../lib/autorizarDueno'
import { claseInput } from '../lib/estilos'

export default function PedirDueno() {
  const [op, setOp] = useState(null)
  const [correo, setCorreo] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [trabajando, setTrabajando] = useState(false)

  useEffect(() => registrarPedirDueno((o) => {
    setOp(prev => { prev?.resolver(null); return o })
    setClave(''); setError(''); setTrabajando(false)
    correoDelDuenoActual().then(c => setCorreo(prev => prev || c))
  }), [])

  const cerrar = (valor) => { op?.resolver(valor); setOp(null); setClave('') }
  useEffect(() => {
    if (!op) return undefined
    const tecla = (e) => { if (e.key === 'Escape' && !trabajando) cerrar(null) }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  })
  if (!op) return null

  const autorizar = async () => {
    if (trabajando || !correo.trim() || !clave) return
    setTrabajando(true); setError('')
    try {
      const auth = await verificarDueno(correo, clave)
      setClave(''); op.resolver(auth); setOp(null)
    } catch (e) { setError(e.message || 'No se pudo comprobar'); setTrabajando(false) }
  }

  return createPortal(
    <div className="fixed inset-0 z-[96] grid place-items-center bg-black/55 p-5">
      <div role="alertdialog" aria-modal="true" aria-labelledby="dueno-titulo"
           className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-3xl p-5 space-y-4 shadow-xl">
        <div className="space-y-1 text-center">
          <p className="text-xs font-semibold text-marca">🔒 Solo el dueño</p>
          <h2 id="dueno-titulo" className="text-lg font-bold text-slate-800 break-words">{op.titulo}</h2>
          {op.texto && <p className="text-sm text-slate-500 break-words">{op.texto}</p>}
        </div>
        <div className="space-y-2">
          <input type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
                 placeholder="Usuario del dueño (correo)" value={correo} onChange={e => setCorreo(e.target.value)} className={claseInput} />
          <input type="password" autoComplete="current-password" autoCapitalize="none" spellCheck={false}
                 placeholder="Contraseña del dueño" value={clave} onChange={e => setClave(e.target.value)}
                 onKeyDown={e => e.key === 'Enter' && autorizar()} autoFocus={Boolean(correo)} className={claseInput} />
        </div>
        {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 break-words">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => cerrar(null)} disabled={trabajando}
                  className="min-h-12 rounded-xl bg-slate-100 text-slate-700 font-medium active:bg-slate-200 disabled:opacity-50">← Volver</button>
          <button onClick={autorizar} disabled={trabajando || !correo.trim() || !clave}
                  className="min-h-12 rounded-xl bg-negro text-champagne font-semibold active:opacity-90 disabled:opacity-40 leading-tight px-2">
            {trabajando ? 'Comprobando…' : (op.si ?? 'Autorizar')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
