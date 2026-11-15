// Ayudas puras de la copia local de productos (archivo .js aparte por el Fast Refresh de Vite).

/** La marca de «última modificación» más reciente de unas filas (texto tal como vino de la base), o null. */
export function marcaMax(filas) {
  let mejor = null, t = -Infinity
  for (const f of filas ?? []) {
    const x = f?.actualizado_en ? Date.parse(f.actualizado_en) : NaN
    if (Number.isFinite(x) && x >= t) { t = x; mejor = f.actualizado_en }
  }
  return mejor
}

/** Aplica los cambios a la lista: lo desactivado sale, lo nuevo entra y lo modificado se reemplaza. No toca la lista original. */
export function fusionar(lista, cambios) {
  const por = new Map((lista ?? []).map(p => [p.id, p]))
  for (const c of cambios ?? []) {
    if (c.activo === false) por.delete(c.id)
    else por.set(c.id, c)
  }
  return [...por.values()]
}
