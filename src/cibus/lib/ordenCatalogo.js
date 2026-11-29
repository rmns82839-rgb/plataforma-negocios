// Orden de los resultados del buscador de la tienda en línea (archivo .js aparte por el Fast Refresh de Vite).
// Lo que empieza con lo escrito va primero, luego lo que tiene una palabra que empieza así, luego lo demás;
// los agotados van al final y con 1 o 2 letras solo salen nombres que empiezan una palabra con eso ("qu" no trae "glibenCAmida").
import * as B from './buscar.js'

const evaluar = B.evaluar ?? ((campos, q) => {
  const t = B.puntaje(campos, q)
  return t === null || t === undefined ? null : { total: t, aprox: t >= 3 && String(q).trim().split(/\s+/).length === 1 }
})

/** @param filas productos ya filtrados con `coincide` @param consulta lo escrito @returns las mismas filas, mejor coincidencia primero */
export function ordenarCatalogo(filas, consulta) {
  const q = String(consulta ?? '').trim()
  if (!q) return filas
  const nq = B.normalizar(q)
  const corto = B.plegar(q).replace(/ /g, '').length < 3
  const ev = filas.map(f => ({ f, e: evaluar([f.nombre, f.categoria, f.descripcion], q), n: evaluar([f.nombre], q) })).filter(x => x.e)
  const hayExactos = ev.some(x => !x.e.aprox)          // lo que solo «se parece» (canela ~ panela) se esconde si hay algo escrito tal cual
  const rango = (x) => {
    const nom = B.normalizar(x.f.nombre)
    return (x.n ? x.n.total : 5 + x.e.total) + (nom.startsWith(nq) ? 0 : nom.includes(nq) ? 0.25 : 0.5) + (x.f.disponible === false ? 20 : 0)
  }
  return ev.filter(x => !(hayExactos && x.e.aprox)).filter(x => !corto || (x.n && x.n.total <= 1))
    .map(x => [rango(x), x.f])
    .sort((a, b) => a[0] - b[0] || String(a[1].nombre).localeCompare(String(b[1].nombre), 'es')).map(x => x[1])
}
