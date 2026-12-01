<?php
/**
 * MARCA — núcleo del acceso al panel (sesiones y usuarios).
 *
 * Los usuarios viven en un archivo JSON FUERA de la carpeta pública:
 *   <carpeta de la cuenta>/marca-datos/usuarios.json   (p. ej. /home/USUARIO/marca-datos)
 * Las contraseñas se guardan sólo como hash (password_hash). El despliegue
 * nunca toca esa carpeta.
 */

// public_html/panel/lib → la carpeta de la cuenta (un nivel arriba de public_html).
define('MARCA_DATOS', dirname(__DIR__, 3) . '/marca-datos');
// La sesión dura 12 h desde el último uso, aunque se cierre el navegador:
// cubre una jornada sin volver a pedir la contraseña.
define('MARCA_INACTIVIDAD', 12 * 3600);
define('MARCA_MAX_FALLOS_USUARIO', 5);       // intentos fallidos por usuario…
define('MARCA_MAX_FALLOS_IP', 20);           // …y por dirección IP…
define('MARCA_VENTANA_FALLOS', 15 * 60);     // …dentro de 15 minutos

function datos_dir() {
    if (!is_dir(MARCA_DATOS) && !@mkdir(MARCA_DATOS, 0700, true)) {
        throw new RuntimeException('No se pudo crear la carpeta de datos del panel.');
    }
    return MARCA_DATOS;
}

function leer_json($archivo, $defecto) {
    $p = datos_dir() . '/' . $archivo;
    if (!is_file($p)) return $defecto;
    $d = json_decode((string) file_get_contents($p), true);
    return is_array($d) ? $d : $defecto;
}

/**
 * Lee, modifica y guarda un JSON con bloqueo exclusivo, para que dos
 * peticiones simultáneas no se pisen. $fn recibe los datos por referencia y
 * devuelve lo que la función debe devolver.
 */
function con_bloqueo($archivo, $defecto, callable $fn) {
    $p = datos_dir() . '/' . $archivo;
    $fh = fopen($p, 'c+');
    if (!$fh) throw new RuntimeException('No se pudo abrir ' . $archivo);
    try {
        flock($fh, LOCK_EX);
        $d = json_decode((string) stream_get_contents($fh), true);
        if (!is_array($d)) $d = $defecto;
        $ret = $fn($d);
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($d, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        fflush($fh);
        @chmod($p, 0600);
        return $ret;
    } finally {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}

function lista_usuarios() {
    $d = leer_json('usuarios.json', array('usuarios' => array()));
    return isset($d['usuarios']) && is_array($d['usuarios']) ? $d['usuarios'] : array();
}

function instalado() {
    return count(lista_usuarios()) > 0;
}

/** Clave de instalación: sólo existe mientras no haya ningún usuario. */
function clave_instalacion() {
    $p = datos_dir() . '/clave-instalacion.txt';
    if (!is_file($p)) {
        file_put_contents($p, strtoupper(implode('-', str_split(bin2hex(random_bytes(8)), 4))) . "\n");
        @chmod($p, 0600);
    }
    return trim((string) file_get_contents($p));
}

function nuevo_sello() {
    return bin2hex(random_bytes(16));
}

function publico($u) {
    return array(
        'usuario' => $u['usuario'],
        'nombre'  => $u['nombre'],
        'rol'     => $u['rol'],
        'activo'  => !empty($u['activo']),
        'creado'  => isset($u['creado']) ? $u['creado'] : null,
        'ultimo_acceso' => isset($u['ultimo_acceso']) ? $u['ultimo_acceso'] : null,
    );
}

// ---------------------------------------------------------------- sesiones

function es_https() {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
}

function opciones_cookie($expira) {
    return array('expires' => $expira, 'path' => '/panel/', 'secure' => es_https(),
                 'httponly' => true, 'samesite' => 'Strict');
}

function iniciar_sesion() {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    // Sesiones en la carpeta privada del panel: la limpieza automática del
    // hosting (unos 24 min por defecto) no las borra antes de las 12 h.
    $dir = datos_dir() . '/sesiones';
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    if (is_dir($dir) && is_writable($dir)) session_save_path($dir);
    ini_set('session.gc_maxlifetime', (string) MARCA_INACTIVIDAD);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('MARCA_PANEL');
    session_set_cookie_params(array(
        'lifetime' => MARCA_INACTIVIDAD, 'path' => '/panel/', 'secure' => es_https(),
        'httponly' => true, 'samesite' => 'Strict',
    ));
    session_start();
}

/** Renueva la caducidad de la cookie: cuenta desde el último uso. */
function renovar_cookie() {
    setcookie(session_name(), session_id(), opciones_cookie(time() + MARCA_INACTIVIDAD));
}

function cerrar_sesion() {
    iniciar_sesion();
    $_SESSION = array();
    setcookie(session_name(), '', opciones_cookie(time() - 3600));
    session_destroy();
}

/** Usuario con sesión válida, o null. Revisa en cada petición que siga activo. */
function usuario_actual() {
    iniciar_sesion();
    if (empty($_SESSION['u'])) return null;
    if (time() - (int) ($_SESSION['t'] ?? 0) > MARCA_INACTIVIDAD) { cerrar_sesion(); return null; }
    foreach (lista_usuarios() as $u) {
        if ($u['usuario'] !== $_SESSION['u']) continue;
        // Desactivado, o su contraseña cambió desde otra sesión: fuera.
        if (empty($u['activo']) || !hash_equals((string) $u['sello'], (string) ($_SESSION['s'] ?? ''))) break;
        // Renovar como mucho una vez por minuto, no en cada petición.
        if (time() - (int) $_SESSION['t'] > 60) { $_SESSION['t'] = time(); renovar_cookie(); }
        return $u;
    }
    cerrar_sesion();
    return null;
}

function abrir_sesion($u) {
    iniciar_sesion();
    session_regenerate_id(true);
    $_SESSION['u'] = $u['usuario'];
    $_SESSION['s'] = $u['sello'];
    $_SESSION['t'] = time();
}

// ---------------------------------------------------- intentos fallidos

function ip_cliente() {
    return isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '?';
}

function bloqueado($usuario) {
    $d = leer_json('intentos.json', array());
    $limite = time() - MARCA_VENTANA_FALLOS;
    $cuenta = function ($k) use ($d, $limite) {
        return isset($d[$k]) ? count(array_filter($d[$k], function ($t) use ($limite) { return $t > $limite; })) : 0;
    };
    return $cuenta('u:' . $usuario) >= MARCA_MAX_FALLOS_USUARIO || $cuenta('ip:' . ip_cliente()) >= MARCA_MAX_FALLOS_IP;
}

function registrar_fallo($usuario) {
    con_bloqueo('intentos.json', array(), function (&$d) use ($usuario) {
        $limite = time() - MARCA_VENTANA_FALLOS;
        foreach (array('u:' . $usuario, 'ip:' . ip_cliente()) as $k) {
            $prev = isset($d[$k]) ? $d[$k] : array();
            $d[$k] = array_values(array_filter($prev, function ($t) use ($limite) { return $t > $limite; }));
            $d[$k][] = time();
        }
        foreach ($d as $k => $v) {   // limpieza
            $d[$k] = array_values(array_filter($v, function ($t) use ($limite) { return $t > $limite; }));
            if (!$d[$k]) unset($d[$k]);
        }
    });
}

function limpiar_fallos($usuario) {
    con_bloqueo('intentos.json', array(), function (&$d) use ($usuario) { unset($d['u:' . $usuario]); });
}

// ------------------------------------------------------------- validación

function validar_usuario($s) {
    $s = strtolower(trim((string) $s));
    // Un nombre corto (laura, j.perez) o un correo (laura@ejecutivambiental.com).
    $corto  = '/^[a-z0-9._-]{3,32}$/';
    $correo = '/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/';
    if (strlen($s) > 100 || (!preg_match($corto, $s) && !preg_match($correo, $s))) {
        throw new InvalidArgumentException('Usa un correo (p. ej. laura@ejecutivambiental.com) o un nombre de 3 a 32 caracteres sin acentos ni espacios.');
    }
    return $s;
}

function validar_nombre($s) {
    $s = trim(preg_replace('/\s+/u', ' ', (string) $s));
    if ($s === '' || mb_strlen($s) > 80) throw new InvalidArgumentException('Escribe el nombre (máximo 80 caracteres).');
    return $s;
}

function validar_contrasena($s) {
    $s = (string) $s;
    if (mb_strlen($s) < 7) throw new InvalidArgumentException('La contraseña debe tener al menos 7 caracteres.');
    if (strlen($s) > 200) throw new InvalidArgumentException('La contraseña es demasiado larga.');
    return $s;
}

function validar_rol($s) {
    if ($s !== 'administrador' && $s !== 'usuario') throw new InvalidArgumentException('Rol no válido.');
    return $s;
}
