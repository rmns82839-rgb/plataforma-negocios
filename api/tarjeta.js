// Ruta del servidor (Vercel): /api/tarjeta?slug=mi-tienda → imagen 1200×630 con el logo de la tienda (para la vista previa del enlace).
// Si la tienda no tiene logo, se manda a la tarjeta de Matriz.
import { slugValido } from './_manifest.js'
import { configSupabase, traerNegocio } from './manifest.js'
import { dibujarTarjeta } from './_icono.js'

const RUTA_FOTO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[\w.\/-]{1,200}$/
const RUTA_LOGO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/marca\/[\w.-]{1,120}$/

export default async function handler(req, res) {
  const slug = String(req.query?.slug || '').toLowerCase()
  const sinLogo = () => { res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600'); res.statusCode = 302; res.setHeader('Location', '/compartir-matriz.jpg'); return res.end() }
  if (!slugValido(slug)) return sinLogo()
  const cfg = configSupabase()
  if (!cfg.base || !cfg.clave) return sinLogo()
  try {
    const n = await traerNegocio(slug, cfg)
    const ruta = n && (n.logo || n.icono)
    if (!ruta || !RUTA_LOGO.test(ruta)) return sinLogo()
    const r = await fetch(`${cfg.base}/storage/v1/object/public/negocios/${ruta}`)
    if (!r.ok || Number(r.headers.get('content-length') || 0) > 4_000_000) return sinLogo()
    const logo = Buffer.from(await r.arrayBuffer())
    const fotos = await fotosDeProductos(slug, cfg, n)
    const jpg = await dibujarTarjeta({ logo, fotos })
    res.setHeader('Content-Type', 'image/jpeg')
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800')
    return res.status(200).send(jpg)
  } catch { return sinLogo() }
}

// Hasta 3 fotos de productos (primero los más vendidos). Si algo falla, la tarjeta sale solo con el logo.
async function fotosDeProductos(slug, cfg, n) {
  try {
    if (Array.isArray(n.modulos) && !(n.modulos.includes('catalogo_publico') && n.modulos.includes('productos'))) return []
    const r = await fetch(`${cfg.base}/rest/v1/rpc/catalogo_tienda`, {
      method: 'POST', headers: { apikey: cfg.clave, Authorization: `Bearer ${cfg.clave}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: slug }),
    })
    if (!r.ok) return []
    const c = await r.json()
    const prods = Array.isArray(c?.productos) ? c.productos : []
    const orden = new Map((c?.mas_vendidos || []).map((id, i) => [id, i]))
    const rutas = prods.filter((p) => p.disponible !== false && RUTA_FOTO.test(String(p.imagenes?.[0] || '')))
      .sort((a, b) => (orden.has(a.id) ? orden.get(a.id) : 99) - (orden.has(b.id) ? orden.get(b.id) : 99))
      .slice(0, 3).map((p) => p.imagenes[0])
    const bufs = await Promise.all(rutas.map(async (ruta) => {
      try {
        const f = await fetch(`${cfg.base}/storage/v1/object/public/negocios/${ruta}`)
        if (!f.ok || Number(f.headers.get('content-length') || 0) > 3_000_000) return null
        return Buffer.from(await f.arrayBuffer())
      } catch { return null }
    }))
    return bufs.filter(Boolean)
  } catch { return [] }
}
