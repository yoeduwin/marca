# Bitácora de cambios — MARCA

Registro de lo que cambia en el sistema, del más reciente al más antiguo.
Cada entrada indica el pull request donde está el detalle completo
(`https://github.com/yoeduwin/marca/pull/<número>`).

**Cómo mantenerla:** cada pull request que cambie algo visible o de operación
agrega aquí una entrada en el mismo pull request. Los pendientes viven en la
sección de abajo y se tachan (se mueven a su entrada) al resolverse.

---

## Pendientes

- [ ] **Escanear el QR del primer documento real** emitido desde
  `www.ejecutivambiental.com` antes de entregarlo.
- [ ] **Quitar `https://yoeduwin.github.io/marca/`** de Supabase →
  Authentication → URL Configuration → Redirect URLs (recordatorio: 8 dic 2026).
- [ ] **Force HTTPS** en cPanel → Domains, después de confirmar en WordPress →
  Ajustes → Generales que ambas direcciones empiezan con `https://`
  (recordatorio: 8 dic 2026).
- [ ] **Correo propio (SMTP) en Supabase** con
  `notificaciones@ejecutivambiental.com` (recordatorio: 10 dic 2026).
- [ ] **HSTS**, sólo con Force HTTPS ya activo (recordatorio: 15 dic 2026).
- [ ] Opcional: **Montserrat en el certificado**. Hoy sale en Helvetica
  porque pdf-lib nunca cargó la fuente (falta fontkit); cambiarla modifica la
  apariencia del certificado.
- [ ] Opcional (decidido «por ahora no»): mover el panel de `/panel/` a
  `/marca/`.

---

## 2026-12-01

### Marca de agua para cualquier documento y Herramientas PDF — #36
- «Preliminar / Anexos» pasa a **«Documento con marca de agua»**: texto de una
  lista (PRELIMINAR · NO OFICIAL, BORRADOR, COPIA, COPIA CONTROLADA,
  CONFIDENCIAL, ANEXO, SÓLO PARA TRÁMITE) o personalizado, con referencia
  opcional. Sólo preliminar/borrador llevan ese prefijo en el nombre.
- **Informe final:** la marca de agua arranca desmarcada (sigue disponible).
- Modo nuevo **Herramientas PDF**: unir, eliminar, reordenar, rotar, extraer y
  dividir páginas, con **aplanar al descargar** y bloqueo opcionales.

### Sesión del panel durante la jornada — #35
- La sesión dura 12 h desde el último uso, aunque se cierre el navegador.

### Contraseñas de 7 caracteres — #34
- El mínimo baja de 10 a 7 caracteres (se mantiene el bloqueo tras 5 fallos).

### Correo como usuario — #33
- Los usuarios del panel pueden ser un correo (con @ y puntos) o un nombre corto.

### Acceso propio del panel y aplanado para cualquier documento — #32
- **Inicio de sesión propio en PHP**, sin Supabase. Usuarios en
  `~/marca-datos/usuarios.json` (fuera de `public_html`), administrados desde
  el botón **Usuarios**. Se retira la contraseña del servidor (Directory
  Privacy).
- Supabase queda sólo para registrar certificados con QR.
- **Aplanado:** acepta fotos JPG/PNG, marca de agua libre, bloqueo opcional y
  unir varios archivos en un solo PDF.

### Migración a cPanel en www.ejecutivambiental.com — #31
- Verificador en `/verificar/`, panel en `/panel/`, recursos en `/marca/`.
- Configuración única en `sitio/marca/config.js`; librerías y fuente alojadas
  en el propio hosting con huella SHA-256.
- `.htaccess` con HTTPS, CSP, `Referrer-Policy: no-referrer`, noindex, caché,
  404 y modo mantenimiento.
- Despliegue con Git Version Control de cPanel (`.cpanel.yml`).
- `index.html` y `verificar.html` de la raíz pasan a ser redirecciones de
  GitHub Pages para los QR ya impresos.
- Hallazgo: los certificados siempre usaron Helvetica (ver pendientes).

---

## Antes de la migración (#25–#30)

Folios v2 (revisiones, roles y auditoría), acceso al informe desde el QR,
fecha de emisión capturable y PDF aplanados con permisos de sólo impresión.
Detalle en los pull requests #25 a #30 y en el README.
