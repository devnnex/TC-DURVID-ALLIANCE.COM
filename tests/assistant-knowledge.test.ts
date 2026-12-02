import {describe,it,expect} from 'vitest';
import {buildAssistantKnowledge} from '../scripts/assistant-knowledge.js';
const sidebar=['dashboard','accounts','customers','tips','inventory','costing','materials','movements','income','supplies','menu','users','brand'];
describe('Conocimiento por negocio del asistente',()=>{
 it('cubre las trece secciones del menú de Cafetería y Coctelería con guía operativa',async()=>{
  const knowledge=await buildAssistantKnowledge();
  for(const branch of ['cafeteria','cocteleria']){
   const sections=knowledge.businesses[branch].sections;
   expect(Object.keys(sections)).toEqual(sidebar);
   for(const id of sidebar){expect(sections[id].label).toBeTruthy();expect(sections[id].guide.length).toBeGreaterThan(300);expect(sections[id].keywords.length).toBeGreaterThan(2);}
   expect(sections.tips.guide).toContain('tres pasos');expect(sections.supplies.guide).toContain('abastece automáticamente la macro');
  }
 });
 it('documenta empaques, compras, entregas y ejemplos con datos verificados por permiso',async()=>{
  const k=await buildAssistantKnowledge();
  for(const branch of ['cafeteria','cocteleria','gcobarf']){
   const sections=k.businesses[branch].sections;expect(sections.costing.guide).toContain('110');expect(sections.costing.guide).toContain('$55.000');expect(sections.supplies.guide).toContain('número de factura');
   for(const entry of Object.values(sections) as any[])expect(entry.exampleInputs.length).toBeGreaterThan(1);
  }
  expect(k.businesses.gcobarf.sections.dashboard.guide).toContain('Entregado');expect(k.rules).toContain('verifiedOperations');expect(k.rules).toContain('hipotético');
 });
 it('separa producción y entregas de GCOBARF del flujo de recetas y aliñados',async()=>{
  const knowledge=await buildAssistantKnowledge(),gco=knowledge.businesses.gcobarf.sections;
  expect(gco).not.toHaveProperty('accounts');expect(gco).not.toHaveProperty('menu');expect(gco).not.toHaveProperty('materials');
  expect(gco.inventory.label).toBe('Macro de insumos');expect(gco.customers.label).toBe('Clientes y cartera');
  expect(gco.dashboard.guide).toContain('calendario');expect(gco.costing.guide).toContain('Guardar hoja de producción');
  expect(gco.costing.guide).not.toBe(knowledge.businesses.cocteleria.sections.costing.guide);
  expect(gco.tips.guide).toContain('pantalla anterior');
 });
 it('conserva reglas propias y manuales etiquetados para recuperar cada sección',async()=>{
  const k=await buildAssistantKnowledge();
  for(const branch of ['cafeteria','cocteleria','gcobarf'])expect(k.businesses[branch].rules).toContain('exclusivamente');
  expect(k.documents.every((doc:{sections:string})=>typeof doc.sections==='string'&&doc.sections.length>0)).toBe(true);
  const tipDocs=k.documents.filter((d:{sections:string})=>d.sections.split(',').includes('tips'));expect(tipDocs.length).toBeGreaterThan(0);
  expect(k.rules).toContain('última pregunta');expect(k.rules).toContain('nunca te limites a la pantalla abierta');
 });
});
