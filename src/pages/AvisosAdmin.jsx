// Tarjeta para que el administrador active los avisos de nuevas solicitudes en este celular.
import { useEffect, useState } from 'react'
import { estadoAvisosAdmin, activarAvisosAdmin, desactivarAvisosAdmin } from '../lib/avisosAdmin'
import { Btn, Aviso } from '../tienda/ui'

export default function AvisosAdmin() {
  const [estado, setEstado] = useState(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { estadoAvisosAdmin().then(setEstado) }, [])
  async function hacer(f) {
    setOcupado(true); setError('')
    try { await f(); setEstado(await estadoAvisosAdmin()) } catch (e) { setError(e.message || 'No se pudo') }
    setOcupado(false)
  }
  if (!estado || estado === 'sin_llave' || estado === 'no_soportado') return null
  return (
    <section className="mb-5 space-y-3 rounded-2xl border-2 border-black/5 bg-white p-4">
      <h2 className="break-words text-xl font-bold leading-tight">🔔 Avisos de nuevas solicitudes</h2>
      {estado === 'activo' ? (
        <>
          <p className="leading-snug text-tinta/70">Este celular recibe una notificación cada vez que alguien pide registrar su negocio.</p>
          <Btn variante="suave" disabled={ocupado} onClick={() => hacer(desactivarAvisosAdmin)}>Quitar los avisos de este celular</Btn>
        </>
      ) : estado === 'ios_instalar' ? (
        <p className="leading-snug text-tinta/70">En iPhone, primero instala la app: en Safari toca Compartir y luego «Agregar a pantalla de inicio». Después ábrela desde el ícono y activa los avisos aquí.</p>
      ) : estado === 'bloqueado' ? (
        <p className="leading-snug text-tinta/70">Las notificaciones están bloqueadas en este navegador. Actívalas en los permisos del sitio y vuelve a entrar.</p>
      ) : (
        <>
          <p className="leading-snug text-tinta/70">Entérate al instante cuando un negocio envíe sus datos para registrarse, sin tener que abrir la bandeja.</p>
          <Btn disabled={ocupado} onClick={() => hacer(activarAvisosAdmin)}>{ocupado ? 'Activando…' : 'Activar avisos en este celular'}</Btn>
        </>
      )}
      {error && <Aviso tipo="error">{error}</Aviso>}
    </section>
  )
}
