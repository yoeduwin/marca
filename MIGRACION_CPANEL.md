# Migración de MARCA a cPanel

MARCA queda publicado en `www.ejecutivambiental.com`, junto al sitio web de la
empresa y sin tocarlo:

| Dirección | Qué es |
|---|---|
| `https://www.ejecutivambiental.com/verificar/` | Verificador público (a donde apunta el QR) |
| `https://www.ejecutivambiental.com/panel/` | Panel (inicio de sesión propio de MARCA) |
| `https://www.ejecutivambiental.com/marca/` | Recursos compartidos: configuración, librerías, fuente |

La base de datos y las cuentas siguen en Supabase: cPanel sólo sirve archivos.
No hace falta PHP ni MySQL. Al final de este documento está el análisis de por
qué conviene seguir así.

> **Orden obligatorio.** Los certificados ya emitidos llevan un QR que apunta a
> `yoeduwin.github.io/marca/verificar.html`. Cuando estos cambios lleguen a la
> rama `main`, GitHub Pages empezará a redirigir esos QR al nuevo dominio. Por
> eso **primero** debe funcionar el sitio en cPanel (pasos 1 a 5) y **después**
> se fusiona a `main` (paso 6). Si se hace al revés, todos los QR impresos
> llevarían a una página que todavía no existe.

---

## 1. HTTPS

1. cPanel → **SSL/TLS Status** → selecciona `ejecutivambiental.com` y
   `www.ejecutivambiental.com` → **Run AutoSSL**. Espera a que ambos tengan el
   candado verde.
2. cPanel → **Domains** → activa **Force HTTPS Redirect** en
   `www.ejecutivambiental.com`.

Los `.htaccess` de MARCA también fuerzan HTTPS. La opción de cPanel actúa
antes, así la contraseña del panel nunca se pide por HTTP.

## 2. Supabase

En el proyecto `ejecutiva-verificacion`:

1. **Authentication → URL Configuration**
   - **Site URL:** `https://www.ejecutivambiental.com/panel/`
   - **Redirect URLs:** agrega `https://www.ejecutivambiental.com/panel/`.
     Durante la transición deja también la de GitHub Pages; quítala al
     terminar el paso 6.

   Sin esto, el enlace de «¿Olvidaste tu contraseña?» no regresa al panel.

2. **Correo propio (recomendado).** El correo integrado de Supabase sólo
   permite unos pocos envíos por hora y sale de una dirección de Supabase.
   - En cPanel → **Email Accounts**, crea p. ej.
     `notificaciones@ejecutivambiental.com`.
   - En cPanel → **Email Deliverability**, confirma que SPF y DKIM estén en
     verde.
   - En Supabase → **Authentication → Emails → SMTP Settings** (según la
     versión del panel, en **Project Settings → Authentication**), activa el
     SMTP personalizado con los datos que cPanel muestra en «Connect Devices»
     de esa cuenta: servidor `mail.ejecutivambiental.com`, puerto `465`,
     usuario = la dirección completa y su contraseña.
   - Prueba «¿Olvidaste tu contraseña?» y revisa que el correo llegue y no
     caiga en spam.

## 3. Acceso al panel (usuarios propios de MARCA)

El panel tiene su propio inicio de sesión, independiente de Supabase. Sin
sesión sólo se ve la pantalla de acceso; el panel completo (marca de agua,
aplanado y certificados) se entrega únicamente a usuarios activos.

- Los usuarios se guardan en `~/marca-datos/usuarios.json`, **fuera de
  `public_html`**, con las contraseñas cifradas (hash). El despliegue nunca
  toca esa carpeta, y los respaldos de cPanel la incluyen.
- Tras 5 intentos fallidos el usuario queda bloqueado 15 minutos.
- La sesión dura 12 horas desde el último uso, aunque se cierre el
  navegador. **Salir** la cierra en ese momento.

**Primer administrador (una sola vez).** Al abrir
`https://www.ejecutivambiental.com/panel/` por primera vez, la pantalla pide
una *clave de instalación*. Está en cPanel → **File Manager** →
`marca-datos/clave-instalacion.txt` (en la carpeta de la cuenta, fuera de
`public_html`). Con ella creas tu usuario administrador; después el archivo se
borra solo.

**Dar acceso a alguien.** En el panel, **Usuarios** → *Agregar usuario*:
nombre, correo (o usuario) y una contraseña de al menos 7 caracteres. Rol *Usuario*
para quien sólo trabaja; *Administrador* para quien también gestiona
usuarios.

**Quitar el acceso.** **Usuarios** → *Desactivar*. Su sesión abierta se cierra
en ese momento.

**Olvidó su contraseña.** Un administrador le asigna una nueva en
**Usuarios** → *Nueva contraseña*. Cada quien puede cambiar la suya en
**Mi contraseña**.

**Certificados con QR.** Registrar el folio en la base de verificación sigue
pidiendo, dentro del panel, la *sesión de folios* (cuenta de Supabase) de
quien emite. La marca de agua y el aplanado no la necesitan.

## 4. Publicar desde GitHub con Git Version Control

1. cPanel → **Git™ Version Control** → **Create**:
   - **Clone URL:** `https://github.com/yoeduwin/marca.git`
     - Si el repositorio es privado, primero crea una llave en cPanel →
       **SSH Access** → **Manage SSH Keys**, agrégala en GitHub →
       repositorio → **Settings → Deploy keys** (sólo lectura) y usa
       `git@github.com:yoeduwin/marca.git`.
   - **Repository Path:** `repositories/marca` (fuera de `public_html`).
2. **Manage** → **Basic Information** → **Checked-Out Branch:** elige la rama
   de esta migración para la prueba (en el paso 6 cambiará a `main`).
3. **Pull or Deploy** → **Update from Remote** → **Deploy HEAD Commit**.

El despliegue ejecuta `despliegue/desplegar.sh` (indicado en `.cpanel.yml`) y:

- copia sólo `marca/`, `verificar/` y `panel/` a `public_html`. El resto del
  sitio de la empresa no se toca;
- se niega a sobrescribir una carpeta con esos nombres que no sea de MARCA;
- reemplaza cada carpeta de una sola vez, así que nadie ve una copia a medias;

Si `www.ejecutivambiental.com` no usa `public_html` (por ejemplo, porque es un
dominio adicional), cambia `DEPLOYPATH` en `.cpanel.yml` por la «Document
Root» que muestra cPanel → **Domains**.

## 5. Pruebas en el dominio nuevo

1. `https://www.ejecutivambiental.com/verificar/?folio=<un folio real>` muestra
   «Documento auténtico».
2. `http://…/verificar/` (sin la s) redirige a `https://`.
3. `https://www.ejecutivambiental.com/panel/` muestra la pantalla de acceso
   de Ejecutiva Ambiental y, con un usuario activo, abre el panel.
4. Genera un documento de prueba con certificado y escanea su QR con el
   celular: debe abrir `www.ejecutivambiental.com/verificar/?documento=…`.
5. Repite la prueba de corrección del README («Prueba después de actualizar»).
6. Opcional: revisa las cabeceras de seguridad en
   <https://securityheaders.com> con la dirección del verificador.

En la consola del navegador (F12) no deben aparecer errores de
«Content Security Policy».

## 6. Redirigir los QR antiguos y cambiar a `main`

Sólo cuando el paso 5 esté completo:

1. Fusiona el pull request a `main`. GitHub Pages publicará `index.html` y
   `verificar.html` como redirecciones que conservan el `?documento=`,
   el `?folio=` y el `#…` de la dirección original.
2. Verifica en GitHub → repositorio → **Settings → Pages** que sigue
   publicando desde `main`, carpeta raíz.
3. Escanea un QR de un certificado **anterior** a la migración: debe terminar
   en `www.ejecutivambiental.com/verificar/` con el resultado correcto.
4. En cPanel → Git Version Control → **Manage** cambia la rama a `main`,
   **Update from Remote** y **Deploy HEAD Commit**.
5. Quita la dirección de GitHub Pages de las Redirect URLs de Supabase.

> **Nunca** borres el repositorio, ni apagues GitHub Pages, ni borres esos dos
> archivos: los certificados emitidos hasta hoy dependen de ellos.

## 7. Después de la migración

- **HSTS.** Cuando todo `www.ejecutivambiental.com` funcione por HTTPS, quita
  el `#` de la línea `Strict-Transport-Security` en
  `sitio/verificar/.htaccess` y `sitio/panel/.htaccess.plantilla`, y vuelve a
  desplegar.
- **Proyecto de Supabase en pausa.** Cubierto por la automatización existente
  (ver el análisis al final).

---

## Operación diaria

**Publicar un cambio.** Fusiona a `main` en GitHub y, en cPanel → Git Version
Control → Manage → Pull or Deploy, usa **Update from Remote** y luego
**Deploy HEAD Commit**.

**Deshacer un cambio.** Revierte el commit en GitHub (botón **Revert** del pull
request) y despliega igual que arriba.

**Modo mantenimiento.** En File Manager crea un archivo vacío llamado
`.marca-mantenimiento` dentro de `public_html` (activa «Show Hidden Files»).
El verificador y el panel responden con la página de mantenimiento hasta que
lo borres. El resto del sitio sigue normal.

**Configuración.** Todo está en `sitio/marca/config.js`: llave publicable de
Supabase, dirección del QR y normas con acceso al informe. Si cambias de
proyecto de Supabase, cambia también su dirección en la línea
`Content-Security-Policy` de `sitio/verificar/.htaccess` y de
`sitio/panel/.htaccess.plantilla`.

**Actualizar una librería.** Sigue las instrucciones al inicio de
`despliegue/actualizar-vendor.sh`. Cada versión vive en su propia carpeta y
`despliegue/vendor.sha256` guarda la huella de cada archivo, para detectar un
CDN alterado.

---

## ¿Supabase o el propio hosting?

**Recomendación: mantener Supabase para datos y cuentas, y usar cPanel sólo
para publicar los archivos.**

### Qué hace hoy Supabase por MARCA

- **Cuentas:** inicio de sesión, recuperación de contraseña por correo,
  sesiones y bloqueo ante intentos repetidos.
- **Reglas de acceso dentro de la base (RLS):** el público sólo puede llamar
  a cuatro funciones que no revelan los identificadores de los QR. Los
  operadores registran y los administradores anulan.
- **Funciones transaccionales:** una corrección reemplaza la versión vigente
  e inserta la nueva en un solo paso. Nunca quedan dos versiones activas.
- **Bitácora de auditoría** y el script de diagnóstico.
- **API** lista para la futura PC fija.

### Qué implicaría pasarlo a PHP + MySQL en cPanel

Habría que reescribir todo lo anterior:

- autenticación y recuperación de contraseña;
- sesiones y protección contra fuerza bruta y CSRF;
- una API en PHP;
- las reglas de acceso, que MySQL no tiene a nivel de fila y que tendrían que
  vivir en cada endpoint;
- las transacciones y la bitácora;
- la migración de los datos y de las cuentas existentes.

Son semanas de trabajo, y la seguridad pasa a depender del código PHP propio
y de las actualizaciones del hosting compartido. Para un sistema cuyo valor es
precisamente ser confiable ante autoridades, es más riesgo que beneficio.

### Cuándo sí convendría moverlo

- Si una obligación legal o un cliente exige que los datos estén en un
  servidor propio o en México. Revisa en Supabase → Project Settings → General
  en qué región está el proyecto.
- Si el costo del plan de pago llega a pesar más que el mantenimiento de un
  backend propio.

### El riesgo real de Supabase y cómo cubrirlo

En el **plan gratuito**, Supabase pausa el proyecto tras unos 7 días sin
actividad. Mientras está pausado **ningún QR verifica**, hasta que alguien lo
reactive a mano.

**Ya cubierto:** Ejecutiva Ambiental tiene una automatización que consulta el
proyecto periódicamente para mantenerlo activo. Si esa automatización se
apaga o cambia, el riesgo vuelve. La alternativa sin mantenimiento es el plan
**Pro**: no se pausa e incluye respaldos diarios.

- **Respaldos:** en el plan gratuito no hay respaldos descargables. Al menos
  una vez al mes exporta las tablas desde Supabase → Table Editor → Export
  to CSV, o usa el plan Pro.
