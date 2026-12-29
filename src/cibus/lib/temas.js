// Temas visuales de la tienda pública. Cada negocio tiene uno: el que escoge su dueño en «Mi negocio»,
// o, si no escogió, el que corresponde a su tipo de negocio. Neo (oscuro) es solo para celulares y tecnología.
import { useNegocioPublico } from './useNegocioPublico'

export const TEMAS = [
  { id: 'neo',      nombre: 'Neo',      para: 'Celulares y tecnología', fondo: '#0a1428', borde: '#38bdf8', texto: '#e0f2fe' },
  { id: 'elegante', nombre: 'Elegante', para: 'Ropa y diseño',          fondo: '#faf7f2', borde: '#1f1b16', texto: '#1f1b16' },
  { id: 'calido',   nombre: 'Cálido',   para: 'Tiendas, panadería y miscelánea', fondo: '#fff4e0', borde: '#e0762b', texto: '#5a2a0a' },
  { id: 'taller',   nombre: 'Taller',   para: 'Ferretería y repuestos', fondo: '#e9edf1', borde: '#f59e0b', texto: '#1c2733' },
  { id: 'natural',  nombre: 'Natural',  para: 'Veterinaria y papelería', fondo: '#eaf6ee', borde: '#2f9e6b', texto: '#12402b' },
  { id: 'artesanal', nombre: 'Artesanal', para: 'Muebles y artesanías',  fondo: '#f3e8d6', borde: '#9a6b3c', texto: '#3d2a15' },
  { id: 'clasico',  nombre: 'Clásico',  para: 'Claro y sencillo',       fondo: '#f7f4ec', borde: '#b08d57', texto: '#1b1b1f' },
]

export const TEMA_POR_TIPO = {
  tecnologia: 'neo', ropa: 'elegante', diseno: 'elegante',
  tienda: 'calido', mixto: 'calido', panaderia: 'calido', miscelanea: 'calido',
  ferreteria: 'taller', repuestos: 'taller',
  veterinaria: 'natural', papeleria: 'natural',
  muebles: 'artesanal', artesanias: 'artesanal',
}

const IDS = new Set(TEMAS.map(t => t.id))

/** El tema de un negocio: el que escogió el dueño o, si no, el de su tipo. */
export const temaDe = (n) => (n && IDS.has(n.tema) ? n.tema : TEMA_POR_TIPO[n?.tipo] ?? 'clasico')

/** Tema de la tienda pública que se está viendo. */
export function useTema() {
  const n = useNegocioPublico()
  const id = n ? temaDe(n) : 'clasico'
  return { id, neo: id === 'neo' }
}
