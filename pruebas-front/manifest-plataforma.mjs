// El manifiesto de la plataforma hace que «Descargar la app» instale de un toque en Android/Chrome.
import assert from 'node:assert/strict'
import fs from 'node:fs'
let n = 0; const t = (nom, fn) => { fn(); n++; console.log('✓', nom) }
const m = JSON.parse(fs.readFileSync(new URL('../public/manifest-matriz.webmanifest', import.meta.url), 'utf8'))
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
t('index.html enlaza el manifiesto de la plataforma', () => assert.match(html, /<link rel="manifest" href="\/manifest-matriz\.webmanifest"/))
t('es instalable: nombre, start_url, standalone', () => { assert.ok(m.name && m.short_name); assert.equal(m.start_url, '/'); assert.equal(m.display, 'standalone') })
t('trae íconos 192, 512 y maskable que existen en /public', () => {
  assert.ok(m.icons.some((i) => i.sizes === '192x192') && m.icons.some((i) => i.sizes === '512x512') && m.icons.some((i) => i.purpose === 'maskable'))
  for (const i of m.icons) assert.ok(fs.existsSync(new URL('../public' + i.src, import.meta.url)), i.src)
})
console.log(`\n${n}/${n} pruebas correctas`)
