import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
const ctx:any={URL,Intl,Date,atob,btoa,console,Blob,TextEncoder,Uint8Array,document:{currentScript:{src:'https://example.test/operational/sales-reports.js'},createElement:()=>({getContext:()=>({})})}};ctx.self=ctx;
runInNewContext(readFileSync('operational/vendor/jspdf.js','utf8'),ctx);
runInNewContext(readFileSync('operational/sales-statistics-engine.js','utf8'),ctx);
runInNewContext(readFileSync('operational/sales-reports.js','utf8'),ctx);
const E=ctx.AllianceSalesStatisticsEngine,R=ctx.AllianceSalesReports,range={from:'2026-01-01',to:'2026-11-14'},now=new Date('2026-11-14T22:00:00Z');
function result(missing=false){const records=Array.from({length:100},(_,i)=>({saleId:'s'+i,date:'2026-10-10T18:00:00Z',subtotal:10000,discount:1000,total:9000,cost:missing?null:1000,payments:[{method:'cash',amount:9000}],items:[{menuItemId:'p'+i,name:'Producto histórico '+i+' con una descripción extensa y detallada',quantity:1,total:10000,cost:missing?null:1000}]}));return {current:E.analyse(records,range,{now,partial:missing}),comparison:{net:null},local:true};}
const content=(doc:any)=>doc.internal.pages.flat().join('\n');
describe('Reportes profesionales del negocio',()=>{
  for(const kind of ['executive','products','cash','complete'])it(kind+': genera un PDF paginado con período, negocio y datos reales',()=>{const data=result(),before=structuredClone(data),doc=R.build({jsPDF:ctx.jspdf.jsPDF,result:data,range,business:'Jespresso Olivia',branch:'cafeteria',kind,generatedAt:now,snapshot:{model:{ingredients:[{id:'r',name:'Pollo crudo',stage:'raw',quantity:500,unitCost:10,unit:'g'},{id:'a',name:'Pollo aliñado',stage:'seasoned',quantity:100,unitCost:15,unit:'g'}]}}});expect(doc.output().startsWith('%PDF-')).toBe(true);expect(content(doc)).toContain('Jespresso Olivia');expect(content(doc)).toContain('2026-01-01');expect(content(doc)).toContain('Página');if(kind==='products'||kind==='complete'){expect(doc.getNumberOfPages()).toBeGreaterThan(3);expect(content(doc)).toContain('Producto histórico 99');}if(kind==='complete'){expect(content(doc)).toContain('Pollo aliñado');expect(content(doc)).toContain('Pollo crudo');}expect(data).toEqual(before);});
  it('incluye historial parcial, costos ausentes y cambios pendientes, sin inventar ganancia',()=>{const doc=R.build({jsPDF:ctx.jspdf.jsPDF,result:result(true),range,business:'GCOBARF',branch:'gcobarf',kind:'complete',generatedAt:now,pending:3});expect(content(doc)).toContain('Historial parcial');expect(content(doc)).toContain('No calculable');expect(content(doc)).toContain('3 cambios locales');});
  it('nombres legibles, seguros y con negocio, tipo y fechas',()=>{expect(R.filename('Coctelería / Centro','products',range)).toBe('Reporte-Productos-y-rentabilidad-Cocteleria-Centro-2026-01-01-al-2026-11-14.pdf');});
});
