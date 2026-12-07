// Dos listas: primero el departamento (Bogotá D.C., Cundinamarca, Atlántico) y luego la ciudad o localidad. «Otra ciudad» permite escribir cualquiera. Entrega siempre un texto.
import { useState } from 'react'
import { GRUPOS_CIUDADES, ciudadDeLista } from '../lib/ciudades'

const OTRA = '__otra'
const grupoDe = (ciudad) => GRUPOS_CIUDADES.find((g) => g.ciudades.includes(ciudad))?.grupo || ''

export default function SelectorCiudad({ value, onChange, className = '', maxLength = 60 }) {
  const enLista = ciudadDeLista(value)
  const [otra, setOtra] = useState(Boolean(value) && !enLista)
  const [depto, setDepto] = useState(() => (Boolean(value) && !enLista ? OTRA : grupoDe(enLista)))
  const grupo = GRUPOS_CIUDADES.find((g) => g.grupo === depto)
  return (
    <div className="space-y-2">
      <select value={depto} aria-label="Departamento" className={className}
        onChange={(e) => { const v = e.target.value; setDepto(v); setOtra(v === OTRA); onChange('') }}>
        <option value="">Elige tu departamento</option>
        {GRUPOS_CIUDADES.map((g) => <option key={g.grupo} value={g.grupo}>{g.grupo}</option>)}
        <option value={OTRA}>Otro departamento…</option>
      </select>
      {grupo && (
        <select value={enLista && grupo.ciudades.includes(enLista) ? enLista : ''} aria-label="Ciudad" className={className} onChange={(e) => onChange(e.target.value)}>
          <option value="">{grupo.grupo.startsWith('Bogotá') ? 'Elige tu localidad' : 'Elige tu ciudad'}</option>
          {grupo.ciudades.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      )}
      {otra && <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} placeholder="Escribe tu ciudad" aria-label="Escribe tu ciudad" className={className} />}
    </div>
  )
}
