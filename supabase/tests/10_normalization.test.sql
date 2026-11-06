-- T-03 (revisión T-03): normalización de IP y teléfono antes de aplicar los límites de uso (REQ-028).
begin;
select plan(18);

select is(private.normalize_ip('1.2.3.4'), '1.2.3.4', 'IPv4 sin cambios');
select is(private.normalize_ip('  1.2.3.4 '), '1.2.3.4', 'se quitan los espacios');
select is(private.normalize_ip('::ffff:1.2.3.4'), '1.2.3.4', 'IPv4 mapeada en IPv6 equivale a la IPv4');
select is(private.normalize_ip('2001:db8:0:1::1'), private.normalize_ip('2001:db8:0:1:ffff::2'), 'dos direcciones del mismo /64 dan la misma clave');
select isnt(private.normalize_ip('2001:db8:0:1::1'), private.normalize_ip('2001:db8:0:2::1'), 'distinto /64, distinta clave');
select is(private.normalize_ip('no es una ip'), 'no es una ip', 'un texto que no es una IP se conserva en minúsculas');
select is(private.normalize_ip('   '), null, 'una IP en blanco no es válida');
select is(private.normalize_ip(null), null, 'null da null');

select is(private.normalize_phone('+41 79 123 45 67'), '+41791234567', 'internacional');
select is(private.normalize_phone('079 123 45 67'), '+41791234567', 'nacional con 0 y prefijo +41 por defecto');
select is(private.normalize_phone('0041 79 123 45 67'), '+41791234567', 'prefijo 00');
select is(private.normalize_phone('(079) 123-45-67'), '+41791234567', 'paréntesis y guiones');
select is(private.normalize_phone('+49 30 1234567'), '+49301234567', 'otro país');
select is(private.normalize_phone('abc'), null, 'letras: inválido');
select is(private.normalize_phone('12345'), null, 'demasiado corto o sin prefijo: inválido');
select is(private.normalize_phone('791234567'), null, 'sin 0 ni prefijo: inválido');
select is(private.normalize_phone('+'), null, 'solo un +: inválido');
select is(private.normalize_phone(''), null, 'vacío: sin teléfono');

select * from finish();
rollback;
