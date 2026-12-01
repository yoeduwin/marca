// =========================================================================
// CONFIGURACIÓN DE MARCA — compartida por el panel y el verificador
// =========================================================================
// Éste es el ÚNICO lugar donde se configuran la conexión y el dominio.
//
// SUPABASE_KEY es la llave PUBLISHABLE (sb_publishable_…): está hecha para el
// navegador y su seguridad depende de RLS y de las funciones de la base.
// NUNCA pongas aquí la llave "service_role" ni una "secret".
window.MARCA_CONFIG = Object.freeze({
  SUPABASE_URL: 'https://zwllvbmiyzblahtxizbk.supabase.co',
  SUPABASE_KEY: 'sb_publishable_eMm-wi8-v4zx0LEa3rzlSw_KAnWXca8',

  // A dónde apunta el QR de cada certificado nuevo. Es permanente: una vez
  // impreso un QR, esta dirección tiene que seguir funcionando para siempre.
  // No la cambies sin dejar una redirección desde la anterior.
  VERIFY_BASE_URL: 'https://www.ejecutivambiental.com/verificar/',

  // Normas cuyo informe puede mostrarse al escanear el QR. Agregar una norma
  // aquí la habilita: no requiere tocar la base de datos ni el QR del PDF.
  NORMAS_CON_ACCESO_QR: Object.freeze(['NOM-081-SEMARNAT-1994'])
});
