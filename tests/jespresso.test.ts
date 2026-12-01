import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
const ctx:any={structuredClone};for(const file of ['jespresso-engine.js','costing-engine.js','jespresso-templates.js'])runInNewContext(readFileSync('operational/'+file,'utf8'),ctx);
const E=ctx.AllianceCosting,J=ctx.AllianceJespresso,templates=ctx.JespressoTemplates;
const audit=JSON.parse(readFileSync('tests/fixtures/jespresso-workbook.json','utf8'));
function fixture(title:string){const t=structuredClone(templates.find((v:any)=>v.title===title));const model=E.empty();model.ingredients=t.ingredients;model.recipes=[t.recipe];model.channels=[{id:'jespresso-direct',name:'Venta directa',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}];return {model,r:t.recipe,c:E.calculate(model,t.recipe)};}
describe('Recetas Jespresso: libro completo y operaciones exactas',()=>{
  it('divide el costo por el factor porcentual y conserva las demás bases e impuestos',()=>{
    const {model,r}=fixture('DESGRANADOS');J.upgrade(r.sheet);r.sheet.factorPercent=40;
    const c=E.calculate(model,r);expect(c.cost).toBe(8338.203125);expect(c.worksheet.saleBase).toBe(c.cost/.4);
    expect(c.worksheet.capital).toBeCloseTo(c.worksheet.saleBase*c.worksheet.capitalPercent/100,9);
    expect(c.worksheet.consumption).toBeCloseTo(c.worksheet.saleBase*.08,9);expect(c.worksheet.iva).toBeCloseTo(c.worksheet.saleBase*.19,9);
    expect(c.recommended).toBeCloseTo(c.worksheet.saleBase+c.worksheet.capital+c.worksheet.consumption+c.worksheet.iva,9);
    r.sheet.factorPercent=100;expect(E.calculate(model,r).worksheet.saleBase).toBe(c.cost);
    for(const value of [0,-1,100.01,200,NaN,Infinity]){r.sheet.factorPercent=value;expect(()=>E.validate(model)).toThrow();}
  });
  it('convierte los multiplicadores existentes una sola vez sin cambiar sus precios',()=>{
    for(const title of templates.map((t:any)=>t.title)){const {model,r,c}=fixture(title);J.upgrade(r.sheet);const factor=r.sheet.factorPercent;J.upgrade(r.sheet);expect(r.sheet.factorPercent).toBe(factor);expect(factor).toBeGreaterThan(0);expect(factor).toBeLessThanOrEqual(100);expect(E.calculate(model,r).recommended).toBeCloseTo(c.recommended,7);}
  });
  it('importa las 27 hojas y 31 variantes sin confundir masa con pan de bono',()=>{expect(audit.sheets).toHaveLength(27);expect(templates).toHaveLength(31);expect(templates.map((v:any)=>v.title)).toContain('MASA PARA EMPANADAS');expect(new Set(templates.map((v:any)=>v.key)).size).toBe(31);});
  for(const template of templates)it(`verifica cada importe original y el cálculo corregido: ${template.title}`,()=>{
    const {model,r,c}=fixture(template.title);expect(()=>E.validate(model)).not.toThrow();
    const source=audit.rows.filter((v:any)=>v.variant===template.title);expect(c.lines).toHaveLength(source.length);
    c.lines.forEach((line:any,index:number)=>expect(line.cost).toBeCloseTo(source[index].cached,7));
    const batch=source.filter((_:any,i:number)=>r.lines[i].stage!=='portion').reduce((sum:number,v:any)=>sum+v.cached,0),extras=source.filter((_:any,i:number)=>r.lines[i].stage==='portion').reduce((sum:number,v:any)=>sum+v.cached,0);
    const management=r.sheet.management.reduce((sum:number,v:any)=>sum+v.percent,0),prep=batch*(1+(r.sheet.unforeseenPercent+management)/100),unit=prep/r.output+extras;
    const capital=r.sheet.capitalMode==='daily'?(r.sheet.operating.some((v:any)=>v.amount>0)?100/r.sheet.closingDays:0):r.sheet.capitalPercent;
    const final=unit*r.sheet.factorPercent/100*(1+(capital+r.sheet.consumptionPercent+r.sheet.ivaPercent)/100);
    expect(c.worksheet.preparation).toBeCloseTo(prep,7);expect(c.cost).toBeCloseTo(unit,7);expect(c.recommended).toBeCloseTo(final,7);expect(c.gross).toBe(c.recommended);expect(c.definitive).toBe(true);
  });
  it('aplica 5 + 5 + 5 % sin duplicar imprevistos y respeta el factor 150 %',()=>{const {c}=fixture('DESGRANADOS');expect(c.batchIngredients).toBe(53364.5);expect(c.worksheet.managementPercent).toBe(15);expect(c.worksheet.management).toBe(8004.675);expect(c.worksheet.preparation).toBe(66705.625);expect(c.cost).toBe(8338.203125);expect(c.worksheet.saleBase).toBe(12507.3046875);expect(c.recommended).toBeCloseTo(16365.327133413462,7);});
  it('escala paquetes reales, cantidades y porciones sin redondear internamente',()=>{const {model,r}=fixture('DESGRANADOS');r.lines[2].quantity=3;r.output=10;const c=E.calculate(model,r);expect(c.lines[2].cost).toBe(4800);expect(c.cost).toBeCloseTo((53364.5+1600)*1.25/10,9);});
  it('permite dejar un ingrediente en cero para ensayar otra preparación',()=>{const {model,r}=fixture('DESGRANADOS');r.lines[0].quantity=0;expect(()=>E.validate(model)).not.toThrow();const c=E.calculate(model,r);expect(c.lines[0].cost).toBe(0);expect(c.batchIngredients).toBe(53364.5-1920);});
  it('mantiene independientes las variantes del frapuchino',()=>{const a=fixture('FRAPUCHINO · Brownie'),b=fixture('FRAPUCHINO · Oreo');const model={...a.model,ingredients:[...a.model.ingredients,...b.model.ingredients],recipes:[a.r,b.r]};const before=E.calculate(model,b.r);a.model.ingredients[0].purchasePrice*=20;expect(E.calculate(model,b.r).cost).toBe(before.cost);expect(before.worksheet.management).toBeCloseTo(before.batchIngredients*.15,9);});
  it('divide la base del helado entre ocho y agrega los toppings por porción',()=>{const {model,r,c}=fixture('HELADOS');expect(c.batchIngredients).toBe(17800);expect(c.worksheet.portionExtras).toBe(2144);expect(c.cost).toBe(4925.25);r.output=16;expect(E.calculate(model,r).cost).toBe(3534.625);const manual=r.lines.at(-1);expect(manual.manualCost).toBe(252);manual.manualCost=300;expect(E.calculate(model,r).cost).toBe(3582.625);});
  it('recalcula recuperación de capital y cierre mensual sin dividir entre cero',()=>{const {model,r}=fixture('Salsa Tartara');r.sheet.closingDays=15;r.sheet.workingDays=30;r.sheet.monthlySales=9000000;let c=E.calculate(model,r);expect(c.worksheet.dailyBreakEven).toBeCloseTo(7550000/30,8);expect(c.worksheet.monthlyEstimate).toBe(3775000);expect(c.worksheet.capitalPercent).toBeCloseTo(100/15,12);expect(c.worksheet.monthlyProfit).toBe(1450000);r.sheet.operating.forEach((v:any)=>v.amount=0);c=E.calculate(model,r);expect(c.worksheet.capitalPercent).toBe(0);expect(Number.isFinite(c.recommended)).toBe(true);});
  it('admite una receta nueva con presentaciones distintas y precio decidido por el negocio',()=>{const {model,r}=fixture('MALTEADAS');r.name='Nueva malteada';r.currentPrice=12000;r.sheet.capitalMode='manual';r.sheet.capitalPercent=4;r.sheet.factorPercent=200;const c=E.calculate(model,r);expect(c.gross).toBe(12000);expect(c.net+c.taxAmount).toBeCloseTo(12000,10);expect(c.profit+c.cost).toBe(c.net);expect(c.recommended).not.toBe(12000);});
  it('rechaza cantidades, fechas y porcentajes inválidos antes de guardar',()=>{for(const change of [(r:any)=>r.output=0,(r:any)=>r.sheet.workingDays=0,(r:any)=>r.sheet.date='2026-02-30',(r:any)=>r.sheet.ivaPercent=101,(r:any)=>r.lines[0].stage='invalid',(r:any)=>r.lines[0].manualCost=-1]){const {model,r}=fixture('MALTEADAS');change(r);expect(()=>E.validate(model)).toThrow();}});
  it('conserva las fórmulas anteriores cuando no hay hoja Jespresso',()=>{const m=E.empty();m.ingredients=[{id:'flour',name:'Harina',unit:'kg',quantity:1,purchasePrice:10000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];m.channels=[{id:'direct',name:'Directa',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}];const r={id:'gco',name:'Producción GCOBARF',output:4,wastePercent:0,monthlyUnits:null,minutes:null,currentPrice:1000,targetPercent:50,marginMode:'margin',channelId:'direct',pricingBasis:'production',lines:[{ingredientId:'flour',quantity:200,unit:'g'}]};m.recipes=[r];const c=E.calculate(m,r);expect(c.cost).toBe(500);expect(c.recommended).toBe(1000);expect(c.worksheet).toBeUndefined();});
});
