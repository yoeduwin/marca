#!/bin/bash
# =========================================================================
# Despliegue de MARCA en cPanel
# =========================================================================
# Lo ejecuta cPanel («Git Version Control» → Deploy HEAD Commit) a través de
# .cpanel.yml. Copia sitio/marca, sitio/verificar y sitio/panel a la carpeta
# pública del dominio, SIN tocar nada más de esa carpeta (el resto del sitio
# web de la empresa queda intacto).
#
# Uso:  bash despliegue/desplegar.sh /home/USUARIO/public_html
#
# Antes de cambiar cualquier cosa comprueba que:
#   · la carpeta destino existe;
#   · ninguna de las tres carpetas pertenece a otra cosa (si existe, debe
#     llevar la marca .marca-desplegado o estar vacía);
#   · existe el archivo de contraseñas del panel (cPanel → Privacidad del
#     directorio). Sin él el panel quedaría inaccesible, así que se detiene.
# Si algo falla, el sitio publicado se queda como estaba.
set -euo pipefail

ORIGEN="$(cd "$(dirname "$0")/.." && pwd)/sitio"
DESTINO="${1:-}"
MARCADOR=.marca-desplegado
CARPETAS=(marca verificar panel)

fallar() { echo "ERROR: $*" >&2; exit 1; }

[ -n "$DESTINO" ] || fallar "indica la carpeta pública del dominio (p. ej. \$HOME/public_html)."
DESTINO="${DESTINO%/}"
[ -d "$DESTINO" ] || fallar "no existe la carpeta destino $DESTINO."
for c in "${CARPETAS[@]}"; do
  [ -d "$ORIGEN/$c" ] || fallar "falta $ORIGEN/$c en el repositorio."
done

# Archivo de contraseñas que crea cPanel → Privacidad del directorio para
# <carpeta pública>/panel. cPanel lo guarda en ~/.htpasswds/<ruta>/passwd.
RELATIVA="${DESTINO#"$HOME"/}"
[ "$RELATIVA" != "$DESTINO" ] || fallar "el destino debe estar dentro de $HOME."
PASSWD="$HOME/.htpasswds/$RELATIVA/panel/passwd"
if [ ! -s "$PASSWD" ]; then
  fallar "no existe $PASSWD.
  Crea primero la carpeta $DESTINO/panel (vacía) y, en cPanel → Privacidad
  del directorio → $RELATIVA/panel, activa la protección y crea al menos un
  usuario. Después vuelve a desplegar. Ver MIGRACION_CPANEL.md, paso 3."
fi

for c in "${CARPETAS[@]}"; do
  if [ -e "$DESTINO/$c" ] && [ ! -e "$DESTINO/$c/$MARCADOR" ]; then
    otros="$(find "$DESTINO/$c" -mindepth 1 -maxdepth 1 ! -name .htaccess -print -quit)"
    [ -z "$otros" ] || fallar "$DESTINO/$c ya existe y no es de MARCA. No se toca; renómbrala o muévela."
  fi
done

# Copia cada carpeta junto a la publicada y la intercambia al final, para que
# nunca se sirva una carpeta a medio copiar.
for c in "${CARPETAS[@]}"; do
  nueva="$DESTINO/.$c.nueva"
  vieja="$DESTINO/.$c.vieja"
  rm -rf "$nueva" "$vieja"
  cp -R "$ORIGEN/$c" "$nueva"

  if [ "$c" = panel ]; then
    sed "s#__PASSWD__#$PASSWD#" "$nueva/.htaccess.plantilla" > "$nueva/.htaccess"
    rm -f "$nueva/.htaccess.plantilla"
  fi

  date -u +"%Y-%m-%dT%H:%M:%SZ" > "$nueva/$MARCADOR"
  find "$nueva" -type d -exec chmod 755 {} +
  find "$nueva" -type f -exec chmod 644 {} +

  if [ -e "$DESTINO/$c" ]; then mv "$DESTINO/$c" "$vieja"; fi
  mv "$nueva" "$DESTINO/$c"
  rm -rf "$vieja"
  echo "✓ $c publicado en $DESTINO/$c"
done

echo "Despliegue terminado."
