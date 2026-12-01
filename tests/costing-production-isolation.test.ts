import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';

const ctx:any={structuredClone,BRANCH_CONFIG:{slug:'gcobarf'}};
for(const file of ['costing-engine.js','operations-engine.js','materials-engine.js','production-engine.js'])runInNewContext(readFileSync('operational/'+file,'utf8'),ctx);
const P=ctx.AllianceProduction;
function fixture(){
 const m=ctx.AllianceCosting.empty();m.ingredients=[{id:'i',stockId:'retired',name:'Auyama',unit:'g',quantity:1000,purchasePrice:10000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];
 m.recipes=[{id:'first',name:'Historica',output:10,lines:[{ingredientId:'i',quantity:1000,unit:'g'}],wastePercent:0,targetPercent:30,marginMode:'margin',pricingBasis:'production',currentPrice:10000,minutes:null,monthlyUnits:null,channelId:null}];
 const state={costing:{model:structuredClone(m)},units:[{id:'g',dimension:'MASS',factor:1}],stock:{p:{stock:10,costPrice:1000}},operations:{...ctx.AllianceOperationsEngine.empty(),productions:[{recipeId:'first',productId:'p',output:10,parts:[{ingredientId:'retired',quantity:1000,unit:'g'}]}],ingredients:[{id:'retired',archived:true,unit:'g',quantity:0,unitCost:10}]},docs:{session_items:[]}};
 return {m,state};
}
describe('Edicion del costeo aislada de los lotes historicos',()=>{
 it('renombrar o eliminar otra receta conserva las cantidades y los insumos retirados',()=>{
  const {m,state}=fixture();m.recipes.push({...m.recipes[0],id:'remove'});state.costing.model.recipes[0].name='Nombre corregido';
  expect(()=>P.sync(state,m,'first',{id:'boss'})).not.toThrow();
  expect(state.operations.productions[0].parts).toEqual([{ingredientId:'retired',quantity:1000,unit:'g'}]);expect(state.operations.ingredients[0]).toMatchObject({archived:true,quantity:0});expect(state.operations.materialMovements).toHaveLength(0);
 });
 it('actualiza costos financieros de lotes historicos sin consumir ni recuperar insumos',()=>{
  const {m,state}=fixture();state.costing.model.expenses=[{id:'extra',name:'Empaque',kind:'unit',amount:100,periodMonths:1,includedElsewhere:false,recipeId:'first'}];
  P.sync(state,m,'first',{id:'boss'});expect(state.stock.p.costPrice).toBe(1100);expect(state.operations.ingredients[0]).toMatchObject({quantity:0,archived:true});expect(state.operations.materialMovements).toHaveLength(0);
 });
 it('un cambio de cantidad sigue exigiendo insumos validos',()=>{
  const {m,state}=fixture();state.costing.model.recipes[0].lines[0].quantity=2000;
  expect(()=>P.sync(state,m,'first',{id:'boss'})).toThrow(/aliñado/);
 });
});
