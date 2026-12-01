// La conexión se configura en /marca/config.js, compartido con el panel.
var MARCA_CONFIG = window.MARCA_CONFIG || {};
var SUPABASE_URL = MARCA_CONFIG.SUPABASE_URL || '';
var SUPABASE_KEY = MARCA_CONFIG.SUPABASE_KEY || '';

// Verificación del archivo por huella SHA-256. En false se oculta el
// recuadro y los mensajes dejan de ofrecerla. Es la única comprobación
// concluyente para un QR histórico, que sólo identifica el folio.
var MOSTRAR_VERIFICACION_ARCHIVO = false;

// Aviso al pie de una verificación exitosa. El informe digital no se publica
// en esta página: se consulta con el QR personalizado de su hoja membretada,
// que identifica la revisión exacta, o directamente con la empresa.
var AVISO_INFORME =
  'El <b>contenido del informe es confidencial</b>: corresponde a quien contrató el ' +
  'servicio y por eso no se publica en esta consulta. Para consultarlo, utilice el ' +
  'QR impreso en el propio documento o solicítelo a Ejecutiva Ambiental.';
var AVISO_AUTORIDAD =
  '<b>Autoridades:</b> este folio puede validarse en esta página. Para requerir ' +
  'información sujeta a confidencialidad, comuníquese al <b>222 941 7295</b> o a ' +
  '<a href="mailto:direccion.general@ejecutivambiental.com">direccion.general@<wbr>ejecutivambiental.com</a>.';

var supa = null;
try { supa = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); }
catch (e) { console.error('Supabase no disponible', e); }

var resultEl = document.getElementById('result');
var fileResultEl = document.getElementById('fileResult');
var folioInput = document.getElementById('folioInput');
// Contexto de una revisión exacta cuando la página se abrió desde el QR.
// Se conserva durante la verificación opcional del archivo para no degradar
// el acceso a una búsqueda por folio.
var exactDocumentContext = null;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m];
  });
}

function fmtDate(d) {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' }); }
  catch (e) { return d; }
}

function showWait(msg) {
  resultEl.innerHTML =
    '<div class="status wait"><div class="icon"><span class="spinner"></span></div>' +
    '<div><h3>Consultando…</h3><p>' + esc(msg || '') + '</p></div></div>';
}

async function loadDocumentAccess(publicId) {
  var slot = document.getElementById('documentAccess');
  if (!slot || !publicId || !supa) return;
  try {
    var res = await supa.rpc('obtener_acceso_documento', { p_public_id: publicId });
    // La consulta es asíncrona. Si mientras respondía se buscó otro folio,
    // este resultado ya salió de la pantalla: no debe escribir sobre el
    // aviso del resultado nuevo, que sí necesita la reserva completa.
    if (!slot.isConnected) return;
    if (res.error) throw res.error;
    var rows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
    if (!rows.length || !rows[0].url) return;
    var r = rows[0];
    slot.innerHTML =
      '<div class="access-card">' +
        '<p>Puede consultar el informe digital asociado a esta revisión.</p>' +
        '<a class="btn" href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer">Ver informe</a>' +
        (r.norma ? '<p class="norma">' + esc(r.norma) + '</p>' : '') +
      '</div>';
    var aviso = document.getElementById('avisoConsulta');
    if (aviso) aviso.innerHTML = avisoHtml(true);
  } catch (e) {
    console.warn('Acceso al informe no disponible:', e);
  }
}

// Con el informe ya disponible en pantalla la primera línea sobra: queda
// sólo la vía para autoridades.
function avisoHtml(conAccesoDirecto) {
  return '<div class="aviso">' +
    '<p>Esta página acredita la <b>autenticidad y vigencia</b> de este folio ante ' +
    'cualquier persona que lo consulte.</p>' +
    (conAccesoDirecto ? '' : '<p>' + AVISO_INFORME + '</p>') +
    '<p>' + AVISO_AUTORIDAD + '</p>' +
  '</div>';
}

function showAuthentic(rows, exactPublicId) {
  var r = rows[0];
  var extra = rows.length > 1
    ? '<div class="detail-row"><span class="k">Archivos registrados</span><span class="v">' + rows.length + '</span></div>'
    : '';
  resultEl.innerHTML =
    '<div class="status ok"><div class="icon">✓</div>' +
    '<div><h3>Documento auténtico</h3>' +
    '<p>Este folio fue emitido y registrado por Ejecutiva Ambiental.</p></div></div>' +
    '<div class="details">' +
      '<div class="detail-row"><span class="k">Folio</span><span class="v">' + esc(r.folio) + '</span></div>' +
      '<div class="detail-row"><span class="k">Revisión</span><span class="v">R' + String(r.revision == null ? 0 : r.revision).padStart(2, '0') + '</span></div>' +
      '<div class="detail-row"><span class="k">Fecha de emisión</span><span class="v">' + esc(fmtDate(r.fecha_emision || r.created_at)) + '</span></div>' +
      '<div class="detail-row"><span class="k">Total de páginas</span><span class="v">' + esc(r.num_paginas != null ? r.num_paginas : '—') + '</span></div>' +
      '<div class="detail-row"><span class="k">Estado</span><span class="v">Activo</span></div>' +
      extra +
    '</div>' +
    (exactPublicId ? '<div id="documentAccess"></div>' : '') +
    '<div id="avisoConsulta">' + avisoHtml(false) + '</div>' +
    (MOSTRAR_VERIFICACION_ARCHIVO
      ? '<p class="hint" style="margin-top:14px">Para máxima certeza, arrastra abajo el PDF que recibiste y confirmaremos que no fue alterado.</p>'
      : '');
  if (exactPublicId) loadDocumentAccess(exactPublicId);
}

function showSuperseded(folio, revision) {
  var rev = revision == null ? '' : ' R' + String(revision).padStart(2, '0');
  resultEl.innerHTML =
    '<div class="status bad"><div class="icon">!</div>' +
    '<div><h3>Versión no vigente</h3>' +
    '<p>La versión <b>' + esc(folio + rev) + '</b> fue <b>reemplazada por una corrección</b> y ya no es válida. ' +
    'Solicita al emisor el documento vigente. Tel. 222 941 7295.</p></div></div>';
}

function showAnulado(folio) {
  resultEl.innerHTML =
    '<div class="status bad"><div class="icon">!</div>' +
    '<div><h3>Folio anulado</h3>' +
    '<p>El folio <b>' + esc(folio) + '</b> fue <b>anulado</b> por Ejecutiva Ambiental y ya no es válido. ' +
    'Si recibiste este documento, comunícate al 222 941 7295.</p></div></div>';
}

function showLegacyAmbiguous(folio, rows) {
  var latest = rows[0];
  var rev = latest && latest.revision != null
    ? 'R' + String(latest.revision).padStart(2, '0')
    : 'la revisión vigente';
  resultEl.innerHTML =
    '<div class="status wait"><div class="icon">i</div>' +
    '<div><h3>' + (MOSTRAR_VERIFICACION_ARCHIVO
      ? 'QR histórico: verifica el archivo'
      : 'QR histórico: confirma con el emisor') + '</h3>' +
    '<p>Este QR identifica el folio <b>' + esc(folio) + '</b>, pero no una revisión concreta. ' +
    'El folio tiene ' + rows.length + ' versiones registradas y la vigente es <b>' + esc(rev) + '</b>. ' +
    (MOSTRAR_VERIFICACION_ARCHIVO
      ? 'Para saber si el documento que recibiste sigue vigente, sube el PDF en el recuadro inferior.'
      : 'Para saber si el documento que recibiste sigue vigente, comunícate al 222 941 7295.') +
    '</p></div></div>';
}

function showNotFound(folio) {
  resultEl.innerHTML =
    '<div class="status bad"><div class="icon">!</div>' +
    '<div><h3>No verificable</h3>' +
    '<p>No encontramos el folio <b>' + esc(folio) + '</b> en el registro de Ejecutiva Ambiental. ' +
    'Puede tratarse de un error de captura, un documento no oficial, o una alteración. ' +
    'Si tienes dudas, comunícate al 222 941 7295.</p></div></div>' +
    (MOSTRAR_VERIFICACION_ARCHIVO
      ? '<p class="hint" style="margin-top:14px">También puedes arrastrar el PDF abajo para buscarlo por su huella digital.</p>'
      : '');
}

function showError(msg) {
  resultEl.innerHTML =
    '<div class="status bad"><div class="icon">!</div>' +
    '<div><h3>No se pudo consultar</h3><p>' + esc(msg) + '</p></div></div>';
}

async function searchByDocumento(publicId) {
  publicId = (publicId || '').trim();
  if (!publicId) return;
  if (!supa) { showError('Servicio de verificación no disponible.'); return; }
  showWait('Consultando la revisión exacta del documento…');
  try {
    var res = await supa.rpc('verificar_documento', { p_public_id: publicId });
    if (res.error) throw res.error;
    var rows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
    var r = rows[0];
    if (!r) { exactDocumentContext = null; showNotFound('identificador desconocido'); return; }
    exactDocumentContext = {
      publicId: publicId,
      folio: r.folio,
      revision: r.revision,
      estado: r.estado
    };
    folioInput.value = r.folio;
    if (r.estado === 'activo') showAuthentic([r], publicId);
    else if (r.estado === 'anulado') showAnulado(r.folio);
    else showSuperseded(r.folio, r.revision);
  } catch (e) { showError(e.message || 'Error de conexión.'); }
}

async function searchByFolio(folio, legacyQr) {
  folio = (folio || '').trim();
  if (!folio) { resultEl.innerHTML = ''; return; }
  if (!supa) { showError('Servicio de verificación no disponible.'); return; }
  showWait('Buscando el folio ' + folio + '…');
  try {
    var res = await supa.rpc('buscar_folio', { p_folio: folio });
    if (res.error) throw res.error;
    var rows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
    if (legacyQr && rows.length > 1) { showLegacyAmbiguous(folio, rows); return; }
    var activas = rows.filter(function (x) { return x.estado === 'activo'; });
    if (activas.length) showAuthentic(activas, null);
    else if (rows.some(function (x) { return x.estado === 'anulado'; })) showAnulado(folio);
    else if (rows.length) showSuperseded(folio, rows[0].revision);
    else showNotFound(folio);
  } catch (e) { showError(e.message || 'Error de conexión.'); }
}

async function sha256Hex(arrayBuffer) {
  var digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

async function handleFile(file) {
  if (!file) return;
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    fileResultEl.innerHTML = '<div class="status bad" style="margin-top:14px"><div class="icon">!</div><div><h3>Archivo no válido</h3><p>Debe ser un PDF.</p></div></div>';
    return;
  }
  fileResultEl.innerHTML = '<div class="status wait" style="margin-top:14px"><div class="icon"><span class="spinner"></span></div><div><h3>Calculando huella…</h3><p>' + esc(file.name) + '</p></div></div>';
  try {
    var buf = await file.arrayBuffer();
    var hash = await sha256Hex(buf);
    if (!supa) { showError('Servicio no disponible.'); return; }
    var res = await supa.rpc('verificar_archivo', { p_sha256: hash });
    if (res.error) throw res.error;
    var rows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);

    if (rows.length) {
      var r = rows[0];
      folioInput.value = r.folio;
      if (r.estado === 'activo') {
        fileResultEl.innerHTML = '<div class="status ok" style="margin-top:14px"><div class="icon">✓</div><div><h3>Archivo auténtico e íntegro</h3><p>Coincide exactamente con <b>' + esc(r.folio) + ' R' + String(r.revision == null ? 0 : r.revision).padStart(2, '0') + '</b> registrado por Ejecutiva Ambiental. No fue alterado.</p></div></div>';
      } else if (r.estado === 'anulado') {
        fileResultEl.innerHTML = '<div class="status bad" style="margin-top:14px"><div class="icon">!</div><div><h3>Documento anulado</h3><p>Este archivo corresponde al folio <b>' + esc(r.folio) + '</b>, que fue <b>anulado</b> y ya no es válido.</p></div></div>';
      } else {
        fileResultEl.innerHTML = '<div class="status bad" style="margin-top:14px"><div class="icon">!</div><div><h3>Versión anterior (corregida)</h3><p>Este archivo pertenece al folio <b>' + esc(r.folio) + '</b> pero es una <b>versión que fue reemplazada</b>. Solicita el documento vigente al emisor.</p></div></div>';
      }
      if (exactDocumentContext) {
        var sameExactDocument =
          String(exactDocumentContext.folio || '').trim().toUpperCase() === String(r.folio || '').trim().toUpperCase() &&
          Number(exactDocumentContext.revision == null ? 0 : exactDocumentContext.revision) === Number(r.revision == null ? 0 : r.revision);

        if (sameExactDocument && r.estado === 'activo' && exactDocumentContext.estado === 'activo') {
          // Conserva el contexto exacto del QR y, por tanto, el botón Ver informe.
          showAuthentic([r], exactDocumentContext.publicId);
        }
        // Si el archivo cargado corresponde a otra revisión/folio, el resultado
        // superior continúa referido al QR original y no se expone otro acceso.
      } else {
        searchByFolio(r.folio);
      }
    } else {
      fileResultEl.innerHTML = '<div class="status bad" style="margin-top:14px"><div class="icon">!</div><div><h3>Archivo no registrado</h3><p>No encontramos ningún informe con esta huella. El documento no consta como emitido por Ejecutiva Ambiental (o fue modificado tras su emisión).</p><p class="mono" style="margin-top:8px">Huella: ' + hash + '</p></div></div>';
    }
  } catch (e) {
    fileResultEl.innerHTML = '<div class="status bad" style="margin-top:14px"><div class="icon">!</div><div><h3>Error</h3><p>' + esc(e.message || 'No se pudo leer el archivo.') + '</p></div></div>';
  }
}

document.getElementById('btnSearch').addEventListener('click', function () {
  exactDocumentContext = null;
  searchByFolio(folioInput.value);
});
folioInput.addEventListener('keydown', function (e) {
  if (e.key === 'Enter') {
    exactDocumentContext = null;
    searchByFolio(folioInput.value);
  }
});

var filecheck = document.getElementById('filecheck');
if (!MOSTRAR_VERIFICACION_ARCHIVO) {
  if (filecheck) filecheck.remove();
} else {
  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  drop.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function (e) { if (e.target.files[0]) handleFile(e.target.files[0]); });
  drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
  drop.addEventListener('drop', function (e) {
    e.preventDefault(); drop.classList.remove('over');
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
}

(function () {
  var params = new URLSearchParams(window.location.search);
  var documento = params.get('documento');
  var folio = params.get('folio');
  if (documento) {
    searchByDocumento(documento);
  } else if (folio) {
    folioInput.value = folio;
    searchByFolio(folio, true);
  }
})();
