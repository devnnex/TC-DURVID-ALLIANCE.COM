import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {describe,it,expect} from 'vitest';

function fixture(slug='gcobarf'){
  const ctx:any={structuredClone,crypto:{randomUUID},BRANCH_CONFIG:{slug}};
  for(const file of ['jespresso-engine.js','costing-engine.js','operations-engine.js','materials-engine.js','orders-local.js','pos-local.js'])runInNewContext(readFileSync('operational/'+file,'utf8'),ctx);
  const state:any={operations:ctx.AllianceOperationsEngine.empty(),costing:{model:ctx.AllianceCosting.empty(),revision:1},units:[{id:'g',dimension:'MASS',factor:1}],docs:{menu_items:[]},stock:{},sales:[{id:'sale'}],movements:[{id:'financial'}],receipts:{}};
  state.operations.ingredients=[{id:'raw',name:'Pollo',unit:'g',quantity:950,unitCost:12,minStock:0,revision:2}];
  state.operations.materialMovements=[{id:'move',ingredientId:'raw',delta:950,before:0,after:950,unitCost:12,at:'2026-12-01T12:00:00.000Z'}];
  state.operations.materialHistory=[{id:'old',ingredientId:'raw',name:'Pollo',action:'in',at:'2026-12-01T12:00:00.000Z'}];
  state.operations.settings.customSetting='preserved';
  const actor={id:'chief',full_name:'Jefe',role:'boss'},payload={confirmation:'ELIMINAR HISTORIAL'};
  return {ctx,state,actor,payload,clear:(p=payload,a=actor)=>ctx.AllianceMaterialsEngine.apply(state,{id:randomUUID(),command:'materials_history_clear',payload:p},a)};
}

describe('Eliminar el historial visible de insumos',()=>{
  it('conserva stock, costos, recetas, ventas y el registro contable de movimientos',()=>{
    const {state,clear}=fixture(),before=structuredClone(state);
    clear();expect(state.operations.materialHistory).toEqual([]);
    expect(state.operations.settings.materialHistoryClearedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const comparable=structuredClone(state);comparable.operations.materialHistory=before.operations.materialHistory;comparable.operations.settings=before.operations.settings;
    expect(comparable).toEqual(before);
  });
  it('exige jefe, negocio compatible y confirmación explícita antes de modificar',()=>{
    for(const slug of ['gcobarf','cafeteria','cocteleria']){
      const {state,actor,payload,clear}=fixture(slug),before=structuredClone(state);
      if(slug==='gcobarf'){
        expect(()=>clear(payload,{...actor,role:'admin'})).toThrow(/jefe/);
        expect(()=>clear({confirmation:'no'})).toThrow(/Confirma/);
        expect(()=>clear({...payload,unexpected:true} as any)).toThrow(/Confirma/);
      }else expect(()=>clear()).toThrow(/GCoBarF/);
      expect(state).toEqual(before);
    }
  });
  it('permite registrar nuevas entradas después de eliminar el historial',()=>{
    const {ctx,state,actor,clear}=fixture();clear();
    ctx.AllianceMaterialsEngine.apply(state,{id:'new',command:'materials_adjust',payload:{ingredientId:'raw',quantity:50,unit:'g',kind:'in',totalCost:600}},actor);
    expect(state.operations.ingredients[0].quantity).toBe(1000);
    expect(state.operations.materialHistory).toHaveLength(1);
    expect(state.operations.materialMovements).toHaveLength(2);
  });
});
