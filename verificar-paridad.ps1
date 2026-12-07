# Compara las dos apps: cada funcion debe estar en las dos. Uso (desde cualquier carpeta):
#   powershell -ExecutionPolicy Bypass -File verificar-paridad.ps1
param(
  [string]$Plataforma = "C:\plataforma-negocios",
  [string]$Nelson = "C:\tienda-barrio"
)
$funciones = @(
  @("Cierre de sesion por inactividad (elegible)", "cierreMin"),
  @("Compra por gramos en la tienda publica", "esKilo"),
  @("Buscador de la tienda ordenado (empieza igual primero)", "ordenarCatalogo"),
  @("Boton Avisar por WhatsApp (pedido en proceso)", "Avisar por WhatsApp"),
  @("Reversa de venta sin mezclar con la venta abierta", "hayCupo"),
  @("Cobrar en Caja sin bloqueo (venta en espera)", "ventaEnEspera"),
  @("Aviso claro y rojo si no pasa a la Caja", "avisarCaja"),
  @("Domicilio: buscar cliente y datos automaticos", "cajaDomicilio")
)
function Tiene($raiz, $texto) {
  $src = Join-Path $raiz "src"
  if (-not (Test-Path $src)) { return "SIN CARPETA" }
  $r = Get-ChildItem -Path $src -Recurse -Include *.js,*.jsx -File | Select-String -SimpleMatch -Pattern $texto -List
  if ($r) { return "OK" } else { return "FALTA" }
}
Write-Host ""
Write-Host ("{0,-58} {1,-12} {2,-12}" -f "FUNCION", "PLATAFORMA", "NELSON")
Write-Host ("-" * 84)
$faltan = 0
foreach ($f in $funciones) {
  $a = Tiene $Plataforma $f[1]
  $b = Tiene $Nelson $f[1]
  if ($a -ne "OK" -or $b -ne "OK") { $faltan++ }
  $color = "Green"; if ($a -ne "OK" -or $b -ne "OK") { $color = "Red" }
  Write-Host ("{0,-58} {1,-12} {2,-12}" -f $f[0], $a, $b) -ForegroundColor $color
}
Write-Host ""
if ($faltan -eq 0) { Write-Host "LAS DOS APPS TIENEN TODAS LAS FUNCIONES" -ForegroundColor Green } else { Write-Host "$faltan funcion(es) con FALTA: instala el zip que corresponde y vuelve a correr esto." -ForegroundColor Red }
