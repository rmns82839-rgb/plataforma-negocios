// Dibuja el ícono PNG de la app de una tienda: su logo sobre blanco, o —si no subió logo— la marca Matriz sobre el color de la tienda.
import sharp from 'sharp'

export const TAMANOS = [180, 192, 512]
const HEX = /^#[0-9A-Fa-f]{6}$/

// Marca Matriz en dorado, para las tiendas que todavía no tienen logo
const ISOTIPO = (px) => `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 100 100"><defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#fff"/><polygon points="50,52 46,0 78,0" fill="#000"/></mask></defs><path mask="url(#m)" fill="#E9D29B" fill-rule="evenodd" d="M50 12a40 40 0 1 1 0 80a40 40 0 1 1 0-80zM47 18a34 34 0 1 0 0 68a34 34 0 1 0 0-68z"/><path fill="#E9D29B" d="M56 27C68 41 66 62 44 77C36 58 42 38 56 27Z"/></svg>`

// logo: Buffer o null. mascara = ícono "maskable" (más margen, para que el celular lo recorte en círculo sin cortar el logo)
export async function dibujarIcono({ logo, color, size, mascara = false }) {
  if (!TAMANOS.includes(size)) throw new Error('Tamaño no permitido')
  const fondo = HEX.test(color || '') ? color : '#0B0B0C'
  const margen = Math.round(size * (mascara ? 0.22 : 0.1))
  const interior = size - margen * 2
  if (logo) {
    const dentro = await sharp(logo, { failOn: 'none' }).rotate().resize(interior, interior, { fit: 'inside', background: '#FFFFFF' }).png().toBuffer()
    return sharp({ create: { width: size, height: size, channels: 4, background: '#FFFFFF' } }).composite([{ input: dentro, gravity: 'center' }]).png({ compressionLevel: 9 }).toBuffer()
  }
  const marca = await sharp(Buffer.from(ISOTIPO(interior))).png().toBuffer()
  return sharp({ create: { width: size, height: size, channels: 4, background: fondo } }).composite([{ input: marca, gravity: 'center' }]).png({ compressionLevel: 9 }).toBuffer()
}

// Tarjeta 1200×630 para la vista previa del enlace.
//  · Sin fotos: el logo entero y centrado sobre blanco.
//  · Con fotos de productos (1 a 3): el logo en un panel a la izquierda y las fotos a la derecha, para que llame la atención.
export async function dibujarTarjeta({ logo, fotos = [] }) {
  const W = 1200, H = 630, m = 70
  const lista = fotos.filter(Boolean).slice(0, 3)
  const base = (w, h) => sharp(logo, { failOn: 'none' }).rotate().resize(w, h, { fit: 'inside', background: '#FFFFFF' }).flatten({ background: '#FFFFFF' }).png().toBuffer()
  if (!lista.length) {
    const dentro = await base(W - m * 2, H - m * 2)
    return sharp({ create: { width: W, height: H, channels: 3, background: '#FFFFFF' } }).composite([{ input: dentro, gravity: 'center' }]).jpeg({ quality: 86, mozjpeg: true }).toBuffer()
  }
  const PANEL = 460, G = 6, X0 = PANEL + G, AN = W - X0                       // panel del logo | fotos
  const corte = (buf, w, h) => sharp(buf, { failOn: 'none' }).rotate().resize(w, h, { fit: 'cover', position: 'attention' }).jpeg({ quality: 86 }).toBuffer()
  const piezas = []
  const logoDentro = await base(PANEL - 80, H - 160)
  piezas.push({ input: logoDentro, left: 40, top: Math.round((H - (await sharp(logoDentro).metadata()).height) / 2) })
  let cajas
  if (lista.length === 1) cajas = [[X0, 0, AN, H]]
  else if (lista.length === 2) { const a = Math.floor((AN - G) / 2); cajas = [[X0, 0, a, H], [X0 + a + G, 0, AN - a - G, H]] }
  else { const a = Math.floor((AN - G) * 0.58), b = AN - G - a, h1 = Math.floor((H - G) / 2); cajas = [[X0, 0, a, H], [X0 + a + G, 0, b, h1], [X0 + a + G, h1 + G, b, H - h1 - G]] }
  for (let k = 0; k < cajas.length; k++) {
    const [x, y, w, h] = cajas[k]
    piezas.push({ input: await corte(lista[k], w, h), left: x, top: y })
  }
  return sharp({ create: { width: W, height: H, channels: 3, background: '#FFFFFF' } }).composite(piezas).jpeg({ quality: 84, mozjpeg: true }).toBuffer()
}
