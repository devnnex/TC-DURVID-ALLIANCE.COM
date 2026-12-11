# Historial de insumos de GCoBarF

La macro de GCoBarF dispone de una vista de historial con búsqueda, usuario, acción y fechas de Colombia. Los filtros mantienen la misma altura en escritorio y se distribuyen en columnas en móvil. Sus registros muestran responsable, fecha, existencias y costos. Cafetería y Coctelería conservan sus vistas actuales: no tienen esta pestaña independiente de historial.

El jefe puede elegir **Eliminar historial** y confirmar en el diálogo. La acción elimina los documentos del historial de esa sede y guarda un punto de corte para los movimientos anteriores que respaldan la vista. Conserva existencias, costos, recetas, producciones, ventas y movimientos contables. Los nuevos movimientos vuelven a aparecer. Oracle registra quién eliminó el historial en la auditoría administrativa. El permiso se valida en Oracle y en el motor local; repetir la misma solicitud no elimina los registros posteriores.

En la hoja de producción de GCoBarF, la merma continúa calculándose a partir de los pesos inicial y final. Su indicador debajo del insumo aparece en verde cuando hay merma; las unidades adicionales también se señalan en verde. Se retiró el botón redundante **Aplicar merma**. Estos ajustes no cambian los cálculos.

Los módulos funcionales del commit anterior a la recuperación, `e4050e7`, seguían presentes. Se conservaron junto con la conexión reconstruida de J-Olivia y los respaldos cifrados automáticos. La edición web se publica desde `main`; la edición offline permanece local y conserva su transporte y sincronización propios.

Validación: `tests/material-history.test.ts`, `tests/browser/material-history.spec.ts`, los casos de merma automática de `tests/browser/ingredient-yield.spec.ts` y la alineación de pesos de `tests/browser/gcobarf-inventory-layout.spec.ts`. `scripts/test-material-history-live.ts` prueba Oracle con datos aislados y revierte toda la transacción, sin eliminar el historial real.
