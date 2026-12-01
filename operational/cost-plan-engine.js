/* Planning keeps the worksheet formulas and the historical sales ledger separate. */
globalThis.AllianceCostPlanEngine=(()=>{
  const fields=['operating','workingDays','closingDays','monthlySales','management'];
  const clone=v=>structuredClone(v),equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const plan=recipe=>Object.fromEntries(fields.map(key=>[key,clone(recipe.sheet[key])]));
  function update(latest,original,edited){
    const next=clone(latest),target=next.recipes.find(r=>r.id===original.id);
    if(!target)throw Error('La receta fue eliminada en otro dispositivo. Actualiza el análisis.');
    for(const key of fields){
      if(equal(edited.sheet[key],original.sheet[key]))continue;
      if(!equal(target.sheet[key],original.sheet[key]))throw Error('Este dato mensual cambió en otro dispositivo. Recarga antes de guardar.');
      target.sheet[key]=clone(edited.sheet[key]);
    }
    return next;
  }
  function metrics(model,recipe,current,snapshot){
    const worksheet=AllianceCosting.calculate(model,recipe).worksheet,range=current.range;
    const links=(snapshot?.model?.recipes||[]).filter(r=>r.recipeId===recipe.id);
    const ids=new Set(links.map(r=>String(r.productId))),rows=current.products.filter(p=>ids.has(String(p.id)));
    const reliable=!current.quality.partial&&!current.quality.invalid&&!current.quality.missingDetails;
    const month=range.from.slice(0,7)===range.to.slice(0,7);
    const fullMonth=month&&range.from.endsWith('-01')&&new Date(range.to+'T12:00:00Z').getUTCDate()===new Date(Date.UTC(Number(range.to.slice(0,4)),Number(range.to.slice(5,7)),0)).getUTCDate();
    const net=reliable?current.totals.net:null;
    return {worksheet,month,fullMonth,reliable,net,productLinked:ids.size>0,productNet:reliable&&ids.size?rows.reduce((n,p)=>n+p.net,0):null,productQuantity:reliable&&ids.size?rows.reduce((n,p)=>n+p.quantity,0):null,attainment:month&&net!==null&&worksheet.monthlyEstimate>0?net/worksheet.monthlyEstimate*100:null,balance:month&&net!==null?net-worksheet.monthlyFixed:null};
  }
  return {fields,plan,update,metrics};
})();
