export function defaultRouteFor(role) {
  if (role === 'escaneo') return '/conteo';
  if (role === 'caja') return '/caja';
  return '/dashboard';
}
