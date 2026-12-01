// Sesión del panel MARCA: barra superior, cambio de contraseña y
// administración de usuarios (habla con api.php).
(function () {
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); }

  function api(accion, datos) {
    return fetch('api.php?accion=' + accion, {
      method: datos ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers: datos ? { 'Content-Type': 'application/json', 'X-MARCA': '1' } : {},
      body: datos ? JSON.stringify(datos) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { location.reload(); throw new Error(j.error || 'Sesión terminada.'); }
        if (!r.ok) throw new Error(j.error || 'No se pudo completar (' + r.status + ').');
        return j;
      });
    }, function () { throw new Error('Sin conexión con el servidor.'); });
  }
  function msg(id, texto, error) {
    var el = $(id); el.textContent = texto || ''; el.classList.toggle('err', !!error);
  }

  var yo = null;

  function alternar(id) {
    ['miCuentaPanel', 'usuariosPanel'].forEach(function (x) {
      $(x).classList.toggle('hidden', x !== id || !$(x).classList.contains('hidden'));
    });
  }

  // ---- usuarios
  function fmt(iso) {
    if (!iso) return 'nunca';
    try { return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return iso; }
  }
  function cargarUsuarios() {
    var box = $('usuariosLista');
    box.innerHTML = '<p class="cuenta-nota">Cargando…</p>';
    api('usuarios', {}).then(function (r) {
      box.innerHTML = r.usuarios.map(function (u) {
        var soyYo = yo && u.usuario === yo.usuario;
        return '<div class="usuario-fila' + (u.activo ? '' : ' inactivo') + '" data-u="' + esc(u.usuario) + '">' +
          '<span class="u-nombre"><b>' + esc(u.nombre) + '</b> · ' + esc(u.usuario) + (soyYo ? ' (tú)' : '') +
          '<small>Último acceso: ' + esc(fmt(u.ultimo_acceso)) + (u.activo ? '' : ' · DESACTIVADO') + '</small></span>' +
          '<select class="u-rol" aria-label="Rol"' + (soyYo ? ' disabled' : '') + '>' +
            '<option value="usuario"' + (u.rol === 'usuario' ? ' selected' : '') + '>Usuario</option>' +
            '<option value="administrador"' + (u.rol === 'administrador' ? ' selected' : '') + '>Administrador</option>' +
          '</select>' +
          '<button class="btn-mini ghost u-pass" type="button">Nueva contraseña</button>' +
          (soyYo ? '' : '<button class="btn-mini ghost u-activo" type="button">' + (u.activo ? 'Desactivar' : 'Activar') + '</button>') +
        '</div>';
      }).join('');
      box.querySelectorAll('.usuario-fila').forEach(function (fila) {
        var usuario = fila.dataset.u;
        var actualizar = function (datos, ok) {
          datos.usuario = usuario;
          api('actualizar_usuario', datos).then(function () { msg('msgUsuarios', ok); cargarUsuarios(); })
            .catch(function (e) { msg('msgUsuarios', e.message, true); cargarUsuarios(); });
        };
        var rol = fila.querySelector('.u-rol');
        rol.addEventListener('change', function () { actualizar({ rol: rol.value }, 'Rol actualizado.'); });
        var act = fila.querySelector('.u-activo');
        if (act) act.addEventListener('click', function () {
          var activar = act.textContent === 'Activar';
          actualizar({ activo: activar }, activar ? 'Usuario activado.' : 'Usuario desactivado: ya no puede entrar.');
        });
        fila.querySelector('.u-pass').addEventListener('click', function () {
          var p = window.prompt('Nueva contraseña para «' + usuario + '» (mínimo 10 caracteres). Compártela con la persona por un medio seguro.');
          if (p) actualizar({ contrasena: p }, 'Contraseña cambiada. Sus sesiones abiertas se cerraron.');
        });
      });
    }).catch(function (e) { box.innerHTML = ''; msg('msgUsuarios', e.message, true); });
  }

  $('formNuevoUsuario').addEventListener('submit', function (ev) {
    ev.preventDefault();
    api('crear_usuario', {
      nombre: $('nuNombre').value, usuario: $('nuUsuario').value,
      contrasena: $('nuContrasena').value, rol: $('nuRol').value
    }).then(function () {
      msg('msgUsuarios', 'Usuario «' + $('nuUsuario').value.trim().toLowerCase() + '» creado. Ya puede entrar.');
      ['nuNombre', 'nuUsuario', 'nuContrasena'].forEach(function (id) { $(id).value = ''; });
      $('nuRol').value = 'usuario';
      cargarUsuarios();
    }).catch(function (e) { msg('msgUsuarios', e.message, true); });
  });

  // ---- mi contraseña
  $('formMiPass').addEventListener('submit', function (ev) {
    ev.preventDefault();
    api('mi_contrasena', { actual: $('miActual').value, nueva: $('miNueva').value }).then(function () {
      $('miActual').value = ''; $('miNueva').value = '';
      msg('msgMiPass', 'Contraseña cambiada. Tus otras sesiones abiertas se cerraron.');
    }).catch(function (e) { msg('msgMiPass', e.message, true); });
  });

  $('btnMiCuenta').addEventListener('click', function () { msg('msgMiPass', ''); alternar('miCuentaPanel'); });
  $('btnUsuarios').addEventListener('click', function () {
    msg('msgUsuarios', ''); alternar('usuariosPanel');
    if (!$('usuariosPanel').classList.contains('hidden')) cargarUsuarios();
  });
  $('btnSalir').addEventListener('click', function () {
    api('salir', {}).then(function () { location.reload(); }, function () { location.reload(); });
  });

  api('estado').then(function (e) {
    if (!e.usuario) { location.reload(); return; }
    yo = e.usuario;
    $('sesionNombre').textContent = yo.nombre;
    $('sesionRol').textContent = yo.rol;
    $('miUsuarioOculto').value = yo.usuario;
    $('btnUsuarios').classList.toggle('hidden', yo.rol !== 'administrador');
  }).catch(function () {});
})();
