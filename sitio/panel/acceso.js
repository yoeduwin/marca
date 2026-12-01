// Pantalla de acceso del panel MARCA (habla con api.php del mismo panel).
(function () {
  function api(accion, datos) {
    return fetch('api.php?accion=' + accion, {
      method: datos ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers: datos ? { 'Content-Type': 'application/json', 'X-MARCA': '1' } : {},
      body: datos ? JSON.stringify(datos) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || 'No se pudo completar (' + r.status + ').');
        return j;
      });
    }, function () { throw new Error('Sin conexión con el servidor. Revisa tu internet.'); });
  }
  function $(id) { return document.getElementById(id); }

  function enviar(form, msgId, accion, datosFn) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var btn = form.querySelector('button[type=submit]');
      var txt = btn.textContent;
      btn.disabled = true; btn.textContent = 'Un momento…';
      $(msgId).textContent = '';
      api(accion, datosFn()).then(function () {
        location.reload();
      }).catch(function (e) {
        $(msgId).textContent = e.message;
        btn.disabled = false; btn.textContent = txt;
        var pass = form.querySelector('input[type=password]');
        if (pass && accion === 'entrar') { pass.value = ''; pass.focus(); }
      });
    });
  }

  enviar($('formEntrar'), 'msgEntrar', 'entrar', function () {
    return { usuario: $('usuario').value, contrasena: $('contrasena').value };
  });
  enviar($('formInstalar'), 'msgInstalar', 'instalar', function () {
    return { clave: $('clave').value, nombre: $('nNombre').value,
             usuario: $('nUsuario').value, contrasena: $('nContrasena').value };
  });

  api('estado').then(function (e) {
    if (e.usuario) { location.reload(); return; }
    $('accesoCargando').classList.add('hidden');
    var form = e.instalado ? $('formEntrar') : $('formInstalar');
    form.classList.remove('hidden');
    form.querySelector('input').focus();
  }).catch(function (e) {
    $('accesoCargando').textContent = e.message;
  });
})();
