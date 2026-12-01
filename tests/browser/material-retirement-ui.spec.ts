import {test,expect} from '@playwright/test';
import {backend,ready,product} from './helpers/operational-backend';

function preparedId(id:string){let hash=0;for(const c of id)hash=(hash*31+c.charCodeAt(0))%4294967296;return 'ali_'+id.slice(0,60)+'_'+hash;}
async function fixture(page:any,slug:string){
 const server=await backend(page);server.context.locations[0].slug=slug;server.state.operations.seasonedVersion=1;
 server.state.operations.ingredients=[{id:'raw-a',name:'Harina vinculada',unit:'u',stage:'raw',quantity:20,unitCost:10,minStock:0,revision:1},{id:'raw-b',name:'Azúcar',unit:'u',stage:'raw',quantity:10,unitCost:20,minStock:0,revision:1},{id:preparedId('raw-a'),sourceId:'raw-a',name:'Harina preparada',unit:'u',stage:'seasoned',quantity:8,unitCost:10,minStock:0,revision:1}];
 server.state.operations.recipes=[{id:'link',productId:product,recipeId:'recipe',name:'Producto vinculado',managed:true,mappings:[],lines:[{ingredientId:preparedId('raw-a'),quantity:2,unit:'u'}]}];
 await ready(page,'',slug);await page.locator('.admin-sidebar [href="#'+(['cocteleria','cafeteria'].includes(slug)?'materials':'inventory')+'"]').click();
 if(slug==='sucursal')await page.getByRole('button',{name:'Macro de insumos',exact:true}).click();
 return server;
}

for(const slug of ['cocteleria','cafeteria','gcobarf','sucursal'])test(slug+': el jefe elimina seleccionados aunque estén vinculados y conserva la preparación',async({page})=>{
 const server=await fixture(page,slug);
 const raw=page.locator('[data-material-card="raw-a"]');
 await expect(raw.locator('[data-material-select]')).toBeVisible();
 await expect(raw.getByRole('button',{name:'Eliminar',exact:true})).toBeEnabled();
 await raw.locator('[data-material-select]').check();
 await page.locator('[data-material-card="raw-b"] [data-material-select]').check();
 await page.getByRole('button',{name:'Eliminar seleccionados',exact:true}).click();
 await expect(page.locator('#systemMessageDialog')).toContainText('Harina vinculada');await expect(page.locator('#systemMessageDialog')).toContainText('Azúcar');
 await page.locator('#systemMessageDialog [value=cancel]').click();expect(server.state.operations.ingredients.filter((i:any)=>i.archived)).toHaveLength(0);
 await page.getByRole('button',{name:'Eliminar seleccionados',exact:true}).click();await page.locator('#systemMessageDialog [value=accept]').click();
 await expect(raw).toHaveCount(0);await expect(page.locator('[data-material-card="raw-b"]')).toHaveCount(0);
 expect(server.state.operations.ingredients.find((i:any)=>i.id===preparedId('raw-a')).quantity).toBe(8);expect(server.state.operations.ingredients.find((i:any)=>i.id===preparedId('raw-a')).archived).not.toBe(true);expect(server.state.operations.recipes).toHaveLength(1);
 expect(await page.evaluate(async id=>await (window as any).MaterialsPanel.canSelect([{menuItemId:id,quantity:1}]),product)).toBe(true);
 await page.getByRole('button',{name:'Insumos aliñados',exact:true}).click();await expect(page.locator('[data-prepared-card="'+preparedId('raw-a')+'"]')).toContainText('retirado');
 await expect(page.locator('[data-prepared-card="'+preparedId('raw-a')+'"] [data-direction=prepare]')).toBeDisabled();
});

test('seleccionar visibles conserva e informa los seleccionados ocultos por el filtro',async({page})=>{
 await fixture(page,'gcobarf');await page.locator('[data-material-card="raw-a"] [data-material-select]').check();
 await page.locator('[data-material-search]').fill('Azúcar');await page.getByRole('button',{name:'Seleccionar visibles',exact:true}).click();
 await expect(page.locator('[data-material-selection-count]')).toContainText('2');await expect(page.locator('[data-material-selection-count]')).toContainText('1 fuera');
 await page.getByRole('button',{name:'Limpiar selección',exact:true}).click();await expect(page.locator('[data-material-delete-selected]')).toBeHidden();await expect(page.locator('[data-material-delete-selected]')).toBeDisabled();
});

test('eliminar un aliñado conserva su origen y su vínculo histórico de receta',async({page})=>{
 const server=await fixture(page,'gcobarf');await page.getByRole('button',{name:'Insumos aliñados',exact:true}).click();
 await page.locator('[data-prepared-card="'+preparedId('raw-a')+'"] [data-material-select]').check();await page.getByRole('button',{name:'Eliminar seleccionados',exact:true}).click();await page.locator('#systemMessageDialog [value=accept]').click();
 await expect(page.locator('[data-prepared-card="'+preparedId('raw-a')+'"]')).toHaveCount(0);expect(server.state.operations.ingredients.find((i:any)=>i.id==='raw-a').archived).not.toBe(true);expect(server.state.operations.recipes[0].lines[0].ingredientId).toBe(preparedId('raw-a'));
 expect(await page.evaluate(async id=>await (window as any).MaterialsPanel.canSelect([{menuItemId:id,quantity:1}]),product)).toBe(false);
 await expect(page.locator('#materialsShortage')).toBeVisible();await expect(page.locator('#materialsShortage')).toContainText('Harina preparada');await expect(page.locator('#materialsShortage')).toContainText('Retirado de la macro');await expect(page.locator('#materialsShortage')).not.toContainText('Necesario: 0');await page.locator('#materialsShortage [data-close]').click();
 await page.getByRole('button',{name:'Volver a la macro',exact:true}).click();await expect(page.locator('[data-material-card="raw-a"]')).toBeVisible();
});

test('una selección conserva su versión y pide revisar un insumo cambiado remotamente',async({page})=>{
 const server=await fixture(page,'gcobarf');await page.locator('[data-material-card="raw-a"] [data-material-select]').check();server.state.operations.ingredients[0].revision=2;server.state.operations.ingredients[0].quantity=12;
 await page.evaluate(async()=>await (window as any).OracleDb.remote('operations_snapshot'));await expect(page.locator('[data-material-selection-count]')).toContainText('cambiado');await expect(page.getByRole('button',{name:'Eliminar seleccionados',exact:true})).toBeDisabled();
 await page.locator('[data-material-card="raw-a"] [data-material-select]').uncheck();await page.locator('[data-material-card="raw-a"] [data-material-select]').check();await expect(page.getByRole('button',{name:'Eliminar seleccionados',exact:true})).toBeEnabled();
});

test('un usuario con permiso de inventario sin ser jefe no recibe controles de eliminación',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='sucursal';server.context.is_owner=false;(server.context as any).roles={};server.state.operations.ingredients=[{id:'raw',name:'Solo consulta',unit:'u',stage:'raw',quantity:1,unitCost:1,minStock:0,revision:1}];
 await ready(page,'','sucursal');await page.locator('.admin-sidebar [href="#inventory"]').click();await page.getByRole('button',{name:'Macro de insumos',exact:true}).click();
 await expect(page.locator('[data-material-card="raw"]')).toBeVisible();await expect(page.locator('[data-material-select]')).toHaveCount(0);await expect(page.getByRole('button',{name:'Eliminar seleccionados',exact:true})).toHaveCount(0);await expect(page.locator('[data-material-action=delete]')).toHaveCount(0);
});
