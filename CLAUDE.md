# MARCA — contexto para Claude

Sistema de Ejecutiva Ambiental para proteger PDF (marca de agua, aplanado,
herramientas de páginas), emitir certificados con QR y verificarlos.
Todo en español; el usuario no es programador: explicar en lenguaje sencillo.

## Dónde vive

- **Producción:** cPanel, `www.ejecutivambiental.com` (comparte `public_html`
  con el WordPress de la empresa, que no se toca).
  - `/verificar/` verificador público (destino de los QR).
  - `/panel/` panel con inicio de sesión propio (PHP).
  - `/marca/` recursos compartidos (`config.js`, `vendor/`, `fuentes/`).
- **Código:** `sitio/` se publica tal cual; `despliegue/desplegar.sh` lo copia
  (vía `.cpanel.yml`) y nunca toca nada fuera de esas tres carpetas.
- **Usuarios del panel:** `~/marca-datos/` en el servidor (fuera de
  `public_html`): `usuarios.json`, `intentos.json`, `sesiones/`. Nunca en el
  repositorio.
- **Supabase** (`ejecutiva-verificacion`): folios, revisiones y verificación.
  Sólo se usa para registrar certificados con QR y para el verificador. Una
  automatización del usuario lo mantiene activo (no se pausa).

## Nunca

- Borrar `index.html` ni `verificar.html` de la raíz, apagar GitHub Pages ni
  borrar el repositorio: los QR impresos antes del 1-dic-2026 apuntan a
  `yoeduwin.github.io/marca/verificar.html` y esos archivos los redirigen.
- Cambiar `VERIFY_BASE_URL` sin dejar redirección: un QR impreso no se corrige.
- Poner la llave `service_role` de Supabase en el código.
- Reescribir historia (`push --force`) en ramas con pull request.

## Cómo se trabaja

1. Rama de trabajo → pull request → el usuario pide fusionar («sí,
   fusiónalo») → fusionar a `main`.
2. Publicar: el usuario (o su extensión Claude in Chrome) hace en cPanel →
   Git Version Control → Update from Remote → Deploy HEAD Commit.
3. Cada cambio visible agrega una entrada a `CHANGELOG.md` en el mismo pull
   request, y actualiza los **Pendientes** de ese archivo.
4. Probar antes de proponer: `php -S` con el despliegue simulado en una
   carpeta temporal (`HOME=<tmp> bash despliegue/desplegar.sh <tmp>/public_html`)
   y Playwright con la CSP de los `.htaccess`.

## Referencias

- `CHANGELOG.md` — qué cambió y qué falta.
- `MIGRACION_CPANEL.md` — publicación, acceso al panel, operación diaria y
  análisis Supabase vs. hosting.
- `INTEGRACION_ACCESO_QR.md` — acceso al informe desde el QR.
- `README.md` — estructura, folios y orden de los scripts SQL.
