<?php
/**
 * MARCA — API del acceso al panel. Todas las respuestas son JSON.
 * Las peticiones que cambian algo son POST con la cabecera X-MARCA: 1
 * (un sitio ajeno no puede enviarla sin permiso del navegador) y la cookie de
 * sesión es SameSite=Strict.
 */
require __DIR__ . '/lib/nucleo.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

function responder($datos, $codigo = 200) {
    http_response_code($codigo);
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}
function error_api($msg, $codigo = 400) { responder(array('error' => $msg), $codigo); }

function exigir_admin() {
    $u = usuario_actual();
    if (!$u) error_api('Tu sesión terminó. Vuelve a entrar.', 401);
    if ($u['rol'] !== 'administrador') error_api('Sólo un administrador puede hacer esto.', 403);
    return $u;
}

/** Cuenta administradores activos si se aplicara $cambio al usuario $nombre. */
function admins_activos_tras($usuarios, $nombre, $rol, $activo) {
    $n = 0;
    foreach ($usuarios as $u) {
        $r = $u['usuario'] === $nombre ? $rol : $u['rol'];
        $a = $u['usuario'] === $nombre ? $activo : !empty($u['activo']);
        if ($r === 'administrador' && $a) $n++;
    }
    return $n;
}

try {
    $accion = isset($_GET['accion']) ? $_GET['accion'] : '';

    if ($_SERVER['REQUEST_METHOD'] === 'GET' && $accion === 'estado') {
        $u = usuario_actual();
        $inst = instalado();
        if (!$inst) clave_instalacion();   // la crea para el primer administrador
        responder(array('instalado' => $inst, 'usuario' => $u ? publico($u) : null));
    }

    if ($_SERVER['REQUEST_METHOD'] !== 'POST') error_api('Método no permitido.', 405);
    if (!isset($_SERVER['HTTP_X_MARCA']) || $_SERVER['HTTP_X_MARCA'] !== '1') error_api('Petición no válida.', 403);
    $in = json_decode((string) file_get_contents('php://input'), true);
    if (!is_array($in)) $in = array();
    $v = function ($k) use ($in) { return isset($in[$k]) ? $in[$k] : null; };

    switch ($accion) {

    // ---------------------------------------------------------------- acceso
    case 'instalar': {
        if (instalado()) error_api('El panel ya tiene usuarios.', 409);
        if (!hash_equals(clave_instalacion(), strtoupper(trim((string) $v('clave'))))) {
            registrar_fallo('instalacion');
            error_api('La clave de instalación no coincide.', 403);
        }
        $nuevo = array(
            'usuario' => validar_usuario($v('usuario')),
            'nombre'  => validar_nombre($v('nombre')),
            'hash'    => password_hash(validar_contrasena($v('contrasena')), PASSWORD_DEFAULT),
            'rol'     => 'administrador', 'activo' => true,
            'sello'   => nuevo_sello(), 'creado' => date('c'),
        );
        con_bloqueo('usuarios.json', array('usuarios' => array()), function (&$d) use ($nuevo) {
            if (!empty($d['usuarios'])) error_api('El panel ya tiene usuarios.', 409);
            $d['usuarios'] = array($nuevo);
        });
        @unlink(datos_dir() . '/clave-instalacion.txt');
        abrir_sesion($nuevo);
        responder(array('ok' => true));
    }

    case 'entrar': {
        $usuario = strtolower(trim((string) $v('usuario')));
        $pass = (string) $v('contrasena');
        if (bloqueado($usuario)) error_api('Demasiados intentos. Espera 15 minutos y vuelve a intentar.', 429);
        $encontrado = null;
        foreach (lista_usuarios() as $u) if ($u['usuario'] === $usuario) $encontrado = $u;
        // Se verifica aunque el usuario no exista, para no delatarlo por el tiempo de respuesta.
        if ($encontrado) {
            $ok = password_verify($pass, $encontrado['hash']);
        } else {
            password_verify($pass, password_hash('marca', PASSWORD_DEFAULT));
            $ok = false;
        }
        if (!$ok) { registrar_fallo($usuario); error_api('Usuario o contraseña incorrectos.', 401); }
        if (empty($encontrado['activo'])) error_api('Tu usuario está desactivado. Habla con el administrador.', 403);
        limpiar_fallos($usuario);
        $u = con_bloqueo('usuarios.json', array('usuarios' => array()), function (&$d) use ($usuario, $pass) {
            foreach ($d['usuarios'] as &$x) {
                if ($x['usuario'] !== $usuario) continue;
                if (password_needs_rehash($x['hash'], PASSWORD_DEFAULT)) $x['hash'] = password_hash($pass, PASSWORD_DEFAULT);
                $x['ultimo_acceso'] = date('c');
                return $x;
            }
        });
        abrir_sesion($u);
        responder(array('ok' => true));
    }

    case 'salir':
        cerrar_sesion();
        responder(array('ok' => true));

    case 'mi_contrasena': {
        $yo = usuario_actual();
        if (!$yo) error_api('Tu sesión terminó. Vuelve a entrar.', 401);
        if (!password_verify((string) $v('actual'), $yo['hash'])) error_api('La contraseña actual no es correcta.', 403);
        $hash = password_hash(validar_contrasena($v('nueva')), PASSWORD_DEFAULT);
        $sello = nuevo_sello();
        con_bloqueo('usuarios.json', array('usuarios' => array()), function (&$d) use ($yo, $hash, $sello) {
            foreach ($d['usuarios'] as &$x) if ($x['usuario'] === $yo['usuario']) { $x['hash'] = $hash; $x['sello'] = $sello; }
        });
        $_SESSION['s'] = $sello;   // esta sesión sigue; las demás se cierran
        responder(array('ok' => true));
    }

    // ------------------------------------------------- administración
    case 'usuarios': {
        exigir_admin();
        responder(array('usuarios' => array_map('publico', lista_usuarios())));
    }

    case 'crear_usuario': {
        exigir_admin();
        $nuevo = array(
            'usuario' => validar_usuario($v('usuario')),
            'nombre'  => validar_nombre($v('nombre')),
            'hash'    => password_hash(validar_contrasena($v('contrasena')), PASSWORD_DEFAULT),
            'rol'     => validar_rol((string) $v('rol')), 'activo' => true,
            'sello'   => nuevo_sello(), 'creado' => date('c'),
        );
        con_bloqueo('usuarios.json', array('usuarios' => array()), function (&$d) use ($nuevo) {
            foreach ($d['usuarios'] as $x) if ($x['usuario'] === $nuevo['usuario']) error_api('Ya existe el usuario «' . $nuevo['usuario'] . '».', 409);
            $d['usuarios'][] = $nuevo;
        });
        responder(array('ok' => true));
    }

    case 'actualizar_usuario': {
        $yo = exigir_admin();
        $usuario = validar_usuario($v('usuario'));
        con_bloqueo('usuarios.json', array('usuarios' => array()), function (&$d) use ($usuario, $v, $yo) {
            $i = null;
            foreach ($d['usuarios'] as $k => $x) if ($x['usuario'] === $usuario) $i = $k;
            if ($i === null) error_api('No existe ese usuario.', 404);
            $x = $d['usuarios'][$i];
            $rol = $v('rol') !== null ? validar_rol((string) $v('rol')) : $x['rol'];
            $activo = $v('activo') !== null ? (bool) $v('activo') : !empty($x['activo']);
            if ($usuario === $yo['usuario'] && !$activo) error_api('No puedes desactivarte a ti mismo.');
            if (admins_activos_tras($d['usuarios'], $usuario, $rol, $activo) < 1) error_api('Debe quedar al menos un administrador activo.');
            if ($v('nombre') !== null) $x['nombre'] = validar_nombre($v('nombre'));
            $x['rol'] = $rol;
            if ($activo !== !empty($x['activo'])) $x['sello'] = nuevo_sello();
            $x['activo'] = $activo;
            if ($v('contrasena') !== null && $v('contrasena') !== '') {
                $x['hash'] = password_hash(validar_contrasena($v('contrasena')), PASSWORD_DEFAULT);
                $x['sello'] = nuevo_sello();   // cierra sus sesiones abiertas
            }
            $d['usuarios'][$i] = $x;
        });
        responder(array('ok' => true));
    }

    default:
        error_api('Acción desconocida.', 404);
    }
} catch (InvalidArgumentException $e) {
    error_api($e->getMessage(), 422);
} catch (Throwable $e) {
    error_log('MARCA api: ' . $e->getMessage());
    error_api('Error interno del panel. Avisa al administrador.', 500);
}
