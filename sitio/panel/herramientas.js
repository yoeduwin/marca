// =========================================================================
// HERRAMIENTAS PDF — unir, eliminar, reordenar, rotar, extraer y dividir.
// Todo ocurre en el navegador; los archivos no salen del equipo.
// Usa del panel: PDFLib, pdfjsLib, archivoAPdfBytes, escHtml, state,
// mostrarResultados, goToStep, renderStep4 y, para «Aplanar al descargar»,
// flattenPDF, APLANAR_PRESETS, applyMetadata y saveLockedPdf.
// =========================================================================
(function () {
  var fuentes = [];   // { nombre, bytes: Uint8Array, protegido: bool }
  var paginas = [];   // { id, src, n, rot, sel, thumb }
  var seq = 0;
  var arrastrando = null;

  function $(id) { return document.getElementById(id); }
  function msg(t, ok) {
    var el = $('toolsMsg');
    el.textContent = t || '';
    el.classList.toggle('ok', !!ok);
  }

  // ---------------------------------------------------------- agregar
  async function agregar(files) {
    msg('');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/marca/vendor/pdfjs-3.11.174/pdf.worker.min.js';
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      try {
        var bytes = new Uint8Array(await archivoAPdfBytes(f));
        var protegido = false;
        try { await PDFLib.PDFDocument.load(bytes); }
        catch (e) { protegido = /encrypt/i.test(e.message || ''); if (!protegido) throw e; }
        var srcIdx = fuentes.push({ nombre: f.name, bytes: bytes, protegido: protegido }) - 1;
        var doc = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
        var nuevas = [];
        for (var n = 0; n < doc.numPages; n++) {
          var p = { id: ++seq, src: srcIdx, n: n, rot: 0, sel: false, thumb: '' };
          paginas.push(p); nuevas.push(p);
        }
        render();
        for (var k = 0; k < nuevas.length; k++) {
          nuevas[k].thumb = await miniatura(doc, nuevas[k].n);
          var img = document.querySelector('.t-pag[data-id="' + nuevas[k].id + '"] img');
          if (img) img.src = nuevas[k].thumb;
        }
        doc.destroy();
        if (protegido) msg('«' + f.name + '» está protegido con permisos: se puede ver, pero no editar. Quítalo o usa otra copia.');
      } catch (e) {
        console.error(e);
        msg('No se pudo abrir «' + f.name + '»: ' + (e.message || e));
      }
    }
  }

  async function miniatura(doc, n) {
    var page = await doc.getPage(n + 1);
    var v1 = page.getViewport({ scale: 1 });
    var vp = page.getViewport({ scale: 220 / Math.max(v1.width, v1.height) });
    var c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return c.toDataURL('image/jpeg', 0.75);
  }

  // ---------------------------------------------------------- vista
  function render() {
    var grid = $('toolsGrid');
    var varias = fuentes.length > 1;
    grid.innerHTML = paginas.map(function (p, i) {
      return '<div class="t-pag' + (p.sel ? ' sel' : '') + '" draggable="true" data-id="' + p.id + '">' +
        '<label class="t-check"><input type="checkbox"' + (p.sel ? ' checked' : '') + ' aria-label="Seleccionar página ' + (i + 1) + '" /></label>' +
        '<div class="t-img"><img alt="Página ' + (i + 1) + '" src="' + (p.thumb || '') + '" style="transform:rotate(' + p.rot + 'deg)" /></div>' +
        '<div class="t-num">' + (i + 1) + (varias ? ' <small>' + escHtml(fuentes[p.src].nombre) + ' · p. ' + (p.n + 1) + '</small>' : '') + '</div>' +
        '<div class="t-btns">' +
          '<button type="button" data-a="izq" title="Mover a la izquierda"' + (i === 0 ? ' disabled' : '') + '>←</button>' +
          '<button type="button" data-a="rot" title="Rotar 90°">↻</button>' +
          '<button type="button" data-a="del" title="Eliminar página">✕</button>' +
          '<button type="button" data-a="der" title="Mover a la derecha"' + (i === paginas.length - 1 ? ' disabled' : '') + '>→</button>' +
        '</div></div>';
    }).join('');
    var sel = paginas.filter(function (p) { return p.sel; }).length;
    $('toolsCuenta').textContent = paginas.length
      ? paginas.length + ' página' + (paginas.length === 1 ? '' : 's') + (sel ? ' · ' + sel + ' seleccionada' + (sel === 1 ? '' : 's') : '')
      : 'Sin páginas: agrega archivos arriba';
    ['tDescargar', 'tDividir', 'tCadaPagina', 'tVaciar', 'tSelTodo'].forEach(function (id) { $(id).disabled = !paginas.length; });
    ['tExtraer', 'tRotarSel', 'tBorrarSel', 'tSelNada'].forEach(function (id) { $(id).disabled = !sel; });
  }

  function indice(id) { return paginas.findIndex(function (p) { return p.id === id; }); }
  function mover(i, j) {
    if (j < 0 || j >= paginas.length) return;
    var p = paginas.splice(i, 1)[0];
    paginas.splice(j, 0, p);
    render();
  }

  var grid = $('toolsGrid');
  grid.addEventListener('click', function (ev) {
    var tile = ev.target.closest('.t-pag'); if (!tile) return;
    var i = indice(Number(tile.dataset.id)); var p = paginas[i];
    if (ev.target.matches('input[type=checkbox]')) { p.sel = ev.target.checked; render(); return; }
    var a = ev.target.dataset && ev.target.dataset.a;
    if (a === 'rot') { p.rot = (p.rot + 90) % 360; render(); }
    else if (a === 'del') { paginas.splice(i, 1); render(); }
    else if (a === 'izq') mover(i, i - 1);
    else if (a === 'der') mover(i, i + 1);
  });
  grid.addEventListener('dragstart', function (ev) {
    var tile = ev.target.closest('.t-pag'); if (!tile) return;
    arrastrando = Number(tile.dataset.id);
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', String(arrastrando));
  });
  grid.addEventListener('dragover', function (ev) {
    if (arrastrando == null) return;
    ev.preventDefault();
    var tile = ev.target.closest('.t-pag');
    grid.querySelectorAll('.t-pag.destino').forEach(function (t) { t.classList.remove('destino'); });
    if (tile) tile.classList.add('destino');
  });
  grid.addEventListener('drop', function (ev) {
    if (arrastrando == null) return;
    ev.preventDefault(); ev.stopPropagation();
    var tile = ev.target.closest('.t-pag');
    var de = indice(arrastrando); arrastrando = null;
    if (!tile) { render(); return; }
    mover(de, indice(Number(tile.dataset.id)));
  });
  grid.addEventListener('dragend', function () { arrastrando = null; render(); });

  $('tSelTodo').addEventListener('click', function () { paginas.forEach(function (p) { p.sel = true; }); render(); });
  $('tSelNada').addEventListener('click', function () { paginas.forEach(function (p) { p.sel = false; }); render(); });
  $('tRotarSel').addEventListener('click', function () {
    paginas.forEach(function (p) { if (p.sel) p.rot = (p.rot + 90) % 360; }); render();
  });
  $('tBorrarSel').addEventListener('click', function () {
    paginas = paginas.filter(function (p) { return !p.sel; }); render();
  });
  $('tAplanar').addEventListener('change', function () {
    $('rowTBloquear').classList.toggle('hidden', !this.checked);
  });
  $('tVaciar').addEventListener('click', function () { paginas = []; fuentes = []; msg(''); render(); });

  // ---------------------------------------------------------- salida
  function nombreBase() {
    var usadas = {};
    paginas.forEach(function (p) { usadas[p.src] = true; });
    var srcs = Object.keys(usadas);
    if (srcs.length === 1) return fuentes[srcs[0]].nombre.replace(/\.[^.]+$/, '');
    return 'Documentos unidos';
  }

  async function construir(lista) {
    var cargados = {};
    var out = await PDFLib.PDFDocument.create();
    for (var i = 0; i < lista.length; i++) {
      var p = lista[i], f = fuentes[p.src];
      if (f.protegido) throw new Error('«' + f.nombre + '» está protegido con permisos y no se puede editar.');
      if (!cargados[p.src]) cargados[p.src] = await PDFLib.PDFDocument.load(f.bytes);
      var copia = (await out.copyPages(cargados[p.src], [p.n]))[0];
      if (p.rot) copia.setRotation(PDFLib.degrees((copia.getRotation().angle + p.rot) % 360));
      out.addPage(copia);
    }
    out.setProducer('Sistema de Proteccion y Certificacion Ejecutiva');
    out.setCreator('Ejecutiva Ambiental - Herramientas PDF');
    return out.save();
  }

  async function generar(grupos) {
    // grupos: [{ nombre, paginas: [...] }]
    msg('');
    goToStep(4);
    renderStep4('processing');
    $('processingTitle').textContent = 'Preparando ' + (grupos.length === 1 ? 'el PDF' : grupos.length + ' archivos');
    try {
      var results = [];
      for (var i = 0; i < grupos.length; i++) {
        $('processingNote').textContent = grupos[i].nombre;
        var bytes = await construir(grupos[i].paginas);
        if ($('tAplanar').checked) {
          // Mismo motor y calidad estándar que el modo «Solo aplanar».
          var nombre = grupos[i].nombre;
          var plano = await flattenPDF(bytes, {
            scale: APLANAR_PRESETS.alta.scale, quality: APLANAR_PRESETS.alta.quality,
            onProgress: function (a, t) { $('processingNote').textContent = 'Aplanando «' + nombre + '» – pág. ' + a + ' de ' + t + '...'; }
          });
          applyMetadata(plano, 'aplanar', '');
          bytes = $('tBloquear').checked ? await saveLockedPdf(plano) : await plano.save();
        }
        var blob = new Blob([bytes], { type: 'application/pdf' });
        var url = URL.createObjectURL(blob);
        state.blobURLs.push(url);
        results.push({ downloadName: grupos[i].nombre, url: url, sizeMB: (blob.size / 1048576).toFixed(2) });
      }
      mostrarResultados(results);
    } catch (e) {
      console.error(e);
      $('errorMsg').textContent = 'No se pudo generar: ' + (e.message || e);
      renderStep4('error');
    }
  }

  // «1-3, 5, 8-9» → [[0,1,2],[4],[7,8]] (posiciones actuales, base 0)
  function leerRangos(texto, total) {
    var partes = String(texto || '').split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!partes.length) throw new Error('Escribe al menos un rango, por ejemplo 1-3, 4-7.');
    return partes.map(function (s) {
      var m = s.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
      if (!m) throw new Error('«' + s + '» no es un rango válido. Usa números como 1-3 o 5.');
      var a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
      if (a < 1 || b > total || a > b) throw new Error('El rango «' + s + '» no existe: hay ' + total + ' páginas.');
      var r = []; for (var k = a; k <= b; k++) r.push(k - 1); return r;
    });
  }

  $('tDescargar').addEventListener('click', function () {
    generar([{ nombre: nombreBase() + (fuentes.length > 1 ? '' : ' (editado)') + '.pdf', paginas: paginas.slice() }]);
  });
  $('tExtraer').addEventListener('click', function () {
    var sel = []; var nums = [];
    paginas.forEach(function (p, i) { if (p.sel) { sel.push(p); nums.push(i + 1); } });
    generar([{ nombre: nombreBase() + ' - paginas ' + resumen(nums) + '.pdf', paginas: sel }]);
  });
  $('tDividir').addEventListener('click', function () {
    try {
      var rangos = leerRangos($('tRangos').value, paginas.length);
      var base = nombreBase();
      generar(rangos.map(function (r) {
        return { nombre: base + ' - paginas ' + resumen(r.map(function (i) { return i + 1; })) + '.pdf',
                 paginas: r.map(function (i) { return paginas[i]; }) };
      }));
    } catch (e) { msg(e.message); }
  });
  $('tCadaPagina').addEventListener('click', function () {
    var base = nombreBase();
    generar(paginas.map(function (p, i) { return { nombre: base + ' - pagina ' + (i + 1) + '.pdf', paginas: [p] }; }));
  });

  function resumen(nums) {
    var out = [], i = 0;
    while (i < nums.length) {
      var j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      out.push(j > i ? nums[i] + '-' + nums[j] : String(nums[i]));
      i = j + 1;
    }
    return out.join(', ');
  }

  render();
  window.MarcaHerramientas = { agregar: agregar };
})();
