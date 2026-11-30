import {test,expect} from '@playwright/test';
import {contrastIssues} from './helpers/appearance-contrast.js';
import {chooseWaiterTable} from './helpers/waiter-flow.js';
const businesses=['cafeteria','cocteleria','gcobarf','sucursal'];
for(const branch of businesses)test(`modo noche: pantallas y contraste de ${branch}`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.emulateMedia({reducedMotion:'reduce',colorScheme:'light'});
 const slug=branch==='sucursal'?'negocio-extra':branch;
 await page.addInitScript(slug=>localStorage.setItem('alliance-appearance-v1:'+slug,'dark'),slug);
 await page.goto(`/negocios/${branch}/admin.html?demo=1${branch==='sucursal'?'&branch='+slug:''}`);
 await expect(page.locator('html')).toHaveAttribute('data-appearance','dark');await expect(page.locator('body')).toHaveClass(/admin-authenticated/);
 await expect(page.getByRole('button',{name:'Modo noche',exact:true})).toHaveAttribute('aria-pressed','true');
 const allIssues:Array<{section:string;issues:unknown[]}> = [];
 for(const section of ['dashboard','inventory','costing','materials','movements','income','customers','supplies','menu','brand','users']){
  const link=page.locator(`.admin-sidebar nav a[href="#${section}"]`);if(!await link.count()||!await link.isVisible())continue;
  await link.click();await expect(page).toHaveURL(new RegExp('#'+section+'$'));
  if(section==='users')await expect(page.locator('[data-alliance-team-host] .team-centre')).toBeVisible();
  const issues=await contrastIssues(page);if(issues.length)allIssues.push({section,issues});
  if(['dashboard','costing','inventory','users'].includes(section))await page.screenshot({path:`test-results/night-${branch}-${section}.png`,fullPage:true});
 }
 await test.info().attach('contraste',{body:JSON.stringify(allIssues,null,2),contentType:'application/json'});
 if(allIssues.length)console.log(branch+' CONTRAST '+JSON.stringify(allIssues));
 expect(errors).toEqual([]);expect(allIssues).toEqual([]);
});
for(const branch of businesses)test(`mesero: modo noche adaptable en ${branch}`,async({page})=>{
 const slug=branch==='sucursal'?'negocio-extra':branch;
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(slug=>localStorage.setItem('alliance-appearance-v1:'+slug,'dark'),slug);
 await page.goto(`/negocios/${branch}/index.html?demo=1${branch==='sucursal'?'&branch='+slug:''}`);await expect(page.locator('#waiterApp')).toBeVisible();
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:900});await expect(page.getByRole('button',{name:'Modo noche',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:`test-results/night-${branch}-waiter-mobile.png`,fullPage:true});
 expect(await contrastIssues(page)).toEqual([]);
 await chooseWaiterTable(page);if(await page.locator('#waiterTablesStep').count())await expect(page.locator('#waiterConsumptionDialog')).toBeVisible();
 await page.locator('[data-product]').first().click();await expect(page.locator('#waiterCart')).not.toBeEmpty();
 await page.screenshot({path:`test-results/night-${branch}-waiter-order.png`});expect(await contrastIssues(page)).toEqual([]);
 await expect(page.locator('#olivia-assistant')).toHaveCount(0);
});
test('hoja con ingredientes, biblioteca y campos de merma conservan contraste',async({page})=>{
 await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});await page.goto('/negocios/cocteleria/admin.html?demo=1#costing');
 await page.getByRole('button',{name:'Recetas del Excel',exact:true}).click();expect(await contrastIssues(page)).toEqual([]);
 await page.locator('[data-j-template="excel-1"]').click();await expect(page.locator('[data-j-path=name]')).toHaveValue('DESGRANADOS');
 await page.screenshot({path:'test-results/night-recipe-complete.png',fullPage:true});expect(await contrastIssues(page)).toEqual([]);
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await contrastIssues(page)).toEqual([]);
});
test('consumos del administrador, inventario y ventanas mantienen contraste al editar',async({page})=>{
 await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});await page.goto('/negocios/cocteleria/admin.html?demo=1');
 await page.locator('[data-open-table]').first().click();const consumption=page.locator('#consumptionDialog');await expect(consumption).toBeVisible();
 await consumption.getByRole('button',{name:/^Aumentar /}).first().click();expect(await contrastIssues(page)).toEqual([]);await page.keyboard.press('Escape');
 await page.locator('.admin-sidebar [href="#materials"]').click();const macro=page.getByRole('button',{name:'Volver a la macro',exact:true});if(await macro.isVisible())await macro.click();await page.getByRole('button',{name:'+ Nuevo insumo',exact:true}).click();await expect(page.locator('.materials-dialog[open]')).toBeVisible();expect(await contrastIssues(page)).toEqual([]);
 await page.screenshot({path:'test-results/night-material-editor.png'});
});
test('el acento nocturno sigue colores personalizados claros, oscuros y saturados',async({page})=>{
 await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});await page.goto('/negocios/gcobarf/admin.html?demo=1');
 for(const accent of ['#060808','#fefefe','#fa008a','#0024bf']){
  await page.evaluate(value=>document.documentElement.style.setProperty('--accent',value),accent);
  await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--appearance-raw-accent').trim())).toBe(accent);
  expect(await contrastIssues(page)).toEqual([]);
 }
 await page.getByRole('button',{name:'Modo noche',exact:true}).click();expect(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--accent'))).toBe('#0024bf');
});
test('la preferencia se propaga entre pestañas y la impresión conserva la paleta diurna',async({page,context})=>{
 await page.emulateMedia({colorScheme:'light'});await page.goto('/negocios/cocteleria/admin.html?demo=1');const waiter=await context.newPage();await waiter.emulateMedia({colorScheme:'light'});await waiter.goto('/negocios/cocteleria/index.html?demo=1');
 await page.getByRole('button',{name:'Modo noche',exact:true}).click();await expect(waiter.locator('html')).toHaveAttribute('data-appearance','dark');
 await waiter.getByRole('button',{name:'Modo noche',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-appearance','light');
 await page.getByRole('button',{name:'Modo noche',exact:true}).click();await page.emulateMedia({media:'print'});
 expect(await page.locator('body').evaluate(el=>getComputedStyle(el).color)).toBe('rgb(23, 25, 31)');await expect(page.getByRole('button',{name:'Modo noche',exact:true})).toBeHidden();await waiter.close();
});
test('la preferencia sigue al negocio entre administración y mesero y conserva su color original',async({page})=>{
 await page.emulateMedia({colorScheme:'light'});await page.goto('/negocios/cocteleria/admin.html?demo=1');await expect(page.locator('body')).toHaveClass(/admin-authenticated/);
 const brand=await page.evaluate(()=>document.documentElement.style.getPropertyValue('--accent'));
 await page.getByRole('button',{name:'Modo noche',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-appearance','dark');
 await page.goto('/negocios/cocteleria/index.html?demo=1');await expect(page.locator('#waiterApp')).toBeVisible();await expect(page.locator('html')).toHaveAttribute('data-appearance','dark');
 await page.getByRole('button',{name:'Modo noche',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-appearance','light');
 await page.goto('/negocios/cocteleria/admin.html?demo=1');await expect(page.locator('html')).toHaveAttribute('data-appearance','light');expect(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--accent'))).toBe(brand);
 await page.goto('/negocios/cafeteria/admin.html?demo=1');await expect(page.locator('html')).toHaveAttribute('data-appearance','light');
 await page.emulateMedia({colorScheme:'dark'});await expect(page.locator('html')).toHaveAttribute('data-appearance','dark');
 await page.getByRole('button',{name:'Modo noche',exact:true}).click();await page.emulateMedia({colorScheme:'light'});await page.emulateMedia({colorScheme:'dark'});await expect(page.locator('html')).toHaveAttribute('data-appearance','light');
});
test('Olivia conserva cristal oscuro y contraste en ambos modos',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce',colorScheme:'light'});await page.goto('/negocios/cocteleria/admin.html?demo=1');await page.getByRole('button',{name:'Abrir asistente IA Olivia'}).click();
 const panel=page.getByRole('dialog',{name:'Olivia IA'});await expect(panel).toBeVisible();
 expect(await panel.evaluate(el=>getComputedStyle(el).backdropFilter)).toContain('blur');
 await page.screenshot({path:'test-results/olivia-glass-day.png'});await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Modo noche',exact:true}).click();await page.getByRole('button',{name:'Abrir asistente IA Olivia'}).click();
 await page.screenshot({path:'test-results/olivia-glass-night.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-results/olivia-glass-mobile.png'});
 const issues=(await contrastIssues(page)).filter(i=>i.selector.includes('welcome')||i.selector.includes('suggestions')||i.selector.includes('context')||i.selector.includes('composer')||i.selector.includes('footer'));expect(issues).toEqual([]);
});
