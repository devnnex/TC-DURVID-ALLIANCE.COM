# Reconstrucción y respaldo de JOLIVIA

La instancia reconstruida el 11 de diciembre de 2026 se llama **J-Olivia**, base **JOLIVIA**, esquema **ADMIN**, región **sa-bogota-1**. Oracle confirmó **Always Free** e instancia **Free**, con CPU y almacenamiento incluidos. Se conservó la dirección ORDS anterior y los nombres de paquetes, tablas, negocio y sucursales. No se contrató una base de pago.

## Datos recuperados

Se preservó una copia privada del almacenamiento del navegador antes de consultar o cambiar sus datos. La recuperación mantuvo los identificadores originales del negocio `tc-alliance` y sus tres sucursales.

| Sucursal | Última copia operativa recuperada, hora Colombia | Alcance |
| --- | --- | --- |
| GCOBARF Nutripet’s | 2 de diciembre de 2026, 00:12 | 65 insumos, 80 movimientos de insumos, 8 clientes, producciones, costeo y una venta |
| Jespresso Olivia · Coctelería | 1 de diciembre de 2026, 16:02 | 120 insumos, 638 movimientos de insumos, 15 recetas, compras, preparaciones, un cliente y cuatro ventas |
| Jespresso Olivia · Cafetería | Sin copia operativa localizada | Identidad y configuración inicial; sin inventar compras, recetas, ventas ni saldos |

Los modelos de costeo de GCoBarF y Coctelería se conservaron. El historial de versiones antiguo no contiene todos los modelos. El libro de movimientos de valoración de Coctelería recuperado tiene 200 entradas y es parcial. No existe evidencia para reconstruir cambios posteriores a esas fechas.

Se restablecieron los usuarios `admin`, `LuisGC`, `JhonTC` y `AlbertoCAF` con las contraseñas indicadas privadamente por el propietario. Las contraseñas no se guardan en el código ni en este documento; Oracle almacena verificadores SCRAM. Los actores históricos adicionales se conservaron deshabilitados. Las sesiones anteriores no se reactivaron.

## Protección continua

- Un desencadenador por tabla registra cada INSERT, UPDATE y DELETE en `alliance_backup_events`, con valores anteriores y nuevos, identidad de transacción y fecha. El registro participa en la misma transacción: un rollback tampoco deja un cambio de respaldo ficticio. Un fallo al guardar el registro impide confirmar silenciosamente una operación sin él.
- Los cambios de estructura generan una marca DDL. `npm run backups:install` añade cobertura a tablas nuevas y verifica la compilación antes de habilitarla. El instalador ORDS ejecuta este paso al actualizar la API.
- Un trabajo Oracle comprueba cambios pendientes cada minuto y solicita una exportación, agrupando solicitudes durante dos minutos. El workflow público revisa también cada cinco minutos. Son intervalos solicitados: GitHub puede retrasar ejecuciones, y no representan una garantía de recuperación sin pérdida.
- Cada exportación consulta un SCN consistente. Los archivos incluyen datos, definiciones DDL e índices, código PL/SQL, configuración de trabajos y el registro de cambios confirmado. Los números Oracle se preservan como texto JSON original y las fechas con su precisión UTC. Los trabajos externos no se reactivan automáticamente durante una prueba de restauración.
- La primera copia y la primera del día son completas. Entre ellas se guardan las tablas modificadas y referencias verificadas a copias anteriores, reduciendo almacenamiento. Se inicia otra copia completa antes de superar 100 eslabones. No se sobrescriben las versiones anteriores.
- Los archivos usan compresión y AES-256-GCM con nonce aleatorio y autenticación. Se guardan en el repositorio **privado** `devnnex/TC-DURVID-ALLIANCE-BACKUPS`. Se descargan y comprueban antes de marcar los eventos exactos como archivados. Una transacción que confirme tarde permanece pendiente aunque su número de secuencia sea menor.
- La clave se conserva en secretos de GitHub y en `.tools/recovery-2026-12-11/backup-recovery-key.txt`, privado y excluido de Git. Conservar también una copia de ese archivo fuera de este equipo. Sin esa clave, los respaldos cifrados no pueden abrirse.
- El diario conserva localmente siete días de eventos ya archivados; los pendientes no se purgan. Las versiones externas se conservan. Debe vigilarse el crecimiento de la base y del repositorio a medida que aumente el uso.
- La verificación realiza consultas reales aunque no haya cambios, evitando la inactividad habitual de la base. Un workflow privado independiente solicita esta revisión cada cuatro horas y puede reactivar únicamente una suspensión por inactividad del workflow público. No revierte una desactivación manual.

Las consultas y los respaldos no garantizan que Oracle nunca suspenda o termine una cuenta gratuita. Tampoco garantizan disponibilidad de GitHub, credenciales vigentes ni recuperación de cambios que aún no hayan salido de Oracle. Always Free está sujeto a condiciones del proveedor; no equivale a un contrato de disponibilidad o de conservación. Este diseño reduce la exposición y permite reconstruir desde una copia externa verificada.

## Mantenimiento

Los comandos requieren Node compatible y la configuración privada de mantenimiento. Nunca pegar secretos en argumentos o publicar `.env`.

```text
npm run backups:install
npm run backups:once
npm run backups:once -- --force
```

`--force` crea una copia completa. El respaldo por push cubre cambios del backend, frontend y scripts. El workflow funciona en el repositorio público para utilizar runners públicos gratuitos; los archivos de datos permanecen cifrados en el repositorio privado. La verificación privada usa pocas ejecuciones diarias. No se habilitaron extras de pago ni se cambiaron presupuestos de facturación.

Cuando se revoque la autorización GitHub utilizada para los respaldos, actualizar `ALLIANCE_BACKUP_GITHUB_TOKEN`, `ALLIANCE_DISPATCH_TOKEN` y el token privado de `alliance_backup_control`. Revisar **Actions → Respaldo cifrado y actividad de JOLIVIA**, `last_backup_at`, `last_status` y eventos pendientes. Un workflow fallido requiere atención; no interpretar una copia antigua como protección actual.

## Restauración

1. Descargar el archivo señalado por `latest.json` del repositorio privado y disponer de la clave privada. Las partes anteriores de una copia incremental pueden estar en la misma carpeta o descargarse automáticamente del repositorio privado usando una autorización GitHub disponible.
2. Crear un esquema vacío. El comando verifica que la identidad conectada coincida exactamente y se niega a restaurar sobre tablas de la aplicación existentes. No elimina datos para abrir espacio.
3. Configurar privadamente `ORACLE_USER`, `ORACLE_PASSWORD_BASE64`, `ORACLE_SQL_ROOT` y `BACKUP_ENCRYPTION_KEY_BASE64`. El usuario debe poder crear tablas, paquetes, funciones y desencadenadores; el ensayo aislado también requiere ejecución de `DBMS_CRYPTO`, `DBMS_FLASHBACK` y `DBMS_CLOUD`.
4. Ejecutar `npm run backups:restore -- --archive RUTA --into-empty-schema NOMBRE`. Se verifica la cadena cifrada, se crean tablas en orden de dependencias, se insertan filas y se comparan cantidades y hashes. Después se restaura y recompila el código. Se revocan las sesiones incluidas en la copia y se eliminan desafíos de acceso anteriores.
5. Publicar los módulos ORDS con `database/ords/publish.sql`, ejecutar `npm run backups:install` y configurar el remitente privado de respaldo antes de abrir el servicio. Verificar autenticación, permisos, inventario, costeo y una nueva copia externa.

`npm run db:rebuild -- --initialize-empty` reconstruye la estructura desde el repositorio para una instalación nueva sin datos. No reemplaza una restauración: `scripts/recover-browser-backup.ts` se utilizó una sola vez para recuperar la evidencia privada del navegador.

La prueba real del 11 de diciembre restauró 44 tablas y 2.023 filas en un usuario temporal independiente, verificó los hashes de los datos, compiló los paquetes y confirmó las cuatro cuentas activas. El esquema temporal se retiró sin cambiar ventas ni inventario productivos.

Referencias: [límites y condiciones de Always Free](https://docs.oracle.com/en-us/iaas/autonomous-database-serverless/doc/autonomous-always-free.html), [suspensión de schedules públicos de GitHub por inactividad](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
