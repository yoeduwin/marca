<?php
/**
 * MARCA — puerta del panel. Sin sesión válida sólo se entrega la pantalla de
 * acceso; el panel (lib/app.html) se entrega únicamente a usuarios activos.
 */
require __DIR__ . '/lib/nucleo.php';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
readfile(__DIR__ . (usuario_actual() ? '/lib/app.html' : '/lib/acceso.html'));
