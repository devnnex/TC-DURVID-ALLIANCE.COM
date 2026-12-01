import {test,expect} from '@playwright/test';
import {backend,ready} from './helpers/operational-backend';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('GCoBarF permite escoger el insumo normal y no alerta por su antiguo saldo aliñado',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';server.state.units.push({id:'g',dimension:'MASS',factor:1,name:'Gramos'});
 server.state.operations.seasonedVersion=1;server.state.operations.ingredients=[{id:'bones',name:'Huesos Secos',unit:'g',quantity:6455,unitCost:2,minStock:0,stage:'raw',revision:1},{id:'shadow',sourceId:'bones',name:'Huesos Secos',unit:'g',quantity:0,unitCost:2,minStock:0,stage:'seasoned',revision:1}];
 await ready(page,'','gcobarf');await page.locator('.admin-sidebar [href="#inventory"]').click();
 await expect(page.getByRole('button',{name:'Insumos aliñados',exact:true})).toHaveCount(0);
 await page.locator('#stockAlertHomeBell').evaluate((el:HTMLElement)=>el.click());await expect(page.locator('#stockAlertsDialog .stock-alert-item h3')).toHaveCount(0);await page.locator('#stockAlertsDialog [data-stock-close]').click();
 await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('#costingReload')).toBeEnabled();
 await page.locator('[data-sheet-editor="recipes"]').first().click();
 await page.locator('[data-sheet-editor="ingredients"]').first().click();
 await page.getByRole('button',{name:'Seleccionar insumo',exact:true}).first().click();
 const option=page.locator('.cost-stock-menu').getByRole('option',{name:/Huesos Secos/});await expect(option).toHaveCount(1);await option.click();
 await expect(page.locator('#costingContent .cost-ingredient-cell').first()).toContainText('Huesos Secos');
});

test('Excel queda en cafetería y coctelería conserva su biblioteca de guardadas',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='cafeteria';await ready(page,'','cafeteria');await page.locator('.admin-sidebar [href="#costing"]').click();await page.getByRole('button',{name:'Recetas del Excel',exact:true}).click();await expect(page.locator('[data-j-template]')).toHaveCount(31);
});

for(const slug of ['cafeteria','cocteleria','gcobarf'])test(slug+': elimina el borrador sin escribir ni eliminar las recetas confirmadas',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;await ready(page,'',slug);await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('#costingReload')).toBeEnabled();
 if(slug==='gcobarf')await page.locator('[data-sheet-editor="recipes"]').first().click();else await page.getByRole('button',{name:'+ Nuevo producto',exact:true}).click();
 const before=server.counts().writes;
 await page.getByRole('button',{name:'Eliminar borrador de costeo',exact:true}).click();
 await page.locator('#systemMessageDialog [value="accept"]').click();
 await expect(page.getByRole('button',{name:'Eliminar borrador de costeo',exact:true})).toBeDisabled();expect(server.counts().writes).toBe(before);expect(server.state.costing.model.recipes).toHaveLength(0);
});

test('Coctelería conserva, abre y elimina las recetas ya guardadas sin ofrecer plantillas de cafetería',async({page})=>{
 const templates:any={};runInNewContext(readFileSync('operational/jespresso-templates.js','utf8'),templates);const t=structuredClone(templates.JespressoTemplates[0]);
 const server=await backend(page);server.state.costing.model.ingredients=t.ingredients;server.state.costing.model.recipes=[t.recipe];server.state.costing.revision=1;
 await ready(page);await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('#costingReload')).toBeEnabled();
 await page.getByRole('button',{name:'+ Nuevo producto',exact:true}).click();await page.getByRole('button',{name:'Eliminar borrador de costeo',exact:true}).click();await page.locator('#systemMessageDialog [value=accept]').click();
 expect(server.state.costing.model.recipes).toHaveLength(1);await expect(page.locator('[data-j-select]')).toHaveValue(t.recipe.id);
 await page.getByRole('button',{name:'Recetas guardadas',exact:true}).click();await expect(page.locator('#jespressoLibrary [data-j-open]')).toHaveCount(1);await expect(page.locator('#jespressoLibrary [data-j-template]')).toHaveCount(0);
 await page.locator('#jespressoLibrary [data-j-delete]').click();await page.locator('#systemMessageDialog [value=accept]').click();await expect.poll(()=>server.state.costing.model.recipes.length).toBe(0);await expect(page.locator('#jespressoLibrary [data-j-open]')).toHaveCount(0);
});

for(const slug of ['gcobarf','cafeteria','cocteleria','sucursal'])test(slug+': registra un porcentaje en la macro y lo reajusta al abastecer',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;server.state.units.push({id:'g',dimension:'MASS',factor:1,name:'Gramos'});await ready(page,'',slug);
 await page.locator('.admin-sidebar [href="#'+(['cafeteria','cocteleria'].includes(slug)?'materials':'inventory')+'"]').click();if(slug==='sucursal')await page.getByRole('button',{name:'Macro de insumos',exact:true}).click();
 await page.getByRole('button',{name:'+ Nuevo insumo',exact:true}).click();const form=page.locator('#materialsDialog form');
 await form.locator('[name=name]').fill('Insumo porcentual');await form.locator('[name=quantity]').fill('1000');await expect(form.locator('[name=minStock]')).toHaveAttribute('max','100');await form.locator('[name=minStock]').fill('20');if(await form.locator('[name=totalCost]').count())await form.locator('[name=totalCost]').fill('10000');
 await form.locator('[type=submit]').click();await expect(page.locator('#materialsDialog')).toBeHidden();await expect.poll(()=>server.state.operations.ingredients.find((i:any)=>i.name==='Insumo porcentual'&&i.stage!=='seasoned')?.alertPercent).toBe(20);
 const raw=server.state.operations.ingredients.find((i:any)=>i.name==='Insumo porcentual'&&i.stage!=='seasoned');expect(raw.alertBaseQuantity).toBe(1000);expect(raw.minStock).toBe(200);
 await page.evaluate(async id=>{const db=(window as any).OracleDb;await db.remote('operations_apply',{id:crypto.randomUUID(),command:'materials_adjust',payload:{ingredientId:id,quantity:500,unit:'g',kind:'in',totalCost:5000}});},raw.id);
 expect(raw.alertBaseQuantity).toBe(1500);expect(raw.minStock).toBe(300);
});
