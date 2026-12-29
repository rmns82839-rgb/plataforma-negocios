// Más → Modo oscuro del panel: enciende o apaga el tema oscuro en Caja y Fiados (solo en este celular).
import { usePanelOscuro, fijarPanelOscuro } from '../lib/panelOscuro'

export default function ModoOscuroPanel() {
  const oscuro = usePanelOscuro()
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
      <p className="text-base font-semibold break-words">Modo oscuro del panel</p>
      <p className="text-sm text-slate-500">Pone Caja y Fiados en tema oscuro, con brillo cian. Es solo para este celular: no cambia nada para tu equipo ni para tus clientes. Las demás pantallas siguen como están.</p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Modo del panel">
        {[[false, 'Claro (como siempre)'], [true, 'Oscuro']].map(([v, t]) => (
          <button key={t} role="radio" aria-checked={oscuro === v} onClick={() => fijarPanelOscuro(v)}
            className={`min-h-14 rounded-xl px-3 text-base font-semibold break-words ${oscuro === v ? 'bg-marca text-white' : 'bg-slate-100 text-slate-600'}`}>{t}</button>
        ))}
      </div>
    </div>
  )
}
