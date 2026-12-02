# Olivia: asistente de los paneles administrativos

Disponible en `admin.html` de Cafetería, Coctelería y GCOBARF, después de iniciar sesión. No se carga en mesero, cliente, pedidos públicos ni sucursales adicionales. La conversación se mantiene en memoria de la página y se limpia al cerrar sesión o iniciar una nueva; no se guarda en el almacenamiento del navegador.

La interfaz ofrece preguntas sugeridas por negocio, historial conversacional, explicaciones claras y botones para abrir apartados existentes y permitidos. Se adapta a escritorio, tabletas y móviles; admite teclado, Escape y movimiento reducido. Las respuestas se insertan como texto seguro. El asistente orienta: no crea pedidos, modifica inventario ni confirma pagos.

La base de consulta combina `operational/assistant-knowledge.json`, los perfiles de `operational/assistant-sections.json` y los manuales operativos seleccionados por `scripts/assistant-knowledge.ts`. Cada pregunta recibe todas las guías del negocio autenticado: las trece secciones de Cafetería/Coctelería y las aplicables de GCOBARF, con sus procesos propios. Se añaden hasta tres manuales priorizando la última pregunta y su tema; no se limita el conocimiento a la pantalla abierta. Las guías no constituyen un ajuste de pesos del modelo.

`ALLIANCE_ASSISTANT_CONTEXT` añade una consulta actual del backend según el tema y los permisos: hasta 40 insumos, cinco recetas con doce líneas cada una, veinte compras o movimientos recientes y conteos operativos. Los jefes con permiso de ventas reciben un resumen del mes actual o del intervalo ISO solicitado. Los ejemplos de costo usan la misma merma y consumo del sistema. Solo los jefes reciben costos, porcentajes y cifras financieras; los trabajadores reciben cantidades sin esos valores. El servidor consulta los datos del negocio autorizado, sin aceptar capturas del navegador como fuente verificada. No se envían teléfonos, direcciones, contraseñas, sesiones ni fichas completas de clientes al proveedor. Al cambiar los permisos se limpia el contexto conversacional de la página.

Las guías vigentes explican compras que abastecen la macro, retiro de insumos vinculados, cierre de caja, plan mensual en Estadísticas, entregado independiente de pagado, producción de GCoBarF y merma inversa de empaques. En estos últimos, 100 unidades previstas y 110 utilizadas a $500 cuestan $55.000 y consumen 110. Los ejemplos solo se presentan como reales si sus cifras aparecen en el contexto verificado; los demás deben identificarse como hipotéticos. Las listas limitadas no prueban la ausencia de otros registros.

Para actualizar guías y consulta operativa conservando modelo, clave y cuota: `node --import tsx scripts/update-assistant-context.ts --apply`. La prueba `scripts/test-assistant-context-live.ts` comprueba cantidades, costos del jefe, redacción del trabajador y aislamiento de negocio con datos temporales que se revierten.

La interfaz usa tipografía de sistema, material grafito, controles compactos y mensajes limpios. **Explorar secciones** refleja los enlaces visibles del menú del usuario, incluidos los que se habilitan después de cargar la sesión. Los nombres de los accesos se leen del menú real. La paleta y el modo noche de la plataforma permanecen independientes del estilo del chat.

## Configuración

Guardar `OPENROUTER_API_KEY` y, opcionalmente, `OPENROUTER_MODEL` en el `.env` privado. El modelo predeterminado es `nvidia/nemotron-3.5-super-vl:free`. Solo se admiten variantes `:free` disponibles con todos los precios de catálogo en cero, salida estructurada y razonamiento opcional. La clave nunca se copia al frontend, al instalador SQL ni al repositorio.

```sh
npm run assistant:configure
npm run assistant:configure -- --apply
```

El primer comando muestra el alcance. `--apply` valida la clave y el modelo, comprueba que la API publicada corresponda al origen revisado, respalda su cuerpo en `.tools/assistant-backup/`, instala el paquete y actualiza únicamente su ruta y configuración. Restaura el cuerpo anterior si la API no compila. Repetirlo actualiza también los manuales. La tabla privada `alliance_ai_settings` no debe habilitarse mediante auto-REST ni otorgarse a usuarios públicos. `npm run ords:package` incluye el paquete en el instalador general, sin incluir la clave ni habilitar una configuración nueva sin ella.

La ruta privada `/assistant/chat` usa el transporte RPC existente y valida sesión, negocio, sucursal y roles; rechaza Mesero. El servidor comprueba también el permiso de cada enlace solicitado y devuelve el ámbito de negocio de la respuesta. El navegador rechaza respuestas cuyo ámbito no coincide con su negocio. Los botones vuelven a comprobar acceso y existencia al usarse. Cada petición construye su contexto local desde la sucursal autenticada: no existe una conversación global compartida entre negocios. Cada pestaña mantiene su propio historial en memoria y las llamadas simultáneas conservan contextos independientes.

Se mantienen los límites de abuso de 35 solicitudes por usuario y negocio y 120 globales cada 15 minutos. El contador diario local permite hasta **50 intentos compartidos entre los tres negocios**, por día UTC (se renueva a las 19:00 de Colombia). No son 50 por negocio ni por usuario. Las reservas diarias se registran inmediatamente antes de llamar al proveedor, también cuando este falla; solo se conserva fecha y contador. No se almacenan preguntas ni respuestas en esas tablas. OpenRouter aplica además su propio límite, actualmente 20 solicitudes/minuto y 50/día para esta cuenta. El uso de la misma cuenta en otras aplicaciones también consume esa cuota y puede agotar el proveedor antes que el contador local. Los límites y la disponibilidad del proveedor pueden cambiar; consultar `GET /api/v1/key` permite conocer su contador diario real. Referencia: https://openrouter.ai/docs/api/reference/limits.

**Modo exclusivamente gratuito:** el servidor bloquea modelos sin `:free`, incluso si se cambia su configuración privada, y cada solicitud exige `provider.max_price` igual a cero para entrada, salida, solicitud e imagen. No se envían herramientas, plugins ni una lista de modelos de respaldo. No hay cambio automático a modelos de pago, aunque se añada saldo a la cuenta. Si el modelo desaparece, cambia de precio o agota su cuota, el asistente se detiene con un error recuperable. No hay reintentos automáticos: Reintentar consume un nuevo intento solo cuando el usuario lo pulsa. El suministro gratuito y su disponibilidad dependen de OpenRouter; este bloqueo evita sustituirlos por un servicio de pago. Referencias: https://openrouter.ai/docs/guides/routing/model-variants/free y https://openrouter.ai/docs/guides/routing/provider-selection#max-price.

**Nueva conversación** borra mensajes, borrador e historial en memoria y elimina los mensajes de la pantalla. La siguiente consulta envía únicamente su nueva pregunta, además de la guía del negocio. También descarta respuestas tardías del hilo borrado. Esto reduce el contexto futuro, sin desentrenar al asistente ni recuperar solicitudes/tokens ya procesados. No elimina registros que un proveedor externo pudiera conservar. Cerrar la ventana del chat conserva el hilo hasta que se use Nueva conversación, se cierre sesión o se recargue la página.

## Verificación

```sh
npm run build
npm test
npx playwright test tests/browser/assistant.spec.ts
npm run assistant:test:live
```

Las pruebas de navegador usan respuestas controladas para comprobar las trece secciones, continuidad, navegación, rechazo de otro ámbito, tres conversaciones simultáneas, errores, texto seguro, sesiones y tamaños desde 320 px. La prueba real usa una sesión temporal de un propietario autorizado, llama OpenRouter y elimina esa sesión al terminar; no cambia contraseñas, permisos ni registros operativos. Consume cuota del proveedor. `-- --parallel` comprueba consultas simultáneas a los tres negocios; `-- --gcobarf` limita la comprobación a GCOBARF.
