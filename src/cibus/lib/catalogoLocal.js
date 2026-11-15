// Copia de los productos activos en el equipo: así la caja sigue escaneando y buscando sin internet.
// Para no gastar datos, la copia se mantiene por CAMBIOS: se baja el catálogo completo la primera vez (y una vez al día, por seguridad)
// y después solo los productos que cambiaron (columna actualizado_en, SQL 63). Sin esa columna funciona como antes (baja todo).
import { supabase } from './supabase'
import { traerTodo } from './traerTodo'
import { guardarCatalogo, leerCatalogo, esErrorDeRed } from './offline'
import { coincide, ordenarPorInicio } from './buscar'
import { fusionar, marcaMax } from './fusionarCatalogo'

let memoria = null
let marca = null          // la modificación más reciente que ya tenemos
let completaEn = 0        // cuándo se bajó el catálogo completo por última vez
const SOLAPE = 3 * 60000                 // se pide un poco hacia atrás por si alguna transacción tardó en confirmarse
const COMPLETA_CADA = 24 * 3600000

const guardar = (l) => guardarCatalogo(l, { marca, completaEn })

async function cargar() {
  if (memoria) return
  const g = await leerCatalogo()
  memoria = g?.lista ?? []
  marca = g?.marca ?? null
  completaEn = g?.completaEn ?? 0
}

async function descargaCompleta() {
  const { data, error } = await traerTodo(() => supabase.from('productos').select('*').eq('activo', true).order('id'))
  if (error || !data) return false
  memoria = data
  marca = marcaMax(data)
  completaEn = Date.now()
  await guardar(data)
  return true
}

/** Deja la copia al día. Si no hay internet no hace nada. */
export async function actualizarCatalogo() {
  await cargar()
  if (!(memoria.length > 0 && marca && Date.now() - completaEn < COMPLETA_CADA)) return descargaCompleta()
  // Una consulta que solo cuenta (no baja filas): si la cantidad no coincide, algo se borró o se creó y se baja todo
  const { count, error: e0 } = await supabase.from('productos').select('id', { count: 'exact', head: true }).eq('activo', true)
  if (e0) return false
  const desde = new Date(Date.parse(marca) - SOLAPE).toISOString()
  const { data, error } = await traerTodo(() => supabase.from('productos').select('*').gt('actualizado_en', desde).order('actualizado_en').order('id'))
  if (error || !data) return descargaCompleta()          // p. ej. todavía sin la columna (SQL 63): como antes
  const nueva = fusionar(memoria, data)
  if (count != null && nueva.length !== count) return descargaCompleta()
  memoria = nueva
  marca = marcaMax(data) ?? marca
  await guardar(memoria)
  return true
}

const lista = async () => { await cargar(); return memoria }

export const hayCatalogoLocal = async () => (await lista()).length > 0
export const productoPorCodigo = async (codigo) => (await lista()).find(p => p.codigo === codigo) ?? null
export const productosPorIds = async (ids) => { const s = new Set(ids); return (await lista()).filter(p => s.has(p.id)) }
export async function buscarPorNombre(q, max = 40) {
  return ordenarPorInicio((await lista()).filter(p => coincide([p.nombre, p.codigo], q)), q).slice(0, max)
}

/** Un producto creado sin internet: queda en la copia para poder escanearlo y venderlo ya. */
export async function agregarProductoLocal(p) {
  const l = await lista()
  const i = l.findIndex(x => x.id === p.id)
  if (i >= 0) l[i] = p; else l.push(p)
  await guardar(l)
}

/** Después de una venta guardada sin internet, el stock local baja para no vender de más. */
export async function descontarStockLocal(lineas) {
  const l = await lista()
  for (const { producto, cantidad } of lineas) {
    const p = l.find(x => x.id === producto.id)
    if (p && !p.es_kit) p.stock = Number(p.stock) - Number(cantidad)
  }
  await guardar(l)
}

export { esErrorDeRed }
