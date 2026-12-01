# Retiro de insumos y selección múltiple

> **For agentic workers:** Use subagent-driven-development for the engine/backend and macro UI tasks. Verify the integrated online and local desktop editions before publishing the web.

**Goal:** Permitir al jefe retirar insumos vinculados, individualmente o por selección, sin perder historia ni inventar existencias.

**Architecture:** Eliminar significa retirar lógicamente el ID seleccionado. Recetas, producciones, ventas, compras, movimientos y costos históricos permanecen. Retirar un crudo no retira su aliñado ya preparado. Retirar un aliñado impide nuevas preparaciones que dependan de él; los productos afectados muestran el faltante. Oracle y el motor offline comparten estas reglas.

**Tech Stack:** JavaScript existente, Oracle ORDS/PLSQL, IndexedDB de la edición desktop, Electron/NSIS local y Playwright/Vitest.

**Spec:** Solicitud del usuario del 1 de diciembre de 2026: eliminar insumos vinculados y seleccionar/eliminar seleccionados, únicamente jefes, en todos los negocios de ambos proyectos.

## Restricciones

- No reactivar insumos retirados previamente.
- No borrar recetas, producción realizada, facturas ni historial de insumos.
- No cambiar costos de ventas históricas.
- Validar jefe y sucursal en el servidor y en el motor offline.
- La web continúa solo en línea. El desktop conserva su funcionamiento offline.
- Publicar únicamente la web; el instalador y sus fuentes permanecen en la carpeta hermana local.
- Conservar los cambios preexistentes del usuario en README/index/manifest, documentos y GCoBarF README.

## Tareas

- [x] Motor y Oracle: reproducir el rechazo actual al eliminar un insumo vinculado; cubrir retiro independiente, aliñados ya preparados, disponibilidad, historia y permisos.
- [x] Añadir `materials_delete_many` con 1–200 IDs únicos y revisiones esperadas; validar toda la selección antes del retiro y conservar idempotencia por operación.
- [x] Macro: quitar bloqueo por vínculo; añadir selección, seleccionar visibles, limpiar, conteo y confirmación detallada. Conservar selección por ID durante filtros/actualizaciones y limpiarla al cambiar de cuenta/sucursal.
- [x] Verificar eliminación individual y múltiple en GCoBarF, cafetería, coctelería y sucursal genérica; trabajadores sin acceso a estas acciones.
- [x] Desplegar únicamente los paquetes Oracle afectados, respaldados y compilados; ejecutar pruebas aisladas con rollback.
- [x] Compilar y probar web, copiar cambios funcionales al desktop conservando su transporte offline y regenerar instalador local.
- [x] Revisar cambios, publicar web en main y verificar GitHub Pages.

## Validaci?n

- 528 pruebas unitarias aprobadas.
- 32 pruebas de interfaz en Chrome, Firefox, WebKit y m?vil aprobadas.
- Oracle: permisos, atomicidad de revisiones, historial, existencias preparadas y cobro anterior al retiro verificados con rollback.
- Desktop: retiro m?ltiple sin conexi?n, recarga y sincronizaci?n sin duplicados en cuatro negocios.
