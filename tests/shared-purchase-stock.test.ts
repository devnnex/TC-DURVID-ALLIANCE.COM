import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';

const source=readFileSync('operational/operations-engine.js','utf8');
const units=[{id:'g',dimension:'MASS',factor:1},{id:'kg',dimension:'MASS',factor:1000},{id:'u',dimension:'COUNT',factor:1}];
const boss={id:'boss',role:'boss',full_name:'Jefe'};
describe.each(['gcobarf','cafeteria','cocteleria'])('Recepción de compras en %s',slug=>{
  const ctx:any={structuredClone,BRANCH_CONFIG:{slug}};runInNewContext(source,ctx);
  const E=ctx.AllianceOperationsEngine;let serial=0;
  const purchase={id:'first',name:'Café',invoiceNumber:'FV-1042',quantity:1000,unit:'g',total:10000};
  const apply=(state:any,command:string,payload:any,actor=boss)=>E.apply(state,{id:'job-'+ ++serial,command,payload},actor,units,'2026-12-01T14:00:00Z');
  it('combina insumos existentes por nombre y dimensión con costo promedio y recepción exacta',()=>{
    let s=E.empty();s.ingredients=[{id:'raw',name:'CAFÉ',unit:'kg',quantity:1,unitCost:20000,revision:1,stage:'raw'}];
    s=apply(s,'purchase_record',purchase);
    expect(s.ingredients).toHaveLength(1);expect(s.ingredients[0]).toMatchObject({quantity:2,unitCost:15000});
    expect(s.purchases[0]).toMatchObject({createdAt:'2026-12-01T14:00:00Z',invoiceNumber:'FV-1042',stockReceipt:{ingredientId:'raw',quantity:1,unit:'kg',total:10000}});
    if(slug!=='gcobarf')expect(s.materialLedger[0]).toMatchObject({estimated:false,totalCost:10000,unitCost:10000,costBefore:20000,costAfter:15000});
    s=apply(s,'purchase_update',{...purchase,revision:1,quantity:2000,total:20000});
    expect(s.ingredients[0].quantity).toBe(3);
    s=apply(s,'purchase_delete',{id:'first',revision:2});
    expect(s.ingredients[0]).toMatchObject({quantity:1,unitCost:20000});expect(s.purchases).toHaveLength(0);
  });
  it('conserva retirados al corregir la factura o revertir una recepción no consumida',()=>{
    let s=apply(E.empty(),'purchase_record',purchase);s.ingredients[0].archived=true;
    const retired=s.ingredients[0].id;
    s=apply(s,'purchase_update',{...purchase,revision:1,invoiceNumber:'FV-CORREGIDA'});
    expect(s.ingredients[0]).toMatchObject({archived:true,quantity:1000,revision:2});
    expect(()=>apply(s,'purchase_update',{...purchase,revision:2,quantity:2000,total:20000})).toThrow(/retirado/);
    s=apply(s,'purchase_delete',{id:'first',revision:2});
    expect(s.ingredients[0]).toMatchObject({id:retired,archived:true,quantity:0});
    s=apply(s,'purchase_record',{...purchase,id:'second'});
    expect(s.ingredients).toHaveLength(2);expect(s.ingredients[0].archived).toBe(true);expect(s.ingredients[1].archived).not.toBe(true);
  });
  it('protege recepciones ya consumidas y rechaza cantidades ambiguas para compras nuevas',()=>{
    let s=apply(E.empty(),'purchase_record',purchase);s.ingredients[0].quantity=500;
    expect(()=>apply(s,'purchase_delete',{id:'first',revision:1})).toThrow(/utilizada/);
    expect(()=>apply(E.empty(),'purchase_record',{id:'text',name:'Café',invoiceNumber:'FV-TEXT',quantityText:'una caja',total:1000})).toThrow(/numérica/);
  });
  it('editar un gasto histórico no recibe inventario retrospectivamente',()=>{
    const s=E.empty();s.purchases=[{...purchase,kind:'simple',revision:1,quantityText:'1 caja'}];
    const next=apply(s,'purchase_update',{id:'first',name:'Café',invoiceNumber:'FV-HISTORICA',revision:1,quantityText:'2 cajas',total:20000});
    expect(next.ingredients).toHaveLength(0);expect(next.purchases[0]).not.toHaveProperty('stockReceipt');
    expect(next.purchases[0]).toMatchObject({quantityText:'2 cajas',total:20000});
  });
  it('permite registrar compras al trabajador y reserva correcciones al jefe',()=>{
    const actor={id:'worker',role:'worker',full_name:'Trabajador'};
    const s=apply(E.empty(),'purchase_record',purchase,actor);
    expect(()=>apply(s,'purchase_update',{...purchase,revision:1},actor)).toThrow(/jefe/);
    expect(()=>apply(s,'purchase_delete',{id:'first',revision:1},actor)).toThrow(/jefe/);
  });
});
