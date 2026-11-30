import { readFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const all = 'cafeteria,cocteleria,gcobarf', jespresso = 'cafeteria,cocteleria';
const manualSections:Record<string,string>={
 'appearance.md':'brand,users','materials-macro.md':'inventory,materials,costing','material-accounting.md':'materials,inventory,movements',
 'jespresso-costing.md':'costing','merma-y-progreso-meseros.md':'costing,income','product-costing.md':'costing',
 'gcobarf-entregas-y-costos.md':'dashboard,customers,costing','gcobarf-pedidos-en-linea.md':'dashboard,customers',
 'crm-clientes.md':'customers','consumos-y-acuerdos-2026-10-22.md':'accounts,customers','compras-equipo-creditos-2026-10-22.md':'supplies,users,customers',
 'sales-statistics.md':'income','impresion-80mm.md':'accounts,dashboard,income','orders.md':'dashboard,accounts',
 'offline.md':'dashboard','usuarios-independientes-y-recreacion.md':'users','tips-and-client-access.md':'tips,customers',
 'costing-menu-refinements.md':'inventory,materials,costing','cartera-y-comandas.md':'accounts,customers','compras-moviles-y-meseros.md':'supplies'
};
// Curated operational manuals, rather than implementation files or private business records.
export const assistantManuals: Array<[string,string,string[]]> = [
 ['appearance.md',all,['modo noche','modo dia','modo oscuro','apariencia','glass','cristal','contraste','tema nocturno','color del negocio']],
 ['materials-macro.md',all,['insumo','inventario','capacidad','existencia','receta','preparar','vincular','devolucion']],
 ['material-accounting.md',all,['costo promedio','valor de insumos','compra','entrada','cantidad','valoracion','estadistica de insumos']],
 ['jespresso-costing.md',jespresso,['receta','porcion','factor de venta','recuperacion','gerencial','iva','imprevisto','plantilla','biblioteca','costo']],
 ['merma-y-progreso-meseros.md',jespresso,['merma','peso inicial','peso final','rendimiento','progreso','mesero','estrella']],
 ['product-costing.md','gcobarf',['produccion','hoja','costo','gasto','fecha','producto','margen','merma']],
 ['gcobarf-entregas-y-costos.md','gcobarf',['entrega','calendario','programacion','produccion','costo','reserva','pago','pedido']],
 ['gcobarf-pedidos-en-linea.md','gcobarf',['tienda','en linea','cliente','pedido','programacion','domicilio','recogida']],
 ['crm-clientes.md',jespresso,['crm','cliente','cumpleano','visita','fidelizacion','telefono','registro']],
 ['consumos-y-acuerdos-2026-10-22.md',all,['consumo','cartera','acuerdo','credito','abono','saldo','frecuencia','vencimiento']],
 ['compras-equipo-creditos-2026-10-22.md',all,['proveedor','compra','rol','permiso','jefe','trabajador','usuario','credito']],
 ['sales-statistics.md',all,['estadistica','rentabilidad','ganancia','horario','mes','venta neta','descuento','ticket','grafico']],
 ['impresion-80mm.md',jespresso,['imprimir','impresion','comanda','prefactura','precuenta','recibo','comprobante','papel','80 mm']],
 ['orders.md',all,['comanda','pedido','aceptar','rechazar','preparacion','entregado','duplicado']],
 ['offline.md',all,['sin conexion','sin internet','offline','sincroniz','pendiente','conflicto']],
 ['usuarios-independientes-y-recreacion.md',all,['usuario','eliminar','recrear','sesion','credencial','cuenta','acceso']],
 ['tips-and-client-access.md',jespresso,['propina','reparto','mesero','qr','cliente','acceso']],
 ['costing-menu-refinements.md',jespresso,['menu digital','foto','producto','insumo','aliñado','alinado','crudo','merma']],
 ['cartera-y-comandas.md',all,['cartera','credito','abono','cobro','consumo','cuenta','comanda']],
 ['compras-moviles-y-meseros.md',all,['compra','proveedor','telefono','whatsapp','mesero','movil']]
];
export async function buildAssistantKnowledge() {
 const knowledge = JSON.parse(await readFile(new URL('operational/assistant-knowledge.json',root),'utf8'));
 const manifest=JSON.parse(await readFile(new URL('operational/assistant-sections.json',root),'utf8'));
 for(const branch of all.split(',')){
  const profile=manifest.businesses[branch],sections:Record<string,unknown>={};
  if(!profile||new Set(profile.sections).size!==profile.sections.length)throw Error('Revisa el perfil de asistente de '+branch);
  for(const id of profile.sections as string[]){
   const entry={...manifest.sections[id],...profile.overrides[id]};
   if(!entry.label||!entry.guide||!Array.isArray(entry.keywords))throw Error('Falta la guía de '+branch+'/'+id);
   entry.keywords=entry.keywords.map((word:string)=>word.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
   sections[id]=entry;
  }
  Object.assign(knowledge.businesses[branch],{type:profile.type,rules:profile.rules,sections});
 }
 knowledge.rules += ' Estás exclusivamente en el panel administrativo del negocio autenticado. La GUÍA DEL NEGOCIO ACTIVO cubre todas sus secciones, aunque el usuario esté en otra: nunca te limites a la pantalla abierta. Usa sus instrucciones y reglas específicas antes que manuales históricos; no importes funciones de otros negocios. Prioriza la última pregunta y usa el hilo solo para aclarar referencias. Explica qué hace la sección, los pasos esenciales y qué comprobar antes de confirmar, con ejemplos sencillos cuando ayuden. Las guías describen funciones y no conceden permisos: solo puedes ofrecer botones de SECCIONES PERMITIDAS. Si falta acceso, explica el propósito y pide al jefe revisar permisos sin dar atajos. Identifica al negocio por su nombre verificado, sin pedirlo de nuevo; si solicitan datos de otro negocio, explica que deben abrir su propio panel. No menciones archivos, código ni infraestructura. El chat solo orienta; no modifica registros. No inventes cifras privadas, características o controles no documentados.';
 knowledge.documents = await Promise.all(assistantManuals.map(async ([file,branches,keywords])=>{
  let content = await readFile(new URL('docs/'+file,root),'utf8');
  // Keep user-facing behavior; stop before deployment or verification instructions.
  content = content.split(/^## (?:Verificaci[oó]n|Validaci[oó]n|Instalaci[oó]n|Mantenimiento|Actualizar instalaciones|Servidor|C[oó]digo|Archivos|Comprobaciones|Pruebas|Seguridad y API|API y|Actualizar el backend|Estado de)/mi)[0];
  content = content.replace(/```[\s\S]*?```/g,'').replace(/`([^`]+)`/g,'$1');
  return {title:content.split('\n')[0].replace(/^#+\s*/,''),branches,sections:manualSections[file]||'',keywords,content:content.slice(0,10000)};
 }));
 knowledge.documents.push(
  {title:'Insumos crudos y aliñados: flujo vigente',branches:jespresso,keywords:['alinad','crudo','preparado','traslado','macro','capacidad','faltante'],content:'En Cafetería y Coctelería la Macro de Insumos recibe el material comprado. Insumos aliñados contiene lo preparado para usar en recetas. Abre Macro de Insumos y el acceso Insumos aliñados. Traer desde la macro permite seleccionar un insumo, mover una cantidad o todo el saldo; Confirmar traslado descuenta del origen y suma al destino sin duplicar existencias, conservando su costo. Devolver permite regresar solo lo disponible. Las recetas, costos y preparaciones disponibles usan las existencias aliñadas. Un insumo puede existir en la macro cruda y aun faltar para la receta si no está trasladado a aliñados. Ante Faltan insumos aliñados para preparación, lleva las cantidades necesarias a Insumos aliñados y revisa el costo por presentación. No des por hecho que el traslado físico ya se realizó: el equipo debe verificarlo. No se puede devolver o retirar material comprometido si deja reservas sin respaldo. GCOBARF mantiene su flujo propio de hoja de producción y no utiliza esta separación.'},
  {title:'Avisos del negocio y enviar desperdicios',branches:all,keywords:['aviso','alerta','notificacion','campana','desperdicio','sobrante','enviar insumo','recibir','transferencia entre negocios'],content:'La campana de avisos del negocio es para jefes autorizados y su alcance es la sucursal actual. Informa insumos bajos o agotados y eventos habilitados, como ingresos del personal o sobrantes recibidos. Las notificaciones del navegador se activan desde una acción del jefe y dependen del permiso del dispositivo; no aparecen en el mesero ni se comparten los avisos privados entre negocios. Desde la campana, Enviar desperdicios abre el formulario para declarar un sobrante: nombre, cantidad, unidad, costo total opcional, negocio destinatario, jefe receptor y nota. Este envío NO descuenta las existencias del emisor. El jefe receptor revisa y pulsa Aceptar en mi macro o Rechazar. Solo al aceptar se agrega el insumo a la macro del receptor; un costo omitido se recibe sin costo, no se inventa. Repetir la confirmación no lo agrega dos veces. El historial muestra envíos, estados, responsables y últimos siete días con paginación. Si no hay destino con jefe habilitado, no hay a quién enviarlo. Para abrir la campana usa su botón visible en el panel; no inventes una sección lateral con ese nombre.'},
  {title:'Navegación, respaldos, documentos y permisos',branches:all,keywords:['exportar','excel','pdf','respaldo','historial','instalar','pwa','permiso','usuario','marca','qr','buscar','seccion'],content:'El menú lateral contiene los apartados permitidos para el usuario actual; en móvil se abre con el control del panel. No encontrar un apartado puede deberse al rol o a que está suspendido para ese negocio. No eludas sus permisos; solicita al jefe revisar el acceso. Usuarios ofrece perfil y accesos según autorización; los roles son Jefe, Administrador, Trabajador y Mesero y no son intercambiables. Un trabajador con permiso Usuarios solo delega lo que tiene y no obtiene autoridad para asignar jefes o cambiar ventas cerradas. Marca personaliza la identidad. En Jespresso Mesas y QR administra mesas y códigos; no es el Menú Digital. Las exportaciones de Excel/PDF y respaldos se usan desde el módulo que muestra ese botón y respetan sus filtros; generar un archivo no implica registrar una venta, cobrar ni borrar datos. Historial conserva fichas y movimientos previos, mientras un borrador aún no confirmado no representa una operación finalizada. La instalación PWA, si el navegador la ofrece, permite abrir el sistema como aplicación; no elimina la necesidad de internet para el asistente. Si no puedes confirmar que un botón existe en la vista del usuario, orienta a la sección sin inventar el nombre de un botón.'}
 );
 for(const doc of knowledge.documents){if(!doc.sections)doc.sections=doc.title.startsWith('Insumos crudos')?'materials,costing':doc.title.startsWith('Avisos del negocio')?'dashboard,materials':'users,brand,menu';}
 return knowledge;
}
