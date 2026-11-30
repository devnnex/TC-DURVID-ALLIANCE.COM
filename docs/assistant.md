# Olivia: asistente de los paneles administrativos

Disponible en `admin.html` de Cafetería, Coctelería y GCOBARF, después de iniciar sesión. No se carga en mesero, cliente, pedidos públicos ni sucursales adicionales. La conversación se mantiene en memoria de la página y se limpia al cerrar sesión o iniciar una nueva; no se guarda en el almacenamiento del navegador.

La interfaz ofrece preguntas sugeridas por negocio, historial conversacional, explicaciones claras y botones para abrir apartados existentes y permitidos. Se adapta a escritorio, tabletas y móviles; admite teclado, Escape y movimiento reducido. Las respuestas se insertan como texto seguro. El asistente orienta: no crea pedidos, modifica inventario ni confirma pagos.

La base de consulta combina `operational/assistant-knowledge.json`, los manuales operativos seleccionados por `scripts/assistant-knowledge.ts` y tres guías actuales sobre insumos aliñados, avisos y navegación. Oracle selecciona hasta tres manuales relevantes por conversación y negocio. Las guías específicas explican los distintos procesos de Jespresso y GCOBARF; no constituyen un ajuste de pesos del modelo. La consulta al catálogo solo envía nombre, precio público, descripción y disponibilidad de hasta 100 productos de esa sucursal. No se envían clientes, teléfonos, ventas, saldos, costos privados ni credenciales de sesión a OpenRouter.

## Configuración

Guardar `OPENROUTER_API_KEY` y, opcionalmente, `OPENROUTER_MODEL` en el `.env` privado. El modelo principal predeterminado es `openai/gpt-4.1`. La clave nunca se copia al frontend, al instalador SQL ni al repositorio.

```sh
npm run assistant:configure
npm run assistant:configure -- --apply
```

El primer comando muestra el alcance. `--apply` valida la clave y el modelo, comprueba que la API publicada corresponda al origen revisado, respalda su cuerpo en `.tools/assistant-backup/`, instala el paquete y actualiza únicamente su ruta y configuración. Restaura el cuerpo anterior si la API no compila. Repetirlo actualiza también los manuales. La tabla privada `alliance_ai_settings` no debe habilitarse mediante auto-REST ni otorgarse a usuarios públicos. `npm run ords:package` incluye el paquete en el instalador general, sin incluir la clave ni habilitar una configuración nueva sin ella.

La ruta privada `/assistant/chat` usa el transporte RPC existente y valida sesión, negocio, sucursal y roles; rechaza Mesero. Limita el contenido, los turnos y las secciones aceptadas. Los botones vuelven a comprobar los permisos y la existencia del enlace al usarse.

Se permiten 35 solicitudes por usuario y 120 globales cada 15 minutos, y hasta 400 solicitudes diarias globales según Bogotá. Las reservas diarias se registran antes de llamar al proveedor, también cuando este falla; solo se conserva fecha y contador. No se almacenan preguntas ni respuestas en esas tablas.

Cuando OpenRouter rechaza el modelo principal por falta de crédito, se intenta una vez `openrouter/free`, exigiendo soporte de los parámetros de salida estructurada. Su disponibilidad, calidad y cuota dependen de OpenRouter. Si se agota, se muestra un error recuperable: no se fabrican respuestas ni se simula éxito. Recargar saldo en OpenRouter restablece el uso del modelo principal sin cambiar el sitio.

## Verificación

```sh
npm run build
npm test
npx playwright test tests/browser/assistant.spec.ts
npm run assistant:test:live
```

Las pruebas de navegador usan respuestas controladas para comprobar contexto, continuidad, navegación, errores, reintentos, texto seguro, sesiones y tamaños desde 320 px. La prueba real utiliza una sesión temporal de un propietario ya autorizado, llama OpenRouter en los tres negocios y elimina esa sesión al terminar; no cambia contraseñas, permisos ni registros operativos. Consume la cuota del proveedor. Puede limitarse a GCOBARF con `-- --gcobarf`.
