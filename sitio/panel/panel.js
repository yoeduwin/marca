// =========================================================================
// CONFIGURACIÓN DE VERIFICACIÓN (Supabase)
// =========================================================================
// Los valores viven en /marca/config.js, compartido con el verificador.
var MARCA_CONFIG = window.MARCA_CONFIG || {};
var SUPABASE_URL = MARCA_CONFIG.SUPABASE_URL || '';
var SUPABASE_KEY = MARCA_CONFIG.SUPABASE_KEY || '';
// A dónde apunta el QR. Sin este valor no se emite ningún certificado: un QR
// con una dirección equivocada no se puede corregir después de impreso.
var VERIFY_BASE_URL = MARCA_CONFIG.VERIFY_BASE_URL || '';
var NORMAS_CON_ACCESO_QR = (MARCA_CONFIG.NORMAS_CON_ACCESO_QR || []).slice();

// Dominios aceptados para el informe. El botón «Ver informe» aparece con la
// marca de Ejecutiva Ambiental, así que no puede llevar a un sitio ajeno.
var HOSTS_INFORME_PERMITIDOS = ['drive.google.com', 'docs.google.com'];

var supa = null;
try {
  if (window.supabase && SUPABASE_URL.indexOf('http') === 0) {
    supa = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  }
} catch (e) { console.warn('Supabase no inicializado:', e); }

// SHA-256 en hexadecimal de un ArrayBuffer/Uint8Array (100% en el navegador).
async function sha256Hex(bytes) {
  var buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  var digest = await crypto.subtle.digest('SHA-256', buf);
  var arr = Array.from(new Uint8Array(digest));
  return arr.map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

// =========================================================================
// SESIÓN (para registrar folios verificables)
// =========================================================================
var authState = { user: null, profile: null, recovery: false };

async function loadCurrentProfile() {
  authState.profile = null;
  if (!supa || !authState.user) return;
  try {
    var res = await supa.from('operadores')
      .select('user_id,email,nombre,rol,activo')
      .eq('user_id', authState.user.id)
      .maybeSingle();
    if (!res.error) authState.profile = res.data || null;
  } catch (e) { authState.profile = null; }
}

async function refreshAuth() {
  if (!supa) { renderAuthBar(); return; }
  try {
    var res = await supa.auth.getSession();
    authState.user = (res && res.data && res.data.session) ? res.data.session.user : null;
    await loadCurrentProfile();
  } catch (e) { authState.user = null; authState.profile = null; }
  renderAuthBar();
}

function renderAuthBar() {
  var dot = document.getElementById('authDot');
  var info = document.getElementById('authInfoText');
  var actions = document.getElementById('authActions');
  if (!dot) return;
  if (!supa) {
    dot.classList.remove('on');
    info.textContent = 'Verificación no configurada (revisa SUPABASE_URL / KEY).';
    actions.innerHTML = '';
    return;
  }
  var mgmt = document.getElementById('mgmtPanel');
  if (authState.recovery) {
    dot.classList.add('on');
    info.textContent = 'Recuperación de contraseña: escribe tu nueva contraseña para el administrador de folios.';
    actions.innerHTML =
      '<input type="password" id="authNewPass" placeholder="nueva contraseña" autocomplete="new-password" />' +
      '<button class="btn-mini" id="btnAuthSetPass" type="button">Guardar contraseña</button>';
    document.getElementById('btnAuthSetPass').addEventListener('click', doSetNewPassword);
    if (mgmt) mgmt.classList.add('hidden');
    return;
  }
  if (authState.user) {
    var profile = authState.profile;
    var canOperate = profile && profile.activo;
    dot.classList.toggle('on', !!canOperate);
    if (canOperate) {
      info.textContent = 'Sesión activa: ' + (profile.nombre || authState.user.email) +
        ' · ' + profile.rol;
      actions.innerHTML =
        '<button class="btn-mini ghost" id="btnMgmtToggle" type="button">Folios</button>' +
        (profile.rol === 'administrador'
          ? '<button class="btn-mini ghost" id="btnOpsToggle" type="button">Operadores</button>'
          : '') +
        '<button class="btn-mini ghost" id="btnAuthLogout" type="button">Cerrar sesión</button>';
      document.getElementById('btnMgmtToggle').addEventListener('click', function () {
        if (!mgmt) return;
        mgmt.classList.toggle('hidden');
        document.getElementById('opsPanel').classList.add('hidden');
        document.getElementById('mgmtResult').classList.remove('hidden');
        if (!mgmt.classList.contains('hidden')) renderMgmt('');
      });
      if (profile.rol === 'administrador') {
        document.getElementById('btnOpsToggle').addEventListener('click', function () {
          if (!mgmt) return;
          mgmt.classList.remove('hidden');
          document.getElementById('mgmtResult').classList.add('hidden');
          document.getElementById('opsPanel').classList.remove('hidden');
          renderOperadores();
        });
      }
    } else {
      info.textContent = 'Cuenta sin perfil activo. Solicita acceso al administrador.';
      actions.innerHTML = '<button class="btn-mini ghost" id="btnAuthLogout" type="button">Cerrar sesión</button>';
    }
    document.getElementById('btnAuthLogout').addEventListener('click', doLogout);
  } else {
    dot.classList.remove('on');
    info.textContent = 'Certificados con QR: inicia la sesión de folios para registrarlos (no hace falta para marca de agua ni aplanado).';
    actions.innerHTML =
      '<input type="email" id="authEmail" placeholder="correo" autocomplete="username" />' +
      '<input type="password" id="authPass" placeholder="contraseña" autocomplete="current-password" />' +
      '<button class="btn-mini" id="btnAuthLogin" type="button">Iniciar sesión</button>' +
      '<button class="btn-mini ghost" id="btnAuthForgot" type="button">¿Olvidaste tu contraseña?</button>';
    document.getElementById('btnAuthLogin').addEventListener('click', doLogin);
    document.getElementById('btnAuthForgot').addEventListener('click', doForgotPassword);
    if (mgmt) mgmt.classList.add('hidden');
  }
}

// ---- Panel de gestión de folios ----
function fmtFecha(d) {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch (e) { return d; }
}
async function renderMgmt(folio) {
  var box = document.getElementById('mgmtResult');
  var estadoEl = document.getElementById('mgmtEstado');
  var estado = estadoEl ? estadoEl.value : '';
  folio = (folio || '').trim();
  box.innerHTML = '<div class="mgmt-note">Cargando folios…</div>';
  var r = await listarFolios(folio, estado);
  if (!r.ok) { box.innerHTML = '<div class="mgmt-note">Error: ' + escHtml(r.reason) + '</div>'; return; }
  if (!r.rows.length) { box.innerHTML = '<div class="mgmt-note">No hay registros con estos filtros.</div>'; return; }

  var vigentes = r.rows.filter(function (x) { return x.estado === 'activo'; }).length;
  var html = '<div class="mgmt-title">' + r.rows.length + ' versiones · ' + vigentes + ' vigentes</div>';
  r.rows.forEach(function (x) {
    var st = x.estado || 'activo';
    var rev = 'R' + String(x.revision == null ? 0 : x.revision).padStart(2, '0');
    var esAdmin = authState.profile && authState.profile.rol === 'administrador';
    var vinculado = !!x.drive_url;
    html += '<div class="mgmt-item">' +
      '<div class="mgmt-row">' +
      '<div><span class="mgmt-folio">' + escHtml(x.folio) + '</span> ' +
      '<span class="mgmt-rev">' + rev + '</span> ' +
      '<span class="mgmt-badge ' + st + '">' + (st === 'activo' ? 'vigente' : st) + '</span>' +
      '<div class="mgmt-meta">' + fmtFecha(x.fecha_emision || x.created_at) + ' · ' +
      (x.num_paginas != null ? x.num_paginas + ' pág. · ' : '') +
      'huella …' + escHtml((x.sha256 || '').slice(-10)) +
      (vinculado
        ? ' · informe ' + (x.acceso_informe_qr ? 'visible desde el QR' : 'vinculado sin acceso público')
        : '') +
      '</div></div>' +
      '<div class="mgmt-actions">' +
      (st === 'activo'
        ? '<button class="btn-mini ghost btn-informe" data-id="' + escHtml(x.public_id) +
          '" type="button">' + (vinculado ? 'Editar informe' : 'Vincular informe') + '</button>'
        : '') +
      (st === 'activo' && esAdmin
        ? '<button class="btn-mini btn-warn btn-anular-row" data-folio="' + escHtml(x.folio) +
          '" type="button">Anular</button>'
        : '') +
      '</div>' +
      '</div>' +
      (st === 'activo' ? linkFormHtml(x) : '') +
      '</div>';
  });
  box.innerHTML = html;

  var normasList = document.getElementById('normasQr');
  if (normasList && !normasList.children.length) {
    normasList.innerHTML = NORMAS_CON_ACCESO_QR.map(function (n) {
      return '<option value="' + escHtml(n) + '"></option>';
    }).join('');
  }

  Array.prototype.forEach.call(box.querySelectorAll('.btn-anular-row'), function (btn) {
    btn.addEventListener('click', async function () {
      var target = btn.getAttribute('data-folio');
      var motivo = (prompt('Motivo de anulación para "' + target + '":') || '').trim();
      if (!motivo) return;
      var res = await anularFolio(target, motivo);
      if (res.ok) renderMgmt(folio); else alert('No se pudo anular: ' + res.reason);
    });
  });

  Array.prototype.forEach.call(box.querySelectorAll('.btn-informe'), function (btn) {
    btn.addEventListener('click', function () {
      var form = document.getElementById('lf-' + btn.getAttribute('data-id'));
      if (!form) return;
      form.classList.toggle('hidden');
      if (!form.classList.contains('hidden')) {
        syncAccesoInforme(form);
        form.querySelector('.lf-url').focus();
      }
    });
  });

  Array.prototype.forEach.call(box.querySelectorAll('.link-form'), function (form) {
    form.querySelector('.lf-norma').addEventListener('input', function () {
      syncAccesoInforme(form);
    });
    form.querySelector('.lf-cancel').addEventListener('click', function () {
      form.classList.add('hidden');
    });
    form.querySelector('.lf-save').addEventListener('click', async function () {
      var msg = form.querySelector('.lf-msg');
      var save = form.querySelector('.lf-save');
      var url = (form.querySelector('.lf-url').value || '').trim();
      var norma = (form.querySelector('.lf-norma').value || '').trim();
      var acceso = form.querySelector('.lf-acceso').checked;
      if (!/^https:\/\//i.test(url)) {
        msg.textContent = 'El enlace debe empezar con https://'; return;
      }
      if (!hostInformePermitido(url)) {
        msg.textContent = 'El enlace debe ser de Google Drive (' +
          HOSTS_INFORME_PERMITIDOS.join(' o ') + '). ' +
          'El botón Ver informe se muestra a nombre de Ejecutiva Ambiental.';
        return;
      }
      if (!driveFileIdFromUrl(url)) {
        msg.textContent = 'No reconocí el identificador del archivo en ese enlace. ' +
          'Usa «Compartir → Copiar vínculo» en Drive.';
        return;
      }
      msg.textContent = '';
      save.disabled = true;
      save.textContent = 'Guardando…';
      var res = await vincularInforme(form.getAttribute('data-id'), url,
        normalizarNorma(norma), acceso);
      if (res.ok) { renderMgmt(folio); return; }
      save.disabled = false;
      save.textContent = 'Guardar vínculo';
      msg.textContent = 'No se pudo vincular: ' + res.reason;
    });
  });
}

// Formulario de vinculación de una revisión vigente con su informe en Drive.
function linkFormHtml(x) {
  return '<div class="link-form hidden" id="lf-' + escHtml(x.public_id) +
      '" data-id="' + escHtml(x.public_id) + '">' +
    '<input type="url" class="lf-url" placeholder="Enlace del informe en Drive (https://…)" ' +
      'value="' + escHtml(x.drive_url || '') + '" />' +
    '<input type="text" class="lf-norma" list="normasQr" ' +
      'placeholder="Norma (ej. NOM-081-SEMARNAT-1994)" value="' + escHtml(x.norma || '') + '" />' +
    '<label class="lf-check"><input type="checkbox" class="lf-acceso"' +
      (x.acceso_informe_qr ? ' checked' : '') +
      ' /><span>Mostrar «Ver informe» al escanear este QR</span></label>' +
    '<div class="lf-hint mgmt-note"></div>' +
    '<div class="lf-actions">' +
      '<button class="btn-mini lf-save" type="button">Guardar vínculo</button>' +
      '<button class="btn-mini ghost lf-cancel" type="button">Cancelar</button>' +
    '</div>' +
    '<div class="lf-msg mgmt-note"></div>' +
  '</div>';
}

// Devuelve la norma con su escritura oficial cuando está habilitada, para que
// el verificador público no muestre lo que se capturó a mano.
function normalizarNorma(norma) {
  var t = String(norma || '').trim();
  var oficial = NORMAS_CON_ACCESO_QR.filter(function (n) {
    return n.toUpperCase() === t.toUpperCase();
  });
  return oficial.length ? oficial[0] : t;
}

// El acceso público sólo se ofrece para las normas habilitadas en la
// configuración. Vincular el archivo y exponerlo son decisiones separadas.
function syncAccesoInforme(form) {
  var norma = (form.querySelector('.lf-norma').value || '').trim().toUpperCase();
  var chk = form.querySelector('.lf-acceso');
  var habilitada = NORMAS_CON_ACCESO_QR.some(function (n) {
    return n.toUpperCase() === norma;
  });
  chk.disabled = !habilitada;
  if (!habilitada) chk.checked = false;
  form.querySelector('.lf-hint').textContent = habilitada
    ? 'Sólo lo verá quien escanee este QR, y únicamente mientras esta revisión siga vigente.'
    : 'Esta norma no tiene acceso público habilitado: el vínculo se guarda, pero el QR no mostrará el informe.';
}

async function renderOperadores() {
  var box = document.getElementById('opsPanel');
  box.innerHTML = '<div class="mgmt-note">Cargando operadores…</div>';
  var res = await supa.from('operadores')
    .select('user_id,email,nombre,rol,activo,created_at')
    .order('created_at', { ascending: true });
  if (res.error) { box.innerHTML = '<div class="mgmt-note">Error: ' + escHtml(res.error.message) + '</div>'; return; }
  var html = '<div class="mgmt-title">Operadores</div>' +
    '<div class="mgmt-note">Las cuentas nuevas se crean en Supabase Authentication y aparecen aquí automáticamente.</div>';
  (res.data || []).forEach(function (x) {
    html += '<div class="mgmt-row"><div><b>' + escHtml(x.nombre || x.email || 'Sin nombre') + '</b>' +
      '<div class="mgmt-meta">' + escHtml(x.email || '') + '</div></div>' +
      '<div class="mgmt-actions"><span class="role-badge">' + escHtml(x.rol) + '</span>' +
      '<button class="btn-mini ghost btn-role" data-id="' + escHtml(x.user_id) +
      '" data-role="' + escHtml(x.rol) + '" data-active="' + String(!!x.activo) + '" type="button">' +
      (x.activo ? 'Cambiar' : 'Reactivar') + '</button></div></div>';
  });
  box.innerHTML = html;
  Array.prototype.forEach.call(box.querySelectorAll('.btn-role'), function (btn) {
    btn.addEventListener('click', async function () {
      var currentRole = btn.getAttribute('data-role');
      var currentActive = btn.getAttribute('data-active') === 'true';
      var nextRole = currentRole === 'administrador' ? 'operador' : 'administrador';
      var choice = prompt('Escribe "operador", "administrador" o "inactivo":', currentActive ? nextRole : currentRole);
      if (!choice) return;
      choice = choice.trim().toLowerCase();
      var nextActive = choice !== 'inactivo';
      if (!nextActive) choice = currentRole;
      if (choice !== 'operador' && choice !== 'administrador') { alert('Valor no válido.'); return; }
      var upd = await actualizarOperador(btn.getAttribute('data-id'), choice, nextActive);
      if (upd.ok) renderOperadores(); else alert('No se pudo actualizar: ' + upd.reason);
    });
  });
}

async function doLogin() {
  if (!supa) return;
  var email = (document.getElementById('authEmail').value || '').trim();
  var pass = document.getElementById('authPass').value || '';
  if (!email || !pass) { alert('Escribe correo y contraseña.'); return; }
  var btn = document.getElementById('btnAuthLogin');
  btn.disabled = true; btn.textContent = 'Entrando...';
  try {
    var res = await supa.auth.signInWithPassword({ email: email, password: pass });
    if (res.error) throw res.error;
    authState.user = res.data.user;
    await loadCurrentProfile();
  } catch (e) {
    alert('No se pudo iniciar sesión: ' + (e.message || e));
  }
  renderAuthBar();
}

async function doLogout() {
  if (!supa) return;
  try { await supa.auth.signOut(); } catch (e) {}
  authState.user = null;
  authState.profile = null;
  renderAuthBar();
}

// Envía un correo de recuperación para restablecer la contraseña del admin.
async function doForgotPassword() {
  if (!supa) return;
  var emailInput = document.getElementById('authEmail');
  var email = (emailInput && emailInput.value || '').trim();
  if (!email) {
    email = (prompt('Escribe el correo del administrador para enviarte el enlace de recuperación:') || '').trim();
  }
  if (!email) return;
  var btn = document.getElementById('btnAuthForgot');
  if (btn) { btn.disabled = true; btn.textContent = 'Enviando...'; }
  try {
    var res = await supa.auth.resetPasswordForEmail(email, { redirectTo: window.location.href.split('#')[0] });
    if (res.error) throw res.error;
    alert('Listo. Si "' + email + '" está registrado, te llegará un correo con el enlace para poner una nueva contraseña. Revisa también spam.');
  } catch (e) {
    alert('No se pudo enviar el correo de recuperación: ' + (e.message || e));
  }
  if (btn) { btn.disabled = false; btn.textContent = '¿Olvidaste tu contraseña?'; }
}

// Establece la nueva contraseña durante la sesión de recuperación (evento PASSWORD_RECOVERY).
async function doSetNewPassword() {
  if (!supa) return;
  var input = document.getElementById('authNewPass');
  var pass = (input && input.value || '');
  if (pass.length < 6) { alert('La contraseña debe tener al menos 6 caracteres.'); return; }
  var btn = document.getElementById('btnAuthSetPass');
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }
  try {
    var res = await supa.auth.updateUser({ password: pass });
    if (res.error) throw res.error;
    authState.recovery = false;
    authState.user = res.data.user;
    await loadCurrentProfile();
    renderAuthBar();
    alert('Contraseña actualizada. Ya tienes sesión activa.');
  } catch (e) {
    alert('No se pudo actualizar la contraseña: ' + (e.message || e));
    if (btn) { btn.disabled = false; btn.textContent = 'Guardar contraseña'; }
  }
}

// Registra la revisión y reemplaza la anterior dentro de una sola transacción.
async function registerInforme(row) {
  if (!supa) return { ok: false, reason: 'no-config' };
  if (!authState.user || !authState.profile || !authState.profile.activo) {
    return { ok: false, reason: 'no-session' };
  }
  try {
    var res = await supa.rpc('registrar_revision', {
      p_public_id: row.public_id,
      p_folio: row.folio,
      p_sha256: row.sha256,
      p_num_paginas: row.num_paginas,
      p_fecha_emision: row.fecha_emision || null
    });
    if (res.error) return { ok: false, reason: res.error.message };
    return Object.assign({ ok: true }, res.data || {});
  } catch (e) {
    return { ok: false, reason: (e && e.message) || 'error' };
  }
}

async function anularFolio(folio, motivo) {
  if (!supa || !authState.user) return { ok: false, reason: 'no-session' };
  try {
    var res = await supa.rpc('anular_folio', { p_folio: folio, p_motivo: motivo });
    if (res.error) return { ok: false, reason: res.error.message };
    return { ok: true, data: res.data };
  } catch (e) { return { ok: false, reason: (e && e.message) || 'error' }; }
}

async function actualizarOperador(userId, rol, activo) {
  try {
    var res = await supa.rpc('actualizar_operador', {
      p_user_id: userId, p_rol: rol, p_activo: activo
    });
    if (res.error) return { ok: false, reason: res.error.message };
    return { ok: true, data: res.data };
  } catch (e) { return { ok: false, reason: (e && e.message) || 'error' }; }
}

// Acepta el enlace sólo si apunta a un dominio de Drive por https. Se resuelve
// con el analizador de URL del navegador para que no lo engañen formas como
// https://drive.google.com@otro-sitio o https://drive.google.com.otro-sitio.
function hostInformePermitido(url) {
  try {
    var u = new URL(String(url || '').trim());
    return u.protocol === 'https:' &&
      HOSTS_INFORME_PERMITIDOS.indexOf(u.hostname.toLowerCase()) !== -1;
  } catch (e) { return false; }
}

// Obtiene el ID del archivo desde el enlace que Drive entrega en
// «Compartir → Copiar vínculo». La RPC exige ese ID además de la URL.
function driveFileIdFromUrl(url) {
  var u = String(url || '').trim();
  var m = u.match(/\/d\/([A-Za-z0-9_-]{10,})/) ||
          u.match(/[?&]id=([A-Za-z0-9_-]{10,})/) ||
          u.match(/\/folders\/([A-Za-z0-9_-]{10,})/);
  return m ? m[1] : '';
}

// Vincula el informe de Drive con la revisión exacta que identifica su QR.
// La base rechaza cualquier revisión que ya no esté vigente.
async function vincularInforme(publicId, driveUrl, norma, acceso) {
  if (!supa || !authState.user) return { ok: false, reason: 'no-session' };
  try {
    var res = await supa.rpc('vincular_entrega_por_public_id', {
      p_public_id: publicId,
      p_drive_file_id: driveFileIdFromUrl(driveUrl),
      p_drive_url: driveUrl,
      p_norma: norma,
      p_acceso_informe_qr: !!acceso
    });
    if (res.error) return { ok: false, reason: res.error.message };
    return { ok: true, data: res.data };
  } catch (e) { return { ok: false, reason: (e && e.message) || 'error' }; }
}

async function listarFolios(folio, estado) {
  if (!supa) return { ok: false, reason: 'no-config' };
  try {
    var q = supa.from('informes')
      .select('public_id,folio,revision,sha256,num_paginas,fecha_emision,estado,' +
              'created_at,updated_at,operador_id,norma,drive_url,acceso_informe_qr,vinculado_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (folio) q = q.ilike('folio', '%' + folio + '%');
    if (estado) q = q.eq('estado', estado);
    var res = await q;
    if (res.error) return { ok: false, reason: res.error.message };
    return { ok: true, rows: res.data || [] };
  } catch (e) { return { ok: false, reason: (e && e.message) || 'error' }; }
}

// =========================================================================
// STATE
// =========================================================================
var state = {
  step: 1,
  // 'preliminar' es el modo «Documento con marca de agua» (conserva su
  // nombre interno); 'herramientas' es «Herramientas PDF».
  mode: 'final', // 'final' | 'preliminar' | 'aplanar' | 'herramientas'
  // Modo aplanar (solo escaneado, sin configuración)
  aplanarQuality: 'alta',
  aplanarTexto: '',      // marca de agua libre (vacío = sin marca)
  aplanarBloquear: true, // permisos «sólo imprimir»
  aplanarUnir: false,    // juntar todos los archivos en un solo PDF
  // Basic config
  reportNumber: '',
  fechaEmision: '',   // se inicializa con la fecha de hoy al arrancar
  includeCertificate: true,
  // El informe final con certificado ya no lleva marca de agua por defecto;
  // el modo «Documento con marca de agua» la activa al elegirlo.
  applyWatermark: false,
  applyPagination: true,
  wmPreset: 'PRELIMINAR · NO OFICIAL',
  wmCustom: '',
  // Text
  textOption: 'predefined',
  customText1: '',
  customText2: '',
  // Preliminar-only
  addTimestamp: true,
  // Advanced watermark
  density: 'media',
  opacity: '0.25',
  // Flatten
  flattenDoc: true,
  flattenScale: '3',
  flattenQuality: '0.92',
  // UI
  advancedOpen: false,
  // Runtime
  selectedFiles: [],
  blobURLs: []
};

// =========================================================================
// RENDER
// =========================================================================
function setVisible(id, show) {
  var el = document.getElementById(id);
  if (el) el.classList.toggle('hidden', !show);
}

// Secuencia de pasos según el modo. 'n' es el id interno del paso
// (1=Modo, 2=Config, 3=Archivos, 4=Resultado). El modo aplanar omite Config.
var STEP_FLOWS = {
  protection: [
    { n: 1, label: 'Modo' }, { n: 2, label: 'Config.' },
    { n: 3, label: 'Archivos' }, { n: 4, label: 'Resultado' }
  ],
  aplanar: [
    { n: 1, label: 'Modo' }, { n: 3, label: 'Archivos' }, { n: 4, label: 'Resultado' }
  ]
};
// Modos sin configuración: van directo de Modo a Archivos.
function modoDirecto() { return state.mode === 'aplanar' || state.mode === 'herramientas'; }
function currentFlow() {
  return modoDirecto() ? STEP_FLOWS.aplanar : STEP_FLOWS.protection;
}

function renderStepper() {
  var flow = currentFlow();
  var curIdx = flow.findIndex(function(s) { return s.n === state.step; });
  if (curIdx < 0) curIdx = 0;
  var html = '';
  flow.forEach(function(s, idx) {
    var cls = 'step-item';
    var content;
    if (idx < curIdx) { cls += ' completed'; content = '✓'; }
    else { if (idx === curIdx) cls += ' active'; content = String(idx + 1); }
    html += '<div class="' + cls + '">' +
              '<div class="step-circle">' + content + '</div>' +
              '<div class="step-label">' + s.label + '</div>' +
            '</div>';
    if (idx < flow.length - 1) {
      html += '<div class="step-connector' + (idx < curIdx ? ' done' : '') + '"></div>';
    }
  });
  document.getElementById('stepper').innerHTML = html;
}

function renderStepPanels() {
  [1, 2, 3, 4].forEach(function(n) {
    var el = document.getElementById('step' + n);
    if (n === state.step) el.classList.remove('hidden');
    else el.classList.add('hidden');
  });
}

function renderModeCards() {
  document.getElementById('cardFinal').classList.toggle('active', state.mode === 'final');
  document.getElementById('cardPreliminar').classList.toggle('active', state.mode === 'preliminar');
  var ca = document.getElementById('cardAplanar');
  if (ca) ca.classList.toggle('active', state.mode === 'aplanar');
  var ch = document.getElementById('cardHerramientas');
  if (ch) ch.classList.toggle('active', state.mode === 'herramientas');
}

function renderConfigPanel() {
  var isFinal = state.mode === 'final';
  var wm = state.applyWatermark;

  document.getElementById('step2Subtitle').textContent = isFinal
    ? 'Modo: Informe Final Digital — documento oficial con certificado y paginación.'
    : 'Modo: Documento con marca de agua — elige el texto que llevará cada página.';

  // Número de informe: obligatorio en el final; en el modo marca de agua es
  // una referencia opcional que acompaña la marca y el pie de página.
  setVisible('rowReportNumber', isFinal || wm || state.applyPagination);
  document.getElementById('reportNumberLabel').textContent = isFinal
    ? 'Número de informe' : 'Referencia o número de documento (opcional)';

  // Texto de la marca en el modo general: lista + personalizado.
  setVisible('rowWmPreset', !isFinal && wm);
  setVisible('wmCustom', !isFinal && wm && state.wmPreset === 'custom');

  // La fecha de emisión sólo se imprime en el certificado.
  setVisible('rowFechaEmision', isFinal && state.includeCertificate);

  // Certificate only in final
  setVisible('rowCertificate', isFinal);

  // Advanced accordion open/close
  var advToggle = document.getElementById('advancedToggle');
  advToggle.classList.toggle('open', state.advancedOpen);
  setVisible('advancedBody', state.advancedOpen);

  // Texto predefinido/personalizado de dos líneas: sólo en el informe final
  // (en el modo general lo reemplaza la lista de textos de arriba).
  setVisible('rowTextOption', isFinal && wm);
  setVisible('rowCustomText', isFinal && wm && state.textOption === 'custom');

  // Density/opacity (watermark only)
  setVisible('rowDensityOpacity', wm);
  setVisible('dividerDensity', wm);

  // Preliminar extras: timestamp (preliminar + watermark)
  setVisible('rowMarcaExtras', !isFinal && wm);

  // Flatten options
  setVisible('rowFlattenOptions', state.flattenDoc);
}

function renderFileList() {
  var listEl = document.getElementById('fileList');
  listEl.innerHTML = '';

  state.selectedFiles.forEach(function(file, idx) {
    var item = document.createElement('div');
    item.className = 'file-list-item';
    var ordenar = state.mode === 'aplanar' && state.aplanarUnir && state.selectedFiles.length > 1;
    item.innerHTML =
      '<span class="f-icon">' + (esImagen(file) ? '🖼️' : '📄') + '</span>' +
      '<span class="f-name">' + (ordenar ? (idx + 1) + '. ' : '') + escHtml(file.name) + '</span>' +
      '<span class="f-size">' + (file.size / (1024 * 1024)).toFixed(2) + ' MB</span>' +
      (ordenar
        ? '<button class="f-move" data-idx="' + idx + '" data-dir="-1" title="Subir"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button class="f-move" data-idx="' + idx + '" data-dir="1" title="Bajar"' + (idx === state.selectedFiles.length - 1 ? ' disabled' : '') + '>↓</button>'
        : '') +
      '<button class="f-remove" data-idx="' + idx + '" title="Quitar archivo">✕</button>';
    listEl.appendChild(item);
  });

  listEl.querySelectorAll('.f-move').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var i = parseInt(btn.dataset.idx), j = i + parseInt(btn.dataset.dir);
      var f = state.selectedFiles;
      if (j < 0 || j >= f.length) return;
      var t = f[i]; f[i] = f[j]; f[j] = t;
      renderUI();
    });
  });

  listEl.querySelectorAll('.f-remove').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var idx = parseInt(btn.dataset.idx);
      state.selectedFiles.splice(idx, 1);
      renderUI();
    });
  });
}

function renderStep3() {
  var isAplanar = state.mode === 'aplanar';
  setVisible('aplanarPanel', isAplanar);
  var isTools = state.mode === 'herramientas';
  setVisible('toolsPanel', isTools);
  setVisible('fileList', !isTools);
  setVisible('btnProcess', !isTools);
  var t3 = document.getElementById('step3Title');
  if (t3) t3.textContent = isAplanar ? 'Selecciona los documentos' : 'Selecciona los archivos PDF';
  document.getElementById('fileInput').accept = (isAplanar || isTools) ? '.pdf,.jpg,.jpeg,.png' : '.pdf';
  var dzTxt = document.getElementById('dropZoneTxt');
  if (dzTxt) dzTxt.textContent = (isAplanar || isTools) ? 'Arrastra aquí tus PDFs o fotos (JPG/PNG) o' : 'Arrastra aquí tus PDFs o';
  var t3b = document.getElementById('step3Title');
  if (t3b && isTools) t3b.textContent = 'Herramientas PDF';
  // Una foto sólo se acepta en el modo aplanar.
  if (!isAplanar) state.selectedFiles = state.selectedFiles.filter(function (f) { return !esImagen(f); });
  var sub = document.getElementById('step3Subtitle');
  if (sub) sub.textContent = state.mode === 'herramientas'
    ? 'Agrega uno o varios PDF o fotos; sus páginas aparecen abajo para editarlas.'
    : isAplanar
    ? 'Cualquier documento: PDF o fotos (JPG/PNG). Cada página se convierte en imagen, como si se hubiera escaneado.'
    : 'Puedes procesar múltiples PDFs a la vez con la misma configuración.';

  var errors = validateConfig();
  var hasFiles = state.selectedFiles.length > 0;

  var msgEl = document.getElementById('validationMsg');
  if (errors.length > 0) {
    msgEl.textContent = errors[0];
    msgEl.classList.remove('hidden');
  } else {
    msgEl.classList.add('hidden');
  }

  var btn = document.getElementById('btnProcess');
  btn.disabled = errors.length > 0 || !hasFiles;
  var count = state.selectedFiles.length;
  var verb = isAplanar ? 'Aplanar' : 'Procesar';
  btn.textContent = count > 0
    ? (isAplanar && state.aplanarUnir && count > 1
        ? 'Aplanar y unir ' + count + ' archivos'
        : verb + ' ' + count + ' archivo' + (count === 1 ? '' : 's'))
    : verb;
  var unirRow = document.getElementById('rowAplanarUnir');
  if (unirRow) unirRow.classList.toggle('disabled', count < 2);

  renderFileList();
}

function renderStep4(phase) {
  ['processingArea', 'resultArea', 'errorArea'].forEach(function(id) {
    document.getElementById(id).classList.add('hidden');
  });
  var map = { processing: 'processingArea', result: 'resultArea', error: 'errorArea' };
  if (map[phase]) document.getElementById(map[phase]).classList.remove('hidden');
}

function renderUI() {
  renderStepper();
  renderStepPanels();
  renderModeCards();
  if (state.step === 2) renderConfigPanel();
  if (state.step === 3) renderStep3();
}

// =========================================================================
// VALIDATE + BUILD OPTIONS
// =========================================================================
function validateConfig() {
  var errors = [];
  // El modo aplanar no requiere ninguna configuración.
  if (state.mode === 'aplanar') return errors;
  if (!state.applyWatermark && !state.applyPagination) {
    errors.push('Selecciona al menos una salida: marca de agua o paginación.');
  }
  var needsReport = state.mode === 'final';
  if (state.mode === 'preliminar' && state.applyWatermark && state.wmPreset === 'custom' && !wmCustomLimpio()) {
    errors.push('Escribe el texto de la marca de agua.');
  }
  if (needsReport && !state.reportNumber.trim()) {
    errors.push('Por favor ingresa el número de informe.');
  }
  if (state.mode === 'final' && state.includeCertificate) {
    var f = (state.fechaEmision || '').trim();
    if (!f) {
      errors.push('Indica la fecha de emisión del informe.');
    } else if (!fechaLarga(f)) {
      errors.push('La fecha de emisión no es una fecha válida.');
    } else if (f > hoyISO()) {
      errors.push('La fecha de emisión no puede ser posterior a hoy.');
    }
  }
  if (state.mode === 'final' && state.includeCertificate && state.selectedFiles.length > 1) {
    errors.push('Para informes verificables procesa un PDF por vez: cada archivo necesita su propio folio y QR.');
  }
  return errors;
}

// Presets de calidad para el modo aplanar (escala pdf.js → DPI aprox.).
var APLANAR_PRESETS = {
  media:  { scale: 2,   quality: 0.72 },
  alta:   { scale: 2.5, quality: 0.85 },
  maxima: { scale: 3,   quality: 0.92 }
};

// Texto de la marca de agua del aplanado. Helvetica estándar sólo admite
// caracteres de Windows-1252: se reemplaza lo demás para no fallar al dibujar.
function limpiarTextoMarca(s) {
  return String(s || '')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 80);
}
function wmCustomLimpio() { return limpiarTextoMarca(state.wmCustom); }

function aplanarTextoLimpio() {
  return String(state.aplanarTexto || '')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 80);
}

function buildOptionsFromUI() {
  // Modo exclusivo: solo aplanar. Sin marca de agua, sin paginación,
  // sin certificado, sin número de informe — nada que configurar.
  if (state.mode === 'aplanar') {
    var preset = APLANAR_PRESETS[state.aplanarQuality] || APLANAR_PRESETS.alta;
    return {
      mode: 'aplanar',
      textOption: 'predefined',
      reportNumber: '',
      text1: '', text2: '',
      density: state.density,
      baseOpacity: parseFloat(state.opacity),
      config: getDensityConfig(state.density),
      shouldFlatten: true,
      flatScale: preset.scale,
      flatQuality: preset.quality,
      // Marca de agua libre: sólo si se escribió un texto.
      enableWatermark: !!aplanarTextoLimpio(),
      wmText: aplanarTextoLimpio(),
      lockPdf: state.aplanarBloquear,
      unir: state.aplanarUnir,
      enablePagination: false,
      includeCertificate: false
    };
  }

  var currentYear = new Date().getFullYear();
  var isPreliminar = state.mode === 'preliminar';
  var text1, text2;
  if (isPreliminar) {
    // Modo general: el texto elegido y, debajo, la referencia si la hay.
    text1 = state.wmPreset === 'custom' ? wmCustomLimpio() : state.wmPreset;
    text2 = (state.reportNumber || '').trim();
  } else if (state.textOption === 'predefined') {
    // El texto de la marca codifica el estatus del documento:
    // oficial-certificado (final) vs borrador-no-oficial (preliminar).
    text1 = isPreliminar
      ? 'PRELIMINAR · NO OFICIAL'
      : 'INFORME EJECUTIVA AMBIENTAL ' + currentYear;
    text2 = state.reportNumber;
  } else {
    text1 = state.customText1 || 'MARCA DE AGUA';
    text2 = state.customText2 || 'EJECUTIVA AMBIENTAL';
  }

  if (isPreliminar && state.addTimestamp && state.applyWatermark) {
    var now = new Date();
    var ts = now.toLocaleString('es-ES', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
    text2 = text2 ? text2 + ' | ' + ts : ts;
  }

  return {
    mode: state.mode,
    textOption: state.textOption,
    reportNumber: state.reportNumber,
    fechaEmision: state.fechaEmision,
    text1: text1,
    text2: text2,
    density: state.density,
    baseOpacity: parseFloat(state.opacity),
    config: getDensityConfig(state.density),
    shouldFlatten: state.flattenDoc,
    flatScale: parseFloat(state.flattenScale),
    flatQuality: parseFloat(state.flattenQuality),
    enableWatermark: state.applyWatermark,
    enablePagination: state.applyPagination,
    includeCertificate: state.mode === 'final' ? state.includeCertificate : false,
    wmPreset: isPreliminar ? state.wmPreset : ''
  };
}

// =========================================================================
// NAVIGATION
// =========================================================================
function goToStep(n) {
  state.step = n;
  renderUI();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// =========================================================================
// FORM ↔ STATE SYNC
// =========================================================================
function syncFromForm() {
  state.reportNumber = document.getElementById('reportNumber').value;
  state.fechaEmision = document.getElementById('fechaEmision').value;
  state.includeCertificate = document.getElementById('includeCertificate').checked;
  state.applyWatermark = document.getElementById('applyWatermark').checked;
  state.applyPagination = document.getElementById('applyPagination').checked;
  var textOptionEl = document.querySelector('input[name="textOption"]:checked');
  if (textOptionEl) state.textOption = textOptionEl.value;
  state.customText1 = document.getElementById('customText1').value;
  state.customText2 = document.getElementById('customText2').value;
  state.density = document.getElementById('density').value;
  state.opacity = document.getElementById('opacity').value;
  state.addTimestamp = document.getElementById('addTimestamp').checked;
  state.wmPreset = document.getElementById('wmPreset').value;
  state.wmCustom = document.getElementById('wmCustom').value;
  state.flattenDoc = document.getElementById('flattenDoc').checked;
  state.flattenScale = document.getElementById('flattenScale').value;
  state.flattenQuality = document.getElementById('flattenQuality').value;
}

function syncToForm() {
  document.getElementById('reportNumber').value = state.reportNumber;
  document.getElementById('fechaEmision').value = state.fechaEmision;
  renderFechaEmisionLarga();
  document.getElementById('includeCertificate').checked = state.includeCertificate;
  document.getElementById('applyWatermark').checked = state.applyWatermark;
  document.getElementById('applyPagination').checked = state.applyPagination;
  var radioEl = document.querySelector('input[name="textOption"][value="' + state.textOption + '"]');
  if (radioEl) radioEl.checked = true;
  document.getElementById('customText1').value = state.customText1;
  document.getElementById('customText2').value = state.customText2;
  document.getElementById('density').value = state.density;
  document.getElementById('opacity').value = state.opacity;
  document.getElementById('wmPreset').value = state.wmPreset;
  document.getElementById('wmCustom').value = state.wmCustom;
  document.getElementById('addTimestamp').checked = state.addTimestamp;
  document.getElementById('flattenDoc').checked = state.flattenDoc;
  document.getElementById('flattenScale').value = state.flattenScale;
  document.getElementById('flattenQuality').value = state.flattenQuality;
  var aqEl = document.getElementById('aplanarQuality');
  if (aqEl) aqEl.value = state.aplanarQuality;
}

// =========================================================================
// UTILITIES
// =========================================================================
// Confirma en texto la fecha que se imprimirá: el selector del navegador la
// dibuja como 10/12 o 12/10 según su idioma, y esa ambigüedad es justo la que
// puede acabar en una fecha equivocada dentro del certificado.
function renderFechaEmisionLarga() {
  var el = document.getElementById('fechaEmisionLarga');
  if (!el) return;
  var valor = document.getElementById('fechaEmision').value;
  var larga = fechaLarga(valor);
  var hoy = hoyISO();
  el.classList.remove('aviso');
  if (!valor) { el.textContent = 'Indica la fecha que lleva el informe.'; el.classList.add('aviso'); return; }
  if (!larga) { el.textContent = 'Fecha no válida.'; el.classList.add('aviso'); return; }
  if (valor > hoy) {
    el.textContent = 'Se imprimiría «' + larga + '», que aún no ha ocurrido.';
    el.classList.add('aviso');
    return;
  }
  // El campo conserva su valor entre documentos, lo que ayuda al emitir un
  // lote de la misma fecha pero también permitiría arrastrar una fecha vieja
  // sin notarlo. Cuando no es hoy, se dice.
  if (valor < hoy) {
    el.textContent = 'Se imprimirá «' + larga + '» — no es la fecha de hoy.';
    el.classList.add('aviso');
    return;
  }
  el.textContent = 'Se imprimirá «' + larga + '».';
}

// Fecha de hoy en el huso del navegador, en formato YYYY-MM-DD.
function hoyISO() {
  var d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

// Formatea YYYY-MM-DD como fecha larga. Se construye la fecha por partes
// porque new Date('2025-12-10') se interpreta en UTC y en México mostraría
// el día anterior.
function fechaLarga(iso) {
  var p = String(iso || '').split('-');
  if (p.length !== 3) return '';
  var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generateQRCode(text, size, ecLevel) {
  size = size || 150;
  ecLevel = ecLevel || 'M';
  var qr = qrcode(0, ecLevel);
  qr.addData(text);
  qr.make();
  var moduleCount = qr.getModuleCount();
  var cellSize = size / moduleCount;
  var canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  var ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  for (var row = 0; row < moduleCount; row++) {
    for (var col = 0; col < moduleCount; col++) {
      if (qr.isDark(row, col)) {
        ctx.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
      }
    }
  }
  return canvas.toDataURL('image/png');
}

function getDensityConfig(density) {
  if (density === 'baja') return { stepDiagonal: 200, stepAlongLine: 250 };
  if (density === 'media') return { stepDiagonal: 140, stepAlongLine: 180 };
  return { stepDiagonal: 100, stepAlongLine: 130 };
}

// =========================================================================
// WATERMARK ENGINE
// =========================================================================
function drawLayer(page, p) {
  var text1 = p.text1, text2 = p.text2, font = p.font, color = p.color,
      size = p.size, lineGap = p.lineGap, radians = p.radians,
      rotation = p.rotation, diagonal = p.diagonal, width = p.width,
      height = p.height, spacing = p.spacing, alongSpacing = p.alongSpacing,
      opacity = p.opacity, offsetD = p.offsetD;

  for (var d = -diagonal; d < diagonal * 2; d += spacing) {
    for (var pos = -diagonal; pos < diagonal * 2; pos += alongSpacing) {
      var x = pos * Math.cos(radians) - (d + offsetD) * Math.sin(radians);
      var y = pos * Math.sin(radians) + (d + offsetD) * Math.cos(radians);
      if (x >= -100 && x <= width + 100 && y >= -100 && y <= height + 100) {
        page.drawText(text1, { x: x, y: y, size: size, font: font, color: color, opacity: opacity, rotate: PDFLib.degrees(rotation) });
        var ox = lineGap * Math.sin(radians);
        var oy = -lineGap * Math.cos(radians);
        if (text2) page.drawText(text2, { x: x + ox, y: y + oy, size: size, font: font, color: color, opacity: opacity, rotate: PDFLib.degrees(rotation) });
      }
    }
  }
}

function applyWatermark(page, opts) {
  var text1 = opts.text1, text2 = opts.text2, font = opts.font,
      color = opts.color, size = opts.size, config = opts.config,
      baseOpacity = opts.baseOpacity, layerMode = opts.layerMode,
      multiLayer = opts.multiLayer;
  var sz = page.getSize();
  var width = sz.width, height = sz.height;
  var lineGap = size * 1.2;
  var rotation = -45;
  var radians = rotation * Math.PI / 180;
  var diagonal = Math.sqrt(width * width + height * height);
  var base = {
    text1: text1, text2: text2, font: font, color: color, size: size,
    lineGap: lineGap, radians: radians, rotation: rotation,
    diagonal: diagonal, width: width, height: height
  };

  if (layerMode === '3layer') {
    drawLayer(page, Object.assign({}, base, { spacing: config.stepDiagonal * 2.5, alongSpacing: config.stepAlongLine * 2, opacity: baseOpacity, offsetD: 0 }));
    drawLayer(page, Object.assign({}, base, { spacing: config.stepDiagonal * 1.8, alongSpacing: config.stepAlongLine * 1.5, opacity: baseOpacity * 0.3, offsetD: (config.stepDiagonal * 1.8) / 2 }));
    drawLayer(page, Object.assign({}, base, { spacing: config.stepDiagonal * 1.2, alongSpacing: config.stepAlongLine * 1.2, opacity: 0.03, offsetD: 0 }));
  } else if (layerMode === 'cert') {
    drawLayer(page, Object.assign({}, base, { spacing: config.stepDiagonal * 3, alongSpacing: config.stepAlongLine * 2.5, opacity: baseOpacity * 0.6, offsetD: 0 }));
  } else if (layerMode === 'simple') {
    var layers = multiLayer ? 2 : 1;
    for (var layer = 0; layer < layers; layer++) {
      drawLayer(page, Object.assign({}, base, {
        spacing: config.stepDiagonal, alongSpacing: config.stepAlongLine,
        opacity: layer === 0 ? baseOpacity : baseOpacity * 0.7,
        offsetD: layer * (config.stepDiagonal / 2)
      }));
    }
  }
}

// =========================================================================
// FLATTEN ENGINE
// =========================================================================
async function flattenPDF(pdfBytes, opts) {
  var scale = (opts && opts.scale) || 3;
  var quality = (opts && opts.quality) || 0.92;
  var progressCallback = opts && opts.onProgress;

  pdfjsLib.GlobalWorkerOptions.workerSrc =
    '/marca/vendor/pdfjs-3.11.174/pdf.worker.min.js';

  // isEvalSupported: false — la política de seguridad del sitio (CSP) no
  // permite generar código con eval; así pdf.js no lo intenta.
  var loadingTask = pdfjsLib.getDocument({ data: pdfBytes, isEvalSupported: false });
  var pdfJsDoc = await loadingTask.promise;
  var flatDoc = await PDFLib.PDFDocument.create();
  var numPages = pdfJsDoc.numPages;

  for (var i = 1; i <= numPages; i++) {
    if (progressCallback) progressCallback(i, numPages);
    var page = await pdfJsDoc.getPage(i);
    var viewport = page.getViewport({ scale: scale });
    var canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    var ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
    var imgDataUrl = canvas.toDataURL('image/jpeg', quality);
    var imgBytes = await fetch(imgDataUrl).then(function(r) { return r.arrayBuffer(); });
    var img = await flatDoc.embedJpg(imgBytes);
    var origViewport = page.getViewport({ scale: 1 });
    var newPage = flatDoc.addPage([origViewport.width, origViewport.height]);
    newPage.drawImage(img, { x: 0, y: 0, width: origViewport.width, height: origViewport.height });
  }
  pdfJsDoc.destroy();
  return flatDoc;
}

// =========================================================================
// BLOQUEO ANTI-EDICIÓN — cifrado AES-256 (PDF 2.0, R6) con permisos
// =========================================================================
// Aplanar deja cada página como una sola imagen, pero eso no basta: Acrobat
// ("Editar PDF") y los conversores a Word le pasan OCR automáticamente y la
// vuelven texto editable. Cifrar con una contraseña de propietario aleatoria
// (que nadie conoce) y SIN contraseña de apertura hace que el archivo se abra
// normal, pero que los visores que respetan permisos (Acrobat incluido)
// nieguen editarlo, copiarlo o reconocer texto. Sólo se permite imprimir.
// /P es una restricción que aplica el visor, no criptográfica: un conversor
// que la ignore, o imprimir a un PDF nuevo, sigue pudiendo pasarle OCR.
var PDF_PERMISOS_SOLO_IMPRIMIR = -1852; // bits 3 y 12 + reservados (ISO 32000-2, tabla 22)

function randomBytes(n) {
  var b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

function concatBytes() {
  var total = 0, i;
  for (i = 0; i < arguments.length; i++) total += arguments[i].length;
  var out = new Uint8Array(total), off = 0;
  for (i = 0; i < arguments.length; i++) { out.set(arguments[i], off); off += arguments[i].length; }
  return out;
}

function bytesToHex(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return s;
}

// AES-CBC sin relleno: WebCrypto siempre agrega un bloque PKCS#7 completo
// cuando la entrada es múltiplo de 16; basta con descartarlo.
async function aesCbcSinRelleno(keyBytes, iv, data) {
  var key = await crypto.subtle.importKey('raw', keyBytes, 'AES-CBC', false, ['encrypt']);
  var out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: iv }, key, data));
  return out.subarray(0, data.length);
}

// Algoritmo 2.B de ISO 32000-2 (hash de contraseña para R6).
async function pdfHashR6(password, salt, udata) {
  var k = new Uint8Array(await crypto.subtle.digest('SHA-256', concatBytes(password, salt, udata)));
  var e = null, ronda = 0;
  while (ronda < 64 || e[e.length - 1] > ronda - 32) {
    var seq = concatBytes(password, k, udata);
    var k1 = new Uint8Array(seq.length * 64);
    for (var j = 0; j < 64; j++) k1.set(seq, j * seq.length);
    e = await aesCbcSinRelleno(k.subarray(0, 16), k.subarray(16, 32), k1);
    var suma = 0;
    for (var s = 0; s < 16; s++) suma += e[s];
    k = new Uint8Array(await crypto.subtle.digest(['SHA-256', 'SHA-384', 'SHA-512'][suma % 3], e));
    ronda++;
  }
  return k.subarray(0, 32);
}

// Cifra en sitio todas las cadenas y flujos de un documento pdf-lib y le
// agrega el diccionario /Encrypt. Debe llamarse justo antes de guardar, y el
// documento debe guardarse con useObjectStreams: false.
async function lockPdfDocument(doc) {
  var ctx = doc.context;
  await doc.flush(); // las imágenes se escriben al contexto hasta aquí
  // pdf-lib escribe cabecera 1.7; AES-256 (R6) es la extensión 8 de Adobe
  // sobre 1.7, y el catálogo debe declararla para los lectores estrictos.
  doc.catalog.set(PDFLib.PDFName.of('Extensions'),
    ctx.obj({ ADBE: { BaseVersion: '1.7', ExtensionLevel: 8 } }));

  var fileKey = randomBytes(32);
  var cryptoKey = await crypto.subtle.importKey('raw', fileKey, 'AES-CBC', false, ['encrypt']);
  async function cifrar(data) {
    var iv = randomBytes(16);
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: iv }, cryptoKey, data));
    return concatBytes(iv, ct);
  }
  async function cifrarValor(obj) {
    if (obj instanceof PDFLib.PDFString || obj instanceof PDFLib.PDFHexString) {
      return PDFLib.PDFHexString.of(bytesToHex(await cifrar(obj.asBytes())));
    }
    if (obj instanceof PDFLib.PDFArray) {
      for (var i = 0; i < obj.size(); i++) obj.set(i, await cifrarValor(obj.get(i)));
    } else if (obj instanceof PDFLib.PDFDict) {
      var entries = obj.entries();
      for (var j = 0; j < entries.length; j++) obj.set(entries[j][0], await cifrarValor(entries[j][1]));
    }
    return obj;
  }

  var objetos = ctx.enumerateIndirectObjects();
  for (var n = 0; n < objetos.length; n++) {
    var ref = objetos[n][0], obj = objetos[n][1];
    if (obj instanceof PDFLib.PDFStream) {
      var contenido = obj.getContents(); // ya codificado (Flate/DCT)
      await cifrarValor(obj.dict);
      ctx.assign(ref, PDFLib.PDFRawStream.of(obj.dict, await cifrar(contenido)));
    } else {
      ctx.assign(ref, await cifrarValor(obj));
    }
  }

  // Contraseña de usuario vacía (abre sin pedir nada); la de propietario es
  // aleatoria y se descarta, así que los permisos no se pueden levantar.
  var userPwd = new Uint8Array(0);
  var ownerPwd = new TextEncoder().encode(bytesToHex(randomBytes(32)));
  var zeroIv = new Uint8Array(16);

  var uVal = randomBytes(8), uKey = randomBytes(8);
  var U = concatBytes(await pdfHashR6(userPwd, uVal, new Uint8Array(0)), uVal, uKey);
  var UE = await aesCbcSinRelleno(await pdfHashR6(userPwd, uKey, new Uint8Array(0)), zeroIv, fileKey);

  var oVal = randomBytes(8), oKey = randomBytes(8);
  var O = concatBytes(await pdfHashR6(ownerPwd, oVal, U), oVal, oKey);
  var OE = await aesCbcSinRelleno(await pdfHashR6(ownerPwd, oKey, U), zeroIv, fileKey);

  var p = PDF_PERMISOS_SOLO_IMPRIMIR >>> 0;
  var permsPlain = concatBytes(
    new Uint8Array([p & 0xff, (p >>> 8) & 0xff, (p >>> 16) & 0xff, (p >>> 24) & 0xff, 0xff, 0xff, 0xff, 0xff]),
    new TextEncoder().encode('Tadb'), randomBytes(4));
  var Perms = await aesCbcSinRelleno(fileKey, zeroIv, permsPlain); // un bloque = ECB

  function hex(b) { return PDFLib.PDFHexString.of(bytesToHex(b)); }
  ctx.trailerInfo.Encrypt = ctx.register(ctx.obj({
    Filter: 'Standard', V: 5, R: 6, Length: 256,
    CF: { StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32 } },
    StmF: 'StdCF', StrF: 'StdCF',
    O: hex(O), U: hex(U), OE: hex(OE), UE: hex(UE), Perms: hex(Perms),
    P: PDF_PERMISOS_SOLO_IMPRIMIR, EncryptMetadata: true
  }));
  var fileId = bytesToHex(randomBytes(16));
  ctx.trailerInfo.ID = ctx.obj([PDFLib.PDFHexString.of(fileId), PDFLib.PDFHexString.of(fileId)]);
}

async function saveLockedPdf(doc) {
  await lockPdfDocument(doc);
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}

// =========================================================================
// CERTIFICATION PAGE BUILDER
// =========================================================================
async function buildCertificationPage(certPage, pdfDoc, opts) {
  var font = opts.font, fontBold = opts.fontBold,
      reportNumber = opts.reportNumber, totalPages = opts.totalPages,
      fechaEmision = opts.fechaEmision,
      verificationId = opts.verificationId;
  var sz = certPage.getSize();
  var W = sz.width, H = sz.height;

  // ---- Paleta ----
  var greenDark = PDFLib.rgb(0, 56/255, 0);
  var green     = PDFLib.rgb(0, 86/255, 0);
  var gold      = PDFLib.rgb(0.70, 0.56, 0.20);
  var ink       = PDFLib.rgb(0.13, 0.13, 0.13);
  var muted     = PDFLib.rgb(0.42, 0.42, 0.42);
  var panelBg   = PDFLib.rgb(0.975, 0.985, 0.975);
  var line      = PDFLib.rgb(0.80, 0.84, 0.80);

  // ---- Helpers ----
  function tW(s, size, f) { return f.widthOfTextAtSize(s, size); }
  function center(s, y, size, f, color, extra) {
    var o = { x: (W - tW(s, size, f)) / 2, y: y, size: size, font: f, color: color };
    if (extra) { for (var k in extra) o[k] = extra[k]; }
    certPage.drawText(s, o);
  }
  function wrap(text, size, f, maxW) {
    var words = text.split(' '), lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var test = cur ? cur + ' ' + words[i] : words[i];
      if (tW(test, size, f) > maxW && cur) { lines.push(cur); cur = words[i]; }
      else { cur = test; }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // Dos fechas distintas y ambas ciertas: la que lleva el informe y el día en
  // que se produjo este archivo. Sólo coinciden cuando se emite y se entrega
  // el mismo día.
  var today = new Date();
  var dateStr = today.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
  var emisionStr = fechaLarga(fechaEmision) || dateStr;

  // ================= MARCO =================
  certPage.drawRectangle({ x: 26, y: 26, width: W - 52, height: H - 52, borderColor: green, borderWidth: 2.5 });
  certPage.drawRectangle({ x: 34, y: 34, width: W - 68, height: H - 68, borderColor: gold, borderWidth: 0.8 });
  // Esquinas doradas (corchetes)
  var c = 42, cl = 16;
  var corners = [[c, H - c, 1, -1], [W - c, H - c, -1, -1], [c, c, 1, 1], [W - c, c, -1, 1]];
  for (var ci = 0; ci < corners.length; ci++) {
    var cx = corners[ci][0], cy = corners[ci][1], sx = corners[ci][2], sy = corners[ci][3];
    certPage.drawLine({ start: { x: cx, y: cy }, end: { x: cx + cl * sx, y: cy }, thickness: 1.2, color: gold });
    certPage.drawLine({ start: { x: cx, y: cy }, end: { x: cx, y: cy + cl * sy }, thickness: 1.2, color: gold });
  }

  // ================= SELLO / MONOGRAMA =================
  var sealCx = W / 2, sealCy = H - 92;
  certPage.drawEllipse({ x: sealCx, y: sealCy, xScale: 27, yScale: 27, color: PDFLib.rgb(1,1,1), borderColor: green, borderWidth: 2 });
  certPage.drawEllipse({ x: sealCx, y: sealCy, xScale: 22, yScale: 22, borderColor: gold, borderWidth: 0.8 });
  certPage.drawText('EA', { x: sealCx - tW('EA', 20, fontBold) / 2, y: sealCy - 7, size: 20, font: fontBold, color: green });

  // ================= ENCABEZADO =================
  center('EJECUTIVA AMBIENTAL', H - 142, 16, fontBold, greenDark);
  center('S E G U R I D A D   E   H I G I E N E', H - 158, 7.5, font, muted);
  certPage.drawLine({ start: { x: 150, y: H - 172 }, end: { x: W - 150, y: H - 172 }, thickness: 0.8, color: gold });
  certPage.drawEllipse({ x: W / 2, y: H - 172, xScale: 2.4, yScale: 2.4, color: gold });

  // ================= TÍTULO =================
  center('CERTIFICADO DE AUTENTICIDAD', H - 205, 21, fontBold, ink);
  var subLines = wrap('Ejecutiva Ambiental certifica la autenticidad e integridad del informe identificado a continuacion, verificable en linea.', 10, font, W - 180);
  var subY = H - 226;
  for (var s = 0; s < subLines.length; s++) { center(subLines[s], subY, 10, font, muted); subY -= 14; }

  // ================= PANEL DE DATOS =================
  var pX = 70, pW = W - 140, pTop = H - 268, pH = 104, pY = pTop - pH;
  certPage.drawRectangle({ x: pX, y: pY, width: pW, height: pH, color: panelBg, borderColor: gold, borderWidth: 1 });
  certPage.drawRectangle({ x: pX, y: pY, width: 4, height: pH, color: green });

  certPage.drawText('FOLIO DEL INFORME', { x: pX + 20, y: pTop - 22, size: 8, font: fontBold, color: gold });
  certPage.drawText(reportNumber || 'S/N', { x: pX + 20, y: pTop - 46, size: 18, font: fontBold, color: green });
  certPage.drawLine({ start: { x: pX + 20, y: pTop - 60 }, end: { x: pX + pW - 20, y: pTop - 60 }, thickness: 0.6, color: line });

  certPage.drawText('FECHA DE EMISION', { x: pX + 20, y: pTop - 76, size: 7.5, font: fontBold, color: gold });
  certPage.drawText(emisionStr, { x: pX + 20, y: pTop - 92, size: 10, font: font, color: ink });
  certPage.drawText('TOTAL DE PAGINAS', { x: pX + 250, y: pTop - 76, size: 7.5, font: fontBold, color: gold });
  certPage.drawText(String(totalPages), { x: pX + 250, y: pTop - 92, size: 10, font: font, color: ink });

  // ================= VERIFICACIÓN + QR =================
  if (!VERIFY_BASE_URL) throw new Error('Falta VERIFY_BASE_URL en /marca/config.js.');
  var verifyUrl = VERIFY_BASE_URL +
                  '?documento=' + encodeURIComponent(verificationId || '');
  var qrDataUrl = generateQRCode(verifyUrl, 420, 'M');
  var qrBytes = await fetch(qrDataUrl).then(function(r) { return r.arrayBuffer(); });
  var qrImg = await pdfDoc.embedPng(qrBytes);

  var qrSize = 112, qrPad = 7;
  var qrBoxX = W - 70 - (qrSize + qrPad * 2);
  var qrX = qrBoxX + qrPad;
  var qrTop = pY - 22;            // debajo del panel
  var qrY = qrTop - qrSize;
  certPage.drawRectangle({ x: qrBoxX, y: qrY - qrPad, width: qrSize + qrPad * 2, height: qrSize + qrPad * 2, color: PDFLib.rgb(1,1,1), borderColor: green, borderWidth: 1.6 });
  certPage.drawRectangle({ x: qrBoxX + 3, y: qrY - qrPad + 3, width: qrSize + qrPad * 2 - 6, height: qrSize + qrPad * 2 - 6, borderColor: gold, borderWidth: 0.6 });
  certPage.drawImage(qrImg, { x: qrX, y: qrY, width: qrSize, height: qrSize });
  var qrCx = qrBoxX + (qrSize + qrPad * 2) / 2;
  certPage.drawText('ESCANEA PARA VERIFICAR', { x: qrCx - tW('ESCANEA PARA VERIFICAR', 7.5, fontBold) / 2, y: qrY - qrPad - 12, size: 7.5, font: fontBold, color: green });
  certPage.drawText('Autenticidad e integridad', { x: qrCx - tW('Autenticidad e integridad', 6.5, font) / 2, y: qrY - qrPad - 22, size: 6.5, font: font, color: muted });

  // Columna izquierda: qué confirma
  certPage.drawText('VERIFICACION EN LINEA', { x: pX, y: qrTop - 4, size: 11, font: fontBold, color: greenDark });
  certPage.drawLine({ start: { x: pX, y: qrTop - 12 }, end: { x: pX + 120, y: qrTop - 12 }, thickness: 1, color: gold });
  var bullets = [
    'Confirma que el folio fue emitido por Ejecutiva Ambiental.',
    'Comprueba la integridad del archivo original (sin paginas alteradas).',
    'Disponible las 24 horas escaneando el codigo QR de la derecha.'
  ];
  var bY = qrTop - 30, bMaxW = qrBoxX - pX - 24;
  for (var b = 0; b < bullets.length; b++) {
    certPage.drawText('-', { x: pX, y: bY, size: 9, font: fontBold, color: gold });
    var bl = wrap(bullets[b], 8.5, font, bMaxW);
    for (var bi = 0; bi < bl.length; bi++) { certPage.drawText(bl[bi], { x: pX + 10, y: bY, size: 8.5, font: font, color: ink }); bY -= 12; }
    bY -= 4;
  }

  // ================= NOTA DE INTEGRIDAD =================
  var noteTop = qrY - qrPad - 40;
  var note = 'Este documento goza de presuncion de integridad unicamente en su totalidad, al contar con ' +
    totalPages + ' paginas numeradas y protegidas mediante marca de agua digital. Cualquier alteracion, ' +
    'sustraccion o adicion de paginas invalida la autenticidad del documento completo.';
  var nLines = wrap(note, 8, font, W - 140);
  for (var n = 0; n < nLines.length; n++) { certPage.drawText(nLines[n], { x: 70, y: noteTop - n * 11, size: 8, font: font, color: muted }); }

  // ================= FIRMA + SELLO =================
  // Sello circular tenue (izquierda)
  var stCx = 150, stCy = 150;
  certPage.drawEllipse({ x: stCx, y: stCy, xScale: 38, yScale: 38, borderColor: green, borderWidth: 1.3, borderOpacity: 0.55 });
  certPage.drawEllipse({ x: stCx, y: stCy, xScale: 31, yScale: 31, borderColor: gold, borderWidth: 0.7, borderOpacity: 0.5 });
  certPage.drawText('DOCUMENTO', { x: stCx - tW('DOCUMENTO', 6, fontBold) / 2, y: stCy + 14, size: 6, font: fontBold, color: green, opacity: 0.6 });
  certPage.drawText('EA', { x: stCx - tW('EA', 15, fontBold) / 2, y: stCy - 5, size: 15, font: fontBold, color: green, opacity: 0.65 });
  certPage.drawText('CERTIFICADO', { x: stCx - tW('CERTIFICADO', 6, fontBold) / 2, y: stCy - 20, size: 6, font: fontBold, color: green, opacity: 0.6 });

  // Firma (derecha)
  var sgX1 = 330, sgX2 = W - 70, sgMid = (sgX1 + sgX2) / 2;
  certPage.drawLine({ start: { x: sgX1, y: 152 }, end: { x: sgX2, y: 152 }, thickness: 0.8, color: muted });
  certPage.drawText('Firma autorizada', { x: sgMid - tW('Firma autorizada', 8, font) / 2, y: 138, size: 8, font: font, color: muted });
  var legal1 = 'SOLUCION EN INGENIERIA EJECUTIVA AMBIENTAL';
  var legal2 = 'S.A. DE C.V.';
  certPage.drawText(legal1, { x: sgMid - tW(legal1, 7.5, fontBold) / 2, y: 124, size: 7.5, font: fontBold, color: green });
  certPage.drawText(legal2, { x: sgMid - tW(legal2, 7.5, fontBold) / 2, y: 114, size: 7.5, font: fontBold, color: green });

  // ================= PIE =================
  certPage.drawLine({ start: { x: 70, y: 64 }, end: { x: W - 70, y: 64 }, thickness: 0.8, color: gold });
  center('Documento generado digitalmente el ' + dateStr + ' - Verificable en linea - www.ejecutivambiental.com', 50, 7, font, muted);
  center('Folio ' + (reportNumber || 'S/N') + ' - Certificado por Ejecutiva Ambiental - Tel. 222 941 7295', 40, 6.5, font, muted);
}

function addFooterPageCount(page, cfg) {
  var currentPage = cfg.currentPage, totalPages = cfg.totalPages,
      reportNumber = cfg.reportNumber, font = cfg.font;
  var width = page.getWidth();
  // En el informe final el pie liga la página al informe; en el modo general
  // sólo numera y, si hay referencia, la menciona.
  var footerText = cfg.generico
    ? 'Página ' + currentPage + ' de ' + totalPages + (reportNumber ? ' · ' + reportNumber : '')
    : 'Página ' + currentPage + ' de ' + totalPages + ', reconocida como parte del informe "' + reportNumber + '"';
  var fontSize = 8;
  var textWidth = font.widthOfTextAtSize(footerText, fontSize);
  page.drawText(footerText, {
    x: (width - textWidth) / 2, y: 18,
    size: fontSize, font: font, color: PDFLib.rgb(0.35, 0.35, 0.35)
  });
}

// =========================================================================
// METADATA — nombre de producto unificado, aplicado una sola vez
// =========================================================================
var PRODUCT_NAME = 'Sistema de Proteccion y Certificacion Ejecutiva';
function applyMetadata(doc, mode, reportNumber, wmPreset) {
  if (mode === 'final') {
    doc.setTitle('Informe Final Digital ' + reportNumber);
    doc.setSubject('Informe certificado - ' + reportNumber);
    doc.setKeywords(['informe-final', 'certificado', 'ejecutiva-ambiental', reportNumber]);
  } else if (mode === 'aplanar') {
    doc.setTitle('Documento');
    doc.setSubject('Documento aplanado (imagen)');
    doc.setKeywords(['aplanado', 'escaneado', 'imagen']);
  } else if (!/PRELIMINAR|BORRADOR/.test(wmPreset || '')) {
    doc.setTitle('Documento' + (reportNumber ? ' ' + reportNumber : ''));
    doc.setSubject('Documento con marca de agua de seguridad');
    doc.setKeywords(['marca-agua', 'ejecutiva-ambiental']);
  } else {
    doc.setTitle('Documento Preliminar - NO OFICIAL' + (reportNumber ? ' ' + reportNumber : ''));
    doc.setSubject('Borrador / anexo con marca de agua de seguridad');
    doc.setKeywords(['preliminar', 'borrador', 'no-oficial', 'marca-agua', 'ejecutiva-ambiental']);
  }
  doc.setAuthor('Ejecutiva Ambiental');
  doc.setProducer(PRODUCT_NAME);
  doc.setCreator('Ejecutiva Ambiental - ' + PRODUCT_NAME);
}

// =========================================================================
// ARCHIVOS DE ENTRADA: PDF o fotos (modo aplanar)
// =========================================================================
function esImagen(f) {
  return /^image\/(jpeg|png)$/.test(f.type) || /\.(jpe?g|png)$/i.test(f.name || '');
}
function archivoAceptado(f) {
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) return true;
  return (state.mode === 'aplanar' || state.mode === 'herramientas') && esImagen(f);
}

// Convierte una foto en un PDF de una página tamaño carta (vertical u
// horizontal según la foto), con la imagen centrada y un margen pequeño.
async function imagenAPdfBytes(file) {
  var data = await file.arrayBuffer();
  var doc = await PDFLib.PDFDocument.create();
  var esPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
  var img = esPng ? await doc.embedPng(data) : await doc.embedJpg(data);
  var vertical = img.height >= img.width;
  var W = vertical ? 612 : 792, H = vertical ? 792 : 612, m = 18;
  var k = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height);
  var w = img.width * k, h = img.height * k;
  var page = doc.addPage([W, H]);
  page.drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  return doc.save();
}

async function archivoAPdfBytes(file) {
  if (esImagen(file)) return imagenAPdfBytes(file);
  return file.arrayBuffer();
}

async function unirArchivos(files) {
  var out = await PDFLib.PDFDocument.create();
  for (var i = 0; i < files.length; i++) {
    var src = await PDFLib.PDFDocument.load(await archivoAPdfBytes(files[i]));
    var copias = await out.copyPages(src, src.getPageIndices());
    copias.forEach(function (p) { out.addPage(p); });
  }
  return out.save();
}

// =========================================================================
// PROCESS SINGLE PDF
// =========================================================================
async function processSinglePDF(file, opts) {
  var mode = opts.mode,
      reportNumber = opts.reportNumber, text1 = opts.text1, text2 = opts.text2,
      baseOpacity = opts.baseOpacity, config = opts.config,
      shouldFlatten = opts.shouldFlatten, flatScale = opts.flatScale, flatQuality = opts.flatQuality,
      enableWatermark = opts.enableWatermark, enablePagination = opts.enablePagination,
      includeCertificate = opts.includeCertificate, fechaEmision = opts.fechaEmision;
  // Cada PDF certificable recibe un identificador inmutable. El folio puede
  // repetirse en una corrección, pero el QR de cada revisión siempre es distinto.
  var verificationId = (mode === 'final' && includeCertificate)
    ? crypto.randomUUID()
    : '';

  var bytes = file.pdfBytes || await archivoAPdfBytes(file);
  var pdfDoc = await PDFLib.PDFDocument.load(bytes);

  // Solo se necesitan fuentes para marca de agua, paginación o certificado.
  // El aplanado puro (solo escaneado) no requiere ninguna → se omite su carga.
  var needFonts = enableWatermark || enablePagination || (mode === 'final' && includeCertificate);
  var font = null, fontBold = null;
  if (needFonts) {
    // Helvetica estándar del PDF. Antes se intentaba incrustar Montserrat,
    // pero pdf-lib necesita «fontkit» para fuentes propias y nunca se cargó:
    // ese intento siempre fallaba y terminaba aquí. Se conserva el mismo
    // resultado visual sin la descarga inútil.
    font = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);
    fontBold = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  }

  var color = PDFLib.rgb(0, 86/255, 0);
  var size = 15;
  if (mode === 'aplanar' && opts.wmText) { text1 = opts.wmText; text2 = ''; }
  var wmBase = { text1: text1, text2: text2, font: font, color: color, size: size, config: config, baseOpacity: baseOpacity };

  var downloadName;

  // Ambos modos comparten el mismo motor de protección (watermark 3 capas +
  // paginación). La única diferencia es que "final" inserta la página de
  // certificado y excluye esa página de la numeración.
  var pages = pdfDoc.getPages();
  if (enableWatermark) {
    for (var i = 0; i < pages.length; i++) {
      applyWatermark(pages[i], Object.assign({}, wmBase, { layerMode: '3layer', multiLayer: false }));
    }
  }

  var includeCert = mode === 'final' && includeCertificate;
  if (includeCert) {
    var totalPages = pages.length;
    var certPage = pdfDoc.insertPage(1, PDFLib.PageSizes.Letter);
    await buildCertificationPage(certPage, pdfDoc, {
      font: font, fontBold: fontBold, reportNumber: reportNumber,
      totalPages: totalPages, verificationId: verificationId,
      fechaEmision: fechaEmision
    });
    if (enableWatermark) {
      applyWatermark(certPage, Object.assign({}, wmBase, { layerMode: '3layer', multiLayer: false }));
    }
  }

  if (enablePagination) {
    var finalPages = pdfDoc.getPages();
    var certPageIndex = includeCert ? 1 : -1;
    var numberedTotal = includeCert ? finalPages.length - 1 : finalPages.length;
    var numberedPage = 0;
    for (var j = 0; j < finalPages.length; j++) {
      if (j === certPageIndex) continue;
      numberedPage++;
      addFooterPageCount(finalPages[j], {
        currentPage: numberedPage, totalPages: numberedTotal, font: font,
        generico: mode !== 'final',
        reportNumber: mode !== 'final' ? (reportNumber || '').trim() : (reportNumber || 'N/A')
      });
    }
  }

  var esBorrador = mode === 'preliminar' && /PRELIMINAR|BORRADOR/.test(opts.wmPreset || '');
  applyMetadata(pdfDoc, mode, reportNumber, opts.wmPreset);
  // Sólo un preliminar o borrador lleva el prefijo en el nombre.
  downloadName = esBorrador ? 'Preliminar - ' + file.name : file.name;
  if (!/\.pdf$/i.test(downloadName)) downloadName = downloadName.replace(/\.[^.]+$/, '') + '.pdf';

  var finalPdfDoc = pdfDoc;
  if (shouldFlatten) {
    document.getElementById('processingNote').textContent = 'Aplanando "' + file.name + '"...';
    var intermediateBytes = await pdfDoc.save();
    finalPdfDoc = await flattenPDF(intermediateBytes, {
      scale: flatScale, quality: flatQuality,
      onProgress: function(current, total) {
        document.getElementById('processingNote').textContent =
          'Aplanando "' + file.name + '" – pág. ' + current + ' de ' + total + '...';
      }
    });
    // El aplanado crea un documento nuevo: reaplicamos la metadata.
    applyMetadata(finalPdfDoc, mode, reportNumber, opts.wmPreset);
  }

  var creationDate = new Date();
  finalPdfDoc.setCreationDate(creationDate);
  finalPdfDoc.setModificationDate(creationDate);

  // Un PDF aplanado sale además bloqueado: sin esto, Acrobat le pasa OCR a
  // las imágenes y lo vuelve editable.
  // En el modo aplanar el bloqueo es opcional (casilla «Bloquear»).
  var bloquear = shouldFlatten && !(mode === 'aplanar' && opts.lockPdf === false);
  var out = bloquear ? await saveLockedPdf(finalPdfDoc) : await finalPdfDoc.save();
  var blob = new Blob([out], { type: 'application/pdf' });
  var url = URL.createObjectURL(blob);
  state.blobURLs.push(url);

  // Huella SHA-256 del archivo final EXACTO que se descarga (para verificación).
  var sha256 = '';
  try { sha256 = await sha256Hex(out); } catch (e) { console.warn('No se pudo calcular SHA-256:', e); }

  return {
    downloadName: downloadName,
    url: url,
    sizeMB: (blob.size / (1024 * 1024)).toFixed(2),
    // Datos de verificación (solo relevantes para informe final con certificado)
    verifiable: includeCert,
    publicId: verificationId,
    folio: reportNumber || '',
    fechaEmision: fechaEmision || '',
    numPaginas: finalPdfDoc.getPageCount(),
    sha256: sha256
  };
}

// =========================================================================
// PROCESS ALL
// =========================================================================
async function processFiles() {
  var errors = validateConfig();
  if (errors.length > 0) return;
  var files = state.selectedFiles;
  if (!files || files.length === 0) return;

  goToStep(4);
  renderStep4('processing');

  try {
    var opts = buildOptionsFromUI();
    var results = [];

    // Aplanar y unir: todos los archivos, en el orden de la lista, forman un
    // solo documento que después se procesa como uno.
    if (opts.mode === 'aplanar' && opts.unir && files.length > 1) {
      document.getElementById('processingNote').textContent = 'Uniendo ' + files.length + ' archivos...';
      files = [{ name: 'Documentos unidos.pdf', pdfBytes: await unirArchivos(files) }];
    }

    var isAplanar = state.mode === 'aplanar';
    var verb = isAplanar ? 'Aplanando' : 'Procesando';
    for (var i = 0; i < files.length; i++) {
      var label = files.length > 1
        ? verb + ' ' + (i + 1) + ' de ' + files.length + ': ' + files[i].name
        : verb + ': ' + files[i].name;
      document.getElementById('processingTitle').textContent = label;
      document.getElementById('processingNote').textContent =
        isAplanar ? 'Preparando aplanado...' : 'Aplicando marca de agua...';
      results.push(await processSinglePDF(files[i], opts));
    }

    // ---- Registro de verificación (informes finales con certificado) ----
    for (var r = 0; r < results.length; r++) {
      var res = results[r];
      if (!res.verifiable || !res.folio || !res.sha256) continue;
      if (!supa) {
        res.regStatus = { type: 'warn', msg: 'Verificación no configurada (revisa Supabase).' };
      } else if (!authState.user) {
        res.regStatus = { type: 'warn', msg: 'No registrado — inicia sesión (barra superior) para habilitar la verificación.' };
      } else {
        document.getElementById('processingNote').textContent = 'Registrando folio ' + res.folio + '...';
        var reg = await registerInforme({
          public_id: res.publicId, folio: res.folio,
          sha256: res.sha256, num_paginas: res.numPaginas,
          fecha_emision: res.fechaEmision
        });
        res.regStatus = reg.ok
          ? { type: 'ok', msg: reg.replaced
              ? 'Registrado como R' + String(reg.revision).padStart(2, '0') + ' — la revisión anterior dejó de estar vigente.'
              : 'Registrado como R' + String(reg.revision).padStart(2, '0') + ' para verificación en línea.' }
          : { type: 'err', msg: 'No se pudo registrar: ' + reg.reason };
      }
    }

    mostrarResultados(results);
  } catch (err) {
    console.error('Error:', err);
    document.getElementById('errorMsg').textContent = 'Error al procesar: ' + (err.message || 'Error desconocido');
    renderStep4('error');
  }
}

// Lista de archivos listos para descargar (paso 4). La usan también las
// Herramientas PDF.
function mostrarResultados(results) {
    var resultsList = document.getElementById('resultsList');
    resultsList.innerHTML = '';
    for (var j = 0; j < results.length; j++) {
      var rs = results[j].regStatus;
      var regHtml = rs
        ? '<div class="r-reg ' + rs.type + '">' +
            (rs.type === 'ok' ? '●' : rs.type === 'err' ? '✕' : '⚠') + ' ' + escHtml(rs.msg) +
          '</div>'
        : '';
      var item = document.createElement('div');
      item.className = 'result-item';
      item.innerHTML =
        '<div class="r-info">' +
          '<div class="r-name">' + escHtml(results[j].downloadName) + '</div>' +
          '<div class="r-size">Tamaño: ' + results[j].sizeMB + ' MB</div>' +
          regHtml +
        '</div>' +
        '<a class="btn" href="' + results[j].url + '" download="' + escHtml(results[j].downloadName) + '">Descargar</a>';
      resultsList.appendChild(item);
    }
    renderStep4('result');
}

function clearResults() {
  state.blobURLs.forEach(function(u) { URL.revokeObjectURL(u); });
  state.blobURLs = [];
  document.getElementById('resultsList').innerHTML = '';
}

// =========================================================================
// EVENT LISTENERS
// =========================================================================
function bindEvents() {

  document.getElementById('fechaEmision').addEventListener('input', function () {
    state.fechaEmision = this.value;
    renderFechaEmisionLarga();
  });

  // Step 1: mode cards
  document.getElementById('cardFinal').addEventListener('click', function() {
    if (state.mode !== 'final') { state.applyWatermark = false; syncToForm(); }
    state.mode = 'final';
    renderModeCards();
    renderStepper();
  });
  document.getElementById('cardPreliminar').addEventListener('click', function() {
    if (state.mode !== 'preliminar') { state.applyWatermark = true; syncToForm(); }
    state.mode = 'preliminar';
    renderModeCards();
    renderStepper();
  });
  // Carril rápido: aplanar salta directo a la selección de archivos.
  document.getElementById('cardAplanar').addEventListener('click', function() {
    state.mode = 'aplanar';
    renderModeCards();
    syncToForm();
    goToStep(3);
  });
  document.getElementById('btnStep1Next').addEventListener('click', function() {
    syncToForm();
    goToStep(modoDirecto() ? 3 : 2);
  });
  document.getElementById('cardHerramientas').addEventListener('click', function() {
    state.mode = 'herramientas';
    renderModeCards();
    goToStep(3);
  });

  // Selector de calidad del modo aplanar
  var aqEl = document.getElementById('aplanarQuality');
  if (aqEl) aqEl.addEventListener('change', function() { state.aplanarQuality = aqEl.value; });
  document.getElementById('aplanarTexto').addEventListener('input', function() { state.aplanarTexto = this.value; });
  document.getElementById('aplanarBloquear').addEventListener('change', function() { state.aplanarBloquear = this.checked; });
  document.getElementById('aplanarUnir').addEventListener('change', function() { state.aplanarUnir = this.checked; renderUI(); });

  // Step 2: sync any change → state → re-render visibility
  document.querySelectorAll('#step2 input, #step2 select, #step2 textarea').forEach(function(el) {
    var eventName = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio')
      ? 'change' : 'input';
    el.addEventListener(eventName, function() {
      syncFromForm();
      renderConfigPanel();
    });
  });

  // Advanced accordion
  document.getElementById('advancedToggle').addEventListener('click', function() {
    state.advancedOpen = !state.advancedOpen;
    renderConfigPanel();
  });

  document.getElementById('btnStep2Back').addEventListener('click', function() { goToStep(1); });
  document.getElementById('btnStep2Next').addEventListener('click', function() { goToStep(3); });

  // Step 3: file selection
  document.getElementById('btnSelectFiles').addEventListener('click', function() {
    document.getElementById('fileInput').click();
  });
  document.getElementById('fileInput').addEventListener('change', function(e) {
    var files = Array.from(e.target.files).filter(archivoAceptado);
    if (state.mode === 'herramientas') { e.target.value = ''; window.MarcaHerramientas.agregar(files); return; }
    files.forEach(function(f) { state.selectedFiles.push(f); });
    e.target.value = '';
    renderUI();
  });

  // Drag and drop
  var dz = document.getElementById('dropZone');
  dz.addEventListener('dragover', function(e) {
    e.preventDefault();
    dz.classList.add('drag-over');
  });
  dz.addEventListener('dragleave', function(e) {
    if (!dz.contains(e.relatedTarget)) dz.classList.remove('drag-over');
  });
  dz.addEventListener('drop', function(e) {
    e.preventDefault();
    dz.classList.remove('drag-over');
    var files = Array.from(e.dataTransfer.files).filter(archivoAceptado);
    if (files.length === 0) return;
    if (state.mode === 'herramientas') { window.MarcaHerramientas.agregar(files); return; }
    files.forEach(function(f) { state.selectedFiles.push(f); });
    renderUI();
  });

  document.getElementById('btnStep3Back').addEventListener('click', function() {
    goToStep(modoDirecto() ? 1 : 2);
  });
  document.getElementById('btnProcess').addEventListener('click', processFiles);

  // Step 4: results navigation
  document.getElementById('btnNewConfig').addEventListener('click', function() {
    clearResults();
    state.selectedFiles = [];
    goToStep(1);
  });
  document.getElementById('btnMoreFiles').addEventListener('click', function() {
    clearResults();
    state.selectedFiles = [];
    goToStep(3);
  });
  document.getElementById('btnErrorBack').addEventListener('click', function() { goToStep(3); });
}

// =========================================================================
// INIT
// =========================================================================
// La fecha de emisión arranca en hoy, que es el caso más común; se cambia
// cuando el informe se entrega días después de emitido.
state.fechaEmision = hoyISO();
syncToForm();
bindEvents();
renderUI();

// Sesión de verificación
renderAuthBar();
refreshAuth();
(function () {
  var b = document.getElementById('btnMgmtSearch'), f = document.getElementById('mgmtFolio');
  var all = document.getElementById('btnMgmtAll'), estado = document.getElementById('mgmtEstado');
  if (b) b.addEventListener('click', function () { renderMgmt(f.value); });
  if (all) all.addEventListener('click', function () {
    f.value = ''; if (estado) estado.value = ''; renderMgmt('');
  });
  if (estado) estado.addEventListener('change', function () { renderMgmt(f.value); });
  if (f) f.addEventListener('keydown', function (e) { if (e.key === 'Enter') renderMgmt(f.value); });
})();
if (supa && supa.auth && supa.auth.onAuthStateChange) {
  supa.auth.onAuthStateChange(async function (event, session) {
    if (event === 'PASSWORD_RECOVERY') {
      authState.recovery = true;
      authState.user = session ? session.user : null;
      renderAuthBar();
      return;
    }
    authState.recovery = false;
    authState.user = session ? session.user : null;
    await loadCurrentProfile();
    renderAuthBar();
  });
}
