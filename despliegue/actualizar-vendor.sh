#!/usr/bin/env bash
# Descarga las librerías y fuentes que MARCA sirve desde tu propio hosting
# (sitio/marca/vendor y sitio/marca/fuentes) y comprueba su huella SHA-256.
#
# Se ejecuta en tu computadora, NO en cPanel, y sólo cuando quieras cambiar
# de versión. Para actualizar una librería:
#   1. cambia su versión aquí abajo (también en la ruta de la carpeta);
#   2. ejecuta:  bash despliegue/actualizar-vendor.sh --nuevo
#   3. cambia la ruta en sitio/panel/index.html o sitio/verificar/index.html;
#   4. prueba el panel y el verificador, y confirma el cambio en Git.
# Sin --nuevo, el script falla si un archivo descargado no coincide con la
# huella registrada en despliegue/vendor.sha256 (protección contra un CDN
# alterado).
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$RAIZ/sitio/marca"
SUMAS="$RAIZ/despliegue/vendor.sha256"
JSD=https://cdn.jsdelivr.net/npm
CDNJS=https://cdnjs.cloudflare.com/ajax/libs

# destino (relativo a sitio/marca)          origen
ARCHIVOS=(
  "vendor/pdf-lib-1.17.1/pdf-lib.min.js       $CDNJS/pdf-lib/1.17.1/pdf-lib.min.js"
  "vendor/pdf-lib-1.17.1/LICENSE.md           $JSD/pdf-lib@1.17.1/LICENSE.md"
  "vendor/qrcode-generator-1.4.4/qrcode.min.js $CDNJS/qrcode-generator/1.4.4/qrcode.min.js"
  # qrcode.js sin minificar: es el archivo que lleva el aviso de licencia MIT.
  "vendor/qrcode-generator-1.4.4/qrcode.js    $JSD/qrcode-generator@1.4.4/qrcode.js"
  "vendor/pdfjs-3.11.174/pdf.min.js           $CDNJS/pdf.js/3.11.174/pdf.min.js"
  "vendor/pdfjs-3.11.174/pdf.worker.min.js    $CDNJS/pdf.js/3.11.174/pdf.worker.min.js"
  "vendor/pdfjs-3.11.174/LICENSE              $JSD/pdfjs-dist@3.11.174/LICENSE"
  "vendor/supabase-js-2.120.0/supabase.js     $JSD/@supabase/supabase-js@2.120.0/dist/umd/supabase.js"
  "vendor/supabase-js-2.120.0/LICENSE         $JSD/@supabase/supabase-js@2.120.0/LICENSE"
  "fuentes/montserrat-5.3.0/montserrat-latin-wght-normal.woff2 $JSD/@fontsource-variable/montserrat@5.3.0/files/montserrat-latin-wght-normal.woff2"
  "fuentes/montserrat-5.3.0/OFL.txt           $JSD/@fontsource-variable/montserrat@5.3.0/LICENSE"
)

for linea in "${ARCHIVOS[@]}"; do
  read -r ruta url <<<"$linea"
  mkdir -p "$DEST/$(dirname "$ruta")"
  echo "↓ $ruta"
  curl -fsSL --retry 3 -o "$DEST/$ruta" "$url"
done

cd "$DEST"
if [[ "${1:-}" == "--nuevo" ]]; then
  find vendor fuentes -type f | LC_ALL=C sort | xargs sha256sum > "$SUMAS"
  echo "Huellas registradas en despliegue/vendor.sha256"
else
  sha256sum -c --quiet "$SUMAS"
  echo "Todas las huellas coinciden."
fi
