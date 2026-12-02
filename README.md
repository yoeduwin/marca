# MARCA — Protección y verificación documental

Aplicación web de Ejecutiva Ambiental para proteger PDF, emitir certificados y verificar su autenticidad mediante folio, QR y huella SHA-256.

- **Verificador público:** https://www.ejecutivambiental.com/verificar/
- **Panel de operadores:** https://www.ejecutivambiental.com/panel/

## Estructura

```text
sitio/                    lo que se publica en la carpeta pública del dominio
  marca/                  recursos compartidos
    config.js             ÚNICA configuración: Supabase, URL del QR, normas
    vendor/, fuentes/     librerías y fuente servidas desde el propio hosting
    404.html, mantenimiento.html
  verificar/              verificador público (index.html, .js, .css, .htaccess)
  panel/                  panel: index.php (puerta con sesión), api.php (acceso
                          y usuarios), lib/ (núcleo PHP y vistas, no públicas),
                          panel.js/.css, sesion.js, acceso.js/.css
despliegue/
  desplegar.sh            lo ejecuta cPanel al desplegar (vía .cpanel.yml)
  actualizar-vendor.sh    descarga y comprueba las librerías (sólo al actualizarlas)
supabase/                 scripts SQL
index.html, verificar.html  redirecciones de GitHub Pages: NO BORRAR, los QR
                          anteriores a la migración apuntan ahí
```

La publicación, la contraseña del panel, el modo mantenimiento y las
actualizaciones están en [`MIGRACION_CPANEL.md`](MIGRACION_CPANEL.md).

La historia de cambios y los pendientes están en
[`CHANGELOG.md`](CHANGELOG.md).

## Folios y revisiones

El folio y la fecha de emisión se capturan a mano: el folio proviene del sistema operativo de la empresa, y la fecha es la del informe, que no siempre es el día en que se genera el archivo —un informe emitido el 10 puede entregarse el 25, después de que el cliente lo valida—. El certificado imprime esa fecha y conserva aparte, en su pie, el día real de generación; la base guarda además `created_at`, el sello inmutable de cuándo se registró. Cada emisión recibe además:

- un identificador público único para su QR;
- una revisión automática `R00`, `R01`, etc.;
- un estado: `activo`, `reemplazado` o `anulado`;
- la huella SHA-256 del PDF final;
- el operador responsable y una bitácora de cambios.

Cuando se registra una corrección, Supabase reemplaza la versión vigente e inserta la nueva dentro de una sola transacción. Solo puede existir una versión activa por folio.

## Acceso al panel

El panel tiene inicio de sesión propio (PHP en el hosting, usuarios en
`~/marca-datos/`, fuera de `public_html`). Los administradores dan de alta y
desactivan usuarios desde el botón **Usuarios**. Detalle en
[`MIGRACION_CPANEL.md`](MIGRACION_CPANEL.md), paso 3.

## Roles de folios (Supabase)

Para registrar certificados con QR, dentro del panel se usa además la sesión
de folios de Supabase:

- **Operador:** genera y registra documentos, consulta folios e historial.
- **Administrador:** además puede anular folios, activar operadores y cambiar roles.

Las cuentas se crean en Supabase Authentication. Un trigger crea automáticamente su perfil como operador. El primer usuario existente se conserva como administrador inicial.

## Acceso al informe desde el QR

Una revisión puede quedar vinculada a su informe en Drive. Cuando el QR se
escanea y esa revisión sigue vigente, el verificador muestra el botón **Ver
informe**. Buscar el folio a mano nunca muestra ese botón.

La vinculación se hace desde el panel de folios: el botón **Vincular informe**
de cada revisión vigente pide el enlace de Drive y la norma, y deja el acceso
público en una casilla aparte. Sólo las normas listadas en
`NORMAS_CON_ACCESO_QR` (en `sitio/marca/config.js`) pueden habilitarlo, y el enlace sólo
puede apuntar a Google Drive. El detalle del
flujo está en [`INTEGRACION_ACCESO_QR.md`](INTEGRACION_ACCESO_QR.md).

## Actualización de Supabase

Los scripts se ejecutan en el editor SQL del proyecto `ejecutiva-verificacion`
y pueden repetirse sin dañar los datos. El orden es obligatorio:

1. `supabase/diagnostico.sql` — no modifica nada. Funciona en cualquier estado
   y su primera fila, «¿Qué sigue?», dice qué falta ejecutar.
2. `supabase/folios_v2.sql` — revisiones, roles y auditoría.
3. `supabase/acceso_documentos.sql` — acceso al informe desde el QR y cierre de
   la lectura pública directa de `informes`.
4. `supabase/fecha_emision.sql` — fecha de emisión capturable al registrar.
5. `supabase/diagnostico.sql` otra vez — ahora cada fila debe decir `OK` o `INFO`.
6. Confirmar que no existan errores de seguridad en Supabase Advisors.
7. Publicar el sitio (ver [`MIGRACION_CPANEL.md`](MIGRACION_CPANEL.md)).

`acceso_documentos.sql` siempre va después: `folios_v2.sql` abre la lectura
anónima de `informes` y `acceso_documentos.sql` la cierra. Si en el futuro
vuelves a ejecutar `folios_v2.sql` por cualquier motivo, ejecuta enseguida
`acceso_documentos.sql`; el diagnóstico marca esa regresión en la fila
«anon SIN lectura directa».

No publiques primero el frontend: depende de las columnas, políticas y funciones
creadas por el SQL.

### Prueba después de actualizar

1. Generar un documento de prueba y escanear su QR.
2. Emitir una corrección con el mismo folio.
3. Confirmar que el QR anterior indique “Versión no vigente” y el nuevo
   “Documento auténtico”.
4. En un documento con informe vinculado y habilitado, confirmar que el QR
   muestre **Ver informe** y que la búsqueda manual del mismo folio no lo muestre.

## Compatibilidad de documentos anteriores

Los QR históricos contienen solamente el folio, por lo que no permiten distinguir la revisión exacta. Seguirán consultando la versión vigente del folio. La huella del PDF sí permite identificar si el archivo histórico fue reemplazado.

Los documentos generados después de Folios v2 contienen un identificador único en el QR y sí muestran el estado exacto de su revisión.

## Seguridad

La llave incluida en el navegador es una llave publicable. Las operaciones privilegiadas se controlan mediante Supabase Auth, permisos explícitos, RLS y funciones transaccionales. No debe incluirse una llave `service_role` o secreta en estos archivos.

El público no lee la tabla `informes`: consulta funciones que devuelven sólo los
datos del certificado. El identificador único del QR se comporta como una
credencial y por eso no puede obtenerse buscando el folio.
