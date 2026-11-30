# Olivia: asistente de los paneles administrativos

Disponible en `admin.html` de Cafetería, Coctelería y GCOBARF, después de iniciar sesión. No se carga en mesero, cliente, pedidos públicos ni sucursales adicionales. La conversación se mantiene en memoria de la página y se limpia al cerrar sesión o iniciar una nueva; no se guarda en el almacenamiento del navegador.

La interfaz ofrece preguntas sugeridas por negocio, historial conversacional, explicaciones claras y botones para abrir apartados existentes y permitidos. Se adapta a escritorio, tabletas y móviles; admite teclado, Escape y movimiento reducido. Las respuestas se insertan como texto seguro. El asistente orienta: no crea pedidos, modifica inventario ni confirma pagos.

La base de consulta combina `operational/assistant-knowledge.json`, los perfiles de `operational/assistant-sections.json` y los manuales operativos seleccionados por `scripts/assistant-knowledge.ts`. Cada pregunta recibe todas las guías del negocio autenticado: las trece secciones de Cafetería/Coctelería y las aplicables de GCOBARF, con sus procesos propios. Se añaden hasta tres manuales priorizando la última pregunta y su tema; no se limita el conocimiento a la pantalla abierta. Las guías no constituyen un ajuste de pesos del modelo. La consulta al catálogo solo envía nombre, precio público, descripción y disponibilidad de hasta 100 productos de esa sucursal. No se envían clientes, teléfonos, ventas, saldos, costos privados ni credenciales de sesión a OpenRouter.

La interfaz usa tipografía de sistema, material grafito, controles compactos y mensajes limpios. **Explorar secciones** refleja los enlaces visibles del menú del usuario, incluidos los que se habilitan después de cargar la sesión. Los nombres de los accesos se leen del menú real. La paleta y el modo noche de la plataforma permanecen independientes del estilo del chat.

## Configuración

Guardar `OPENROUTER_API_KEY` y, opcionalmente, `OPENROUTER_MODEL` en el `.env` privado. El modelo principal predeterminado es `openai/gpt-4.1`. La clave nunca se copia al frontend, al instalador SQL ni al repositorio.

```sh
npm run assistant:configure
npm run assistant:configure -- --apply
```

El primer comando muestra el alcance. `--apply` valida la clave y el modelo, comprueba que la API publicada corresponda al origen revisado, respalda su cuerpo en `.tools/assistant-backup/`, instala el paquete y actualiza únicamente su ruta y configuración. Restaura el cuerpo anterior si la API no compila. Repetirlo actualiza también los manuales. La tabla privada `alliance_ai_settings` no debe habilitarse mediante auto-REST ni otorgarse a usuarios públicos. `npm run ords:package` incluye el paquete en el instalador general, sin incluir la clave ni habilitar una configuración nueva sin ella.

La ruta privada `/assistant/chat` usa el transporte RPC existente y valida sesión, negocio, sucursal y roles; rechaza Mesero. El servidor comprueba también el permiso de cada enlace solicitado y devuelve el ámbito de negocio de la respuesta. El navegador rechaza respuestas cuyo ámbito no coincide con su negocio. Los botones vuelven a comprobar acceso y existencia al usarse. Cada petición construye su contexto local desde la sucursal autenticada: no existe una conversación global compartida entre negocios. Cada pestaña mantiene su propio historial en memoria y las llamadas simultáneas conservan contextos independientes.

Se permiten 35 solicitudes por usuario y negocio y 120 globales cada 15 minutos, y hasta 400 solicitudes diarias globales según Bogotá. Las reservas diarias se registran antes de llamar al proveedor, también cuando este falla; solo se conserva fecha y contador. No se almacenan preguntas ni respuestas en esas tablas.

Cuando OpenRouter rechaza el modelo principal por falta de crédito, se usa un respaldo gratuito concreto, `nvidia/nemotron-3.5-super-vl:free`, con salida estructurada y razonamiento opcional desactivado para que el presupuesto corresponda a la respuesta. `OPENROUTER_FALLBACK_MODEL` permite configurar otro gratuito compatible. Una respuesta incompleta o un fallo temporal del respaldo se reintenta una sola vez; autenticación y cuota no se reintentan. Su disponibilidad y cuota dependen de OpenRouter. Si se agota, se muestra un error recuperable. Recargar saldo restablece el modelo principal sin cambiar el sitio.

## Verificación

```sh
npm run build
npm test
npx playwright test tests/browser/assistant.spec.ts
npm run assistant:test:live
```

Las pruebas de navegador usan respuestas controladas para comprobar las trece secciones, continuidad, navegación, rechazo de otro ámbito, tres conversaciones simultáneas, errores, texto seguro, sesiones y tamaños desde 320 px. La prueba real usa una sesión temporal de un propietario autorizado, llama OpenRouter y elimina esa sesión al terminar; no cambia contraseñas, permisos ni registros operativos. Consume cuota del proveedor. `-- --parallel` comprueba consultas simultáneas a los tres negocios; `-- --gcobarf` limita la comprobación a GCOBARF.
