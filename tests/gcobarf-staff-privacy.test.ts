import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
function view(role='WORKER',owner=false){const context={is_owner:owner,roles:{loc:[role]},permissions:{loc:['inventory.write','products.write','administration.manage']}};const sandbox:any={structuredClone,BRANCH_CONFIG:{slug:'gcobarf'},OracleDb:{identity:()=>({context,location:'loc'}),isDemo:false},addEventListener:()=>{}};sandbox.window=sandbox;runInNewContext(readFileSync('operational/gcobarf-staff.js','utf8'),sandbox);return sandbox.GcoStaff;}
describe('Confidencialidad de GCOBARF',()=>{
 it.each(['WORKER','ADMIN','WAITER'])('mantiene limitada la vista de %s aunque tenga permisos de escritura',role=>expect(view(role).restricted()).toBe(true));
 it.each(['BOSS','OWNER'])('conserva completa la vista del %s',role=>expect(view(role).restricted()).toBe(false));
 it('reconoce al propietario general',()=>expect(view('ADMIN',true).restricted()).toBe(false));
 it('el respaldo del personal conserva cantidades y facturas sin costos privados',()=>{const source={model:{ingredients:[{id:'i',name:'Pollo',quantity:1000,unit:'g',unitCost:21.37}],recipes:[{overheadCost:123}],purchases:[{kind:'simple',invoiceNumber:'FV-1042',createdAt:'2026-12-01T10:00:00Z',quantity:100,total:2137,unitPrice:21.37,stockReceipt:{total:2137}}]},inventory:[{stock:8,costPrice:1234,finalProductionCost:1500,salePrice:5000}]};const result=view().redact(source);expect(result.model.ingredients[0]).toMatchObject({quantity:1000,unit:'g',unitCost:0});expect(result.model.recipes).toEqual([]);expect(result.model.purchases[0]).toMatchObject({invoiceNumber:'FV-1042',quantity:100});expect(result.model.purchases[0]).not.toHaveProperty('total');expect(result.model.purchases[0]).not.toHaveProperty('stockReceipt');expect(result.inventory[0]).toEqual({stock:8,costPrice:0,salePrice:5000});expect(source.model.ingredients[0].unitCost).toBe(21.37);});
});
