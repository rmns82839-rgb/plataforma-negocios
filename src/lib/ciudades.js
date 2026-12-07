// Ciudades que se eligen de una lista (Atlántico, Bogotá con sus localidades y Cundinamarca). «Otra ciudad» permite escribir cualquiera.
export const ATLANTICO = [
  'Barranquilla', 'Baranoa', 'Campo de la Cruz', 'Candelaria', 'Galapa', 'Juan de Acosta', 'Luruaco', 'Malambo', 'Manatí',
  'Palmar de Varela', 'Piojó', 'Polonuevo', 'Ponedera', 'Puerto Colombia', 'Repelón', 'Sabanagrande', 'Sabanalarga',
  'Santa Lucía', 'Santo Tomás', 'Soledad', 'Suan', 'Tubará', 'Usiacurí',
]
export const LOCALIDADES_BOGOTA = [
  'Antonio Nariño', 'Barrios Unidos', 'Bosa', 'Chapinero', 'Ciudad Bolívar', 'Engativá', 'Fontibón', 'Kennedy', 'La Candelaria',
  'Los Mártires', 'Puente Aranda', 'Rafael Uribe Uribe', 'San Cristóbal', 'Santa Fe', 'Suba', 'Sumapaz', 'Teusaquillo',
  'Tunjuelito', 'Usaquén', 'Usme',
].map((l) => `Bogotá, ${l}`)
export const CUNDINAMARCA = [
  'Agua de Dios', 'Anapoima', 'Apulo', 'Arbeláez', 'Bojacá', 'Cajicá', 'Cáqueza', 'Chía', 'Chocontá', 'Choachí', 'Cogua', 'Cota',
  'El Rosal', 'Facatativá', 'Fómeque', 'Funza', 'Fusagasugá', 'Gachancipá', 'Girardot', 'Granada', 'Guaduas', 'Guasca', 'Guatavita',
  'La Calera', 'La Vega', 'Madrid', 'Mosquera', 'Nemocón', 'Nilo', 'Pacho', 'Ricaurte', 'San Francisco', 'Sasaima', 'Sesquilé',
  'Sibaté', 'Silvania', 'Soacha', 'Sopó', 'Suesca', 'Subachoque', 'Tabio', 'Tenjo', 'Tocaima', 'Tocancipá', 'Ubaté', 'Une',
  'Villapinzón', 'Villeta', 'Zipacón', 'Zipaquirá',
]
export const GRUPOS_CIUDADES = [
  { grupo: 'Bogotá D.C. (localidades)', ciudades: ['Bogotá', ...LOCALIDADES_BOGOTA] },
  { grupo: 'Cundinamarca', ciudades: CUNDINAMARCA },
  { grupo: 'Atlántico', ciudades: ATLANTICO },
]
export const CIUDADES = GRUPOS_CIUDADES.flatMap((g) => g.ciudades)
const clave = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
/** Si el texto es una ciudad de la lista (sin importar tildes o mayúsculas), devuelve su nombre oficial; si no, null. */
export const ciudadDeLista = (texto) => CIUDADES.find((c) => clave(c) === clave(texto)) || null
