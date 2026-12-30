// El administrador y el rol de escaneo manejan todo el conteo: cualquier entrega, reabrir y eliminar
// finalizadas. El operador, solo las entregas que hace, mientras están abiertas.
export const controlTotal = (user) => ['admin', 'escaneo'].includes(user?.role);
