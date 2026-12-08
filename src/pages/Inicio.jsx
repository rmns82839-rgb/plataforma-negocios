import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ir } from '../lib/ruta'
import { Btn, Aviso, PiePlataforma } from '../tienda/ui'
import MarcaMatriz from '../tienda/MarcaMatriz'

const ROL = { dueno: 'Dueño', cajero: 'Cajero', soporte: 'Soporte (solo lectura)' }

const fechaCorta = (iso) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })

function Dato({ n, t }) {
  return (
    <div className="grid min-h-[84px] content-center rounded-2xl bg-white p-3 text-center shadow-sm">
      <p className="text-3xl font-bold leading-none">{n}</p>
      <p className="mt-1 text-base leading-tight text-tinta/70">{t}</p>
    </div>
  )
}

// Cómo va la plataforma: cuántos negocios hay, cuántos cupos de lanzamiento se han usado y los últimos que entraron.
function ResumenAdmin({ r }) {
  const promo = r.promo
  return (
    <div className="space-y-3 pt-2">
      <div className="grid grid-cols-3 gap-2">
        <Dato n={r.negocios} t="Negocios" />
        <Dato n={r.publicados} t="Publicados" />
        <Dato n={r.solicitudes_pendientes} t="Por revisar" />
      </div>
      {promo && (
        <p className="rounded-2xl bg-white p-3 text-center text-base leading-snug shadow-sm">
          🎁 Cupos de lanzamiento: <b>{promo.usados} de {promo.cupos}</b> usados{promo.activa ? '' : ' (oferta apagada)'}
        </p>
      )}
      {r.ultimos?.length > 0 && (
        <div className="rounded-2xl bg-white p-3 shadow-sm">
          <h3 className="mb-2 text-lg font-bold leading-tight">Últimos negocios que entraron</h3>
          <ul className="divide-y divide-black/5">
            {r.ultimos.map((n) => (
              <li key={n.id} className="grid grid-cols-[1fr_auto] items-center gap-3 py-2">
                <button type="button" onClick={() => ir(`/t/${n.slug}/panel`)} className="min-w-0 text-left">
                  <span className="block break-words text-base font-semibold leading-tight">{n.nombre}</span>
                  <span className="block text-sm leading-tight text-tinta/60">{n.plan}{n.publicada ? ' · publicado' : ' · sin publicar'}{n.gratis_hasta ? ' · regalo' : ''}</span>
                </button>
                <span className="text-sm text-tinta/60">{fechaCorta(n.creado_en)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export default function Inicio() {
  const [negocios, setNegocios] = useState(null)
  const [error, setError] = useState('')
  const [admin, setAdmin] = useState(false)
  const [pendientes, setPendientes] = useState(0)
  const [resumen, setResumen] = useState(null)

  useEffect(() => {
    supabase.rpc('mis_negocios').then(({ data, error }) => {
      if (error) setError('No se pudieron cargar tus negocios'); else setNegocios(data)
    })
    supabase.rpc('soy_administrador_plataforma').then(({ data }) => {
      if (data !== true) return
      setAdmin(true)
      supabase.rpc('listar_solicitudes_negocio', { p_estado: 'pendiente' }).then(({ data: l }) => setPendientes(Array.isArray(l) ? l.length : 0))
      supabase.rpc('resumen_plataforma').then(({ data: r }) => { if (r && typeof r === 'object') setResumen(r) })
    })
  }, [])

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 text-lg">
      <div className="mb-8"><MarcaMatriz tamano={56} /></div>
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Mis tiendas</h1>
        <div className="w-32"><Btn variante="suave" onClick={() => supabase.auth.signOut()}>Salir</Btn></div>
      </div>
      {admin && (
        <section className="mb-6 space-y-3 rounded-2xl border-2 border-principal/20 bg-principal/5 p-5">
          <h2 className="text-2xl font-bold leading-tight">Administración de la plataforma</h2>
          <p className="text-base leading-snug text-tinta/70">Tus tiendas están abajo. Las demás tiendas las puedes ver, solo para consultar.</p>
          <Btn onClick={() => ir('/admin')}>🔔 Centro de control (avisos en vivo)</Btn>
          <Btn onClick={() => ir('/solicitudes')}>Solicitudes de negocios{pendientes > 0 ? ` (${pendientes} por revisar)` : ''}</Btn>
          {resumen && <ResumenAdmin r={resumen} />}
        </section>
      )}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {!negocios && !error && <p className="py-10 text-center text-xl text-tinta/60">Cargando…</p>}
      {negocios?.length === 0 && !admin && <Aviso>Tu usuario todavía no está asociado a ninguna tienda. Pídele al administrador que te agregue.</Aviso>}
      <div className="grid gap-4 sm:grid-cols-2">
        {negocios?.map((n) => (
          <section key={n.negocio_id} className="flex flex-col justify-between gap-4 rounded-2xl border-2 border-black/5 bg-white p-5 shadow-sm">
            <div>
              <h2 className="break-words text-2xl font-bold leading-tight">{n.nombre_comercial}</h2>
              <p className="text-lg text-tinta/60">{ROL[n.rol] || n.rol}</p>
            </div>
            <Btn onClick={() => ir(`/t/${n.slug}/panel`)}>Abrir mi panel</Btn>
          </section>
        ))}
      </div>
      <PiePlataforma />
    </main>
  )
}
