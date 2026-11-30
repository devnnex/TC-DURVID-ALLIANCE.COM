# Apariencia de los negocios

Los administradores y meseros de Cafetería, Coctelería, GCOBARF y las sucursales adicionales tienen un control **Modo noche**. En administración está junto al usuario conectado; en mesero, en su barra de acciones. El botón indica si está activado y admite teclado.

La preferencia se conserva por negocio en este dispositivo y se comparte entre sus pestañas y sus vistas de administración y mesero. Sin una elección guardada se sigue la apariencia del sistema operativo. Cambiar de modo no modifica la marca ni guarda cambios en Oracle.

El modo noche toma el color configurado por el negocio y prepara un acento legible sobre superficies oscuras. Conserva los colores semánticos de solicitudes, avisos, estados y errores. Las fotografías y los QR no se invierten. Formularios, etiquetas, buscadores, opciones, tablas, diálogos y Usuarios usan la misma paleta. La impresión y los documentos exportados conservan su presentación propia.

Olivia mantiene una superficie de cristal oscuro en ambos modos: desenfoque de fondo, reflejo del borde, superficies traslúcidas y acento del negocio. Tiene alternativa opaca si el navegador no admite desenfoque o solicita reducir transparencias. Las animaciones respetan movimiento reducido. Continúa disponible exclusivamente en los tres paneles administrativos autorizados.

## Mantenimiento

`operational/appearance.js` aplica la preferencia antes de mostrar la página. `night-palette.css` define superficies y colores; `night-overrides.css` ajusta controles y estados semánticos. `scripts/build-night-theme.ts` genera `night.css` y `team-night.css` desde las hojas de los componentes para mantener sincronizada la apariencia de todos los módulos, incluido Usuarios dentro de su Shadow DOM.

```sh
npm run theme:build
npm run build
npx playwright test tests/browser/appearance.spec.ts tests/browser/assistant.spec.ts
```

La generación forma parte de la compilación normal. Los estilos nocturnos se limitan a pantalla y solo actúan con el modo oscuro activo. Las pruebas recorren los módulos administrativos, el catálogo y la comanda del mesero, una receta completa, tamaños desde 320 px, campos y placeholders, preferencia por negocio y entre pestañas, impresión y el cristal del asistente. El contraste se calcula sobre los colores compuestos de las superficies; las capturas complementan la revisión de transparencias y gradientes.
