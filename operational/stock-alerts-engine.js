/* Read-only stock alerts. The same rules run in the browser and delivery worker. */
globalThis.AllianceStockAlerts = (() => {
  const quantity=n=>Math.round(Math.max(0,Number(n)||0)*1e6)/1e6;
  const unitTable={g:['mass',1],kg:['mass',1000],lb:['mass',453.59237],oz:['mass',28.349523125],ml:['volume',1],l:['volume',1000],u:['count',1],unit:['count',1],unidad:['count',1]};
  function convert(value,from,to,units=[]){
    const lookup=id=>{const custom=units.find(u=>u.id===id);return custom?[String(custom.dimension).toLowerCase(),Number(custom.factor)]:unitTable[id];};
    const a=lookup(from),b=lookup(to);if(!a||!b||a[0]!==b[0]||!(b[1]>0))return null;return value*a[1]/b[1];
  }
  function requirements(snapshot){
    const model=snapshot.model||snapshot.operations||{},rows=model.ingredients||[],active=new Map((snapshot.docs?.menu_items||[]).filter(p=>p.is_available!==false).map(p=>[p.id,p])),result=new Map();
    for(const recipe of [...(model.recipes||[]).filter(r=>r.managed).map(r=>({...r,parts:r.lines,divisor:1})),...(model.productions||[]).filter(r=>r.output>0).map(r=>({...r,divisor:r.output}))]){
      const product=active.get(recipe.productId);if(!product)continue;const totals=new Map();
      for(const part of recipe.parts||[]){const stored=rows.find(i=>i.id===part.ingredientId&&!i.archived);if(!stored)continue;const sources=[stored];if(stored.stage==='seasoned'){const raw=rows.find(i=>i.id===stored.sourceId&&!i.archived);if(raw)sources.push(raw);}
        for(const raw of sources){const amount=convert(Number(part.quantity)/recipe.divisor,part.unit,raw.unit,snapshot.units||[]);if(amount>0&&Number.isFinite(amount))totals.set(raw.id,(totals.get(raw.id)||0)+amount);}
      }
      for(const [id,required]of totals){const options=result.get(id)||[];const previous=options.find(p=>p.productId===product.id);if(previous)previous.required=Math.max(previous.required,required);else options.push({productId:product.id,name:product.name,required});result.set(id,options);}
    }return result;
  }
  function materialLevels(snapshot){
    const model=snapshot.model||snapshot.operations||{},needs=requirements(snapshot),held=new Map(),open=new Set((snapshot.docs?.table_sessions||[]).filter(s=>s.status==='open').map(s=>s.id)),prepared=new Set((model.preparations||[]).filter(p=>p.status==='active'||p.status==='sold').map(p=>p.id));
    for(const line of snapshot.docs?.session_items||[]){if(line.status==='cancelled'||!open.has(line.session_id)||prepared.has(line.id))continue;const finished=(snapshot.branch||snapshot.slug||globalThis.BRANCH_CONFIG?.slug)==='gcobarf'&&model.productions?.some(p=>p.productId===line.menu_item_id&&p.output>0);const recipe=finished?null:model.recipes?.find(r=>r.managed&&r.productId===line.menu_item_id);for(const part of recipe?.lines||[]){const raw=model.ingredients?.find(i=>i.id===part.ingredientId&&!i.archived);if(!raw)continue;const n=convert(Number(part.quantity)*Number(line.quantity),part.unit,raw.unit,snapshot.units||[]);if(n>0)held.set(raw.id,(held.get(raw.id)||0)+n);}}
    return new Map((model.ingredients||[]).filter(i=>!i.archived).map(raw=>{const balance=quantity(raw.quantity-(held.get(raw.id)||0)),affectedProducts=(needs.get(raw.id)||[]).filter(p=>balance+1e-8<p.required),requiredForOne=Math.max(0,...affectedProducts.map(p=>p.required)),minimum=raw.alertPercent!=null?quantity(raw.alertBaseQuantity*raw.alertPercent/100):quantity(raw.minStock),portion=affectedProducts.length>0,low=portion||minimum>0&&balance<=minimum,stocked=raw.alertBaseQuantity>0||minimum>0||portion;
      return [raw.id,{available:balance,minimum,requiredForOne,affectedProducts,reason:portion?'portion':'percentage',level:balance<=0&&stocked?'out':low?'low':null}];
    }));
  }
  function analyse(snapshot,{target}={}){
    const model=snapshot.model||snapshot.operations||{},docs=snapshot.docs||{},units=snapshot.units||[];
    const normal=(snapshot.branch||snapshot.slug||globalThis.BRANCH_CONFIG?.slug)==='gcobarf';
    const ingredients=new Map((model.ingredients||[]).filter(i=>!i.archived&&(!normal||i.stage!=='seasoned')).map(i=>[i.id,i]));
    const level=row=>{const percent=Number(row?.alertPercent),base=quantity(row?.alertBaseQuantity);return row?.alertPercent!=null&&Number.isFinite(percent)?{minimum:quantity(base*Math.max(0,Math.min(100,percent))/100),percent,baseQuantity:base}: {minimum:quantity(row?.minStock),...(base>0?{baseQuantity:base}:{})};};
    const stock=new Map((Array.isArray(snapshot.inventory)?snapshot.inventory:Object.values(snapshot.stock||{})).map(i=>[i.productId,i]));
    const held=new Map(),prepared=new Set((model.preparations||[]).filter(p=>p.status==='active'||p.status==='sold').map(p=>p.id));
    const recipes=new Map((model.recipes||[]).filter(r=>r.managed).map(r=>[r.productId,r]));
    const productions=new Map((model.productions||[]).filter(p=>p.productId&&p.output>0).map(p=>[p.productId,p]));
    const open=new Set((docs.table_sessions||[]).filter(s=>s.status==='open').map(s=>s.id));
    for(const line of docs.session_items||[]){
      if(line.status==='cancelled'||!open.has(line.session_id)||prepared.has(line.id))continue;
      for(const part of (normal&&productions.has(line.menu_item_id)?[]:recipes.get(line.menu_item_id)?.lines)||[]){const raw=ingredients.get(part.ingredientId);if(!raw)continue;const n=convert(Number(part.quantity)*Number(line.quantity),part.unit,raw.unit,units);if(n!==null)held.set(raw.id,(held.get(raw.id)||0)+n);}
    }
    const available=id=>quantity((ingredients.get(id)?.quantity||0)-(held.get(id)||0));
    const alerts=[],covered=new Set(),materials=materialLevels(snapshot);
    for(const product of docs.menu_items||[]){
      if(product.is_available===false)continue;
      const batch=productions.get(product.id),recipe=normal&&batch?null:recipes.get(product.id);
      const parts=new Map();let invalid=false;
      for(const part of recipe?.lines||[]){
        const raw=ingredients.get(part.ingredientId),n=raw?convert(Number(part.quantity),part.unit,raw.unit,units):null;
        if(!raw||n===null||!Number.isFinite(n)||n<0){invalid=true;continue;}
        if(n>0)parts.set(raw.id,{id:raw.id,name:raw.name,unit:raw.unit,perUnit:(parts.get(raw.id)?.perUnit||0)+n});
      }
      let capacity=recipe?invalid||!parts.size?0:Math.max(0,Math.floor(Math.min(...[...parts.values()].map(p=>available(p.id)/p.perUnit))+1e-8)):stock.has(product.id)?quantity(stock.get(product.id).stock):null;
      const configured=level(stock.get(product.id)),goal=target??configured.minimum;
      if(capacity===null||capacity>0&&(goal<=0||capacity>goal)||capacity<=0&&goal<=0&&!(configured.baseQuantity>0))continue;
      const restore=target??configured.baseQuantity??Math.max(1,goal);
      const missing=[];
      if(recipe){for(const p of parts.values()){const needed=quantity(p.perUnit*restore-available(p.id));if(needed>0){missing.push({...p,available:available(p.id),needed});}}}
      else if(batch){
        const deficit=restore-capacity;
        for(const part of batch.parts||[]){const raw=ingredients.get(part.ingredientId),perUnit=raw?convert(Number(part.quantity)/Number(batch.output),part.unit,raw.unit,units):null;if(!raw||perUnit===null){invalid=true;continue;}const needed=quantity(perUnit*deficit-available(raw.id));if(needed>0){missing.push({id:raw.id,name:raw.name,unit:raw.unit,available:available(raw.id),needed});}}
      }
      if(recipe&&(invalid||!parts.size))continue;if(invalid)missing.length=0;for(const part of missing)covered.add(part.id);
      alerts.push({id:'product:'+product.id,productId:product.id,name:product.name,kind:recipe?'preparation':'finished',available:capacity,target:restore,...configured,missing,configuration:false,level:capacity<=0?'out':'low'});
    }
    for(const raw of ingredients.values()){
      const balance=available(raw.id),configured=level(raw),minimum=configured.minimum,physical=materials.get(raw.id);
      if(covered.has(raw.id)&&physical?.reason!=='portion'||!physical?.level)continue;
      // Empty shadow stocks were never received; their creation is not a shortage.
      if(raw.stage==='seasoned'&&!(configured.baseQuantity>0)&&minimum<=0&&physical.reason!=='portion')continue;
      const targetQuantity=physical.reason==='portion'?physical.requiredForOne:configured.baseQuantity||minimum;
      alerts.push({id:'ingredient:'+raw.id,name:raw.name,kind:'ingredient',available:balance,target:targetQuantity,...configured,...physical,missing:[{id:raw.id,name:raw.name,unit:raw.unit,available:balance,needed:quantity(targetQuantity-balance)}]});
    }
    return alerts.sort((a,b)=>Number(b.level==='out')-Number(a.level==='out')||a.name.localeCompare(b.name,'es'));
  }
  const day=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
  function nextReminder(at){const n=Number(new Date(at)),key=day(n);for(const hour of ['06','18']){const stamp=Date.parse(key+'T'+hour+':30:00-05:00');if(stamp>n)return new Date(stamp).toISOString();}return new Date(Date.parse(key+'T06:30:00-05:00')+86400000).toISOString();}
  function slot(openedAt,at=new Date()){
    const now=Number(new Date(at)),start=Number(new Date(openedAt)),key=day(now),morning=Date.parse(key+'T06:30:00-05:00'),evening=morning+43200000;
    const latest=now>=evening?evening:now>=morning?morning:evening-86400000;
    return latest>start?new Date(latest).toISOString():'initial';
  }
  const format=n=>Number(n).toLocaleString('es-CO',{maximumFractionDigits:3});
  function message(alert){
    if(alert.kind==='ingredient'&&alert.reason==='portion')return 'Disponible: '+format(alert.available)+' '+alert.missing[0].unit+'. '+(alert.available<=0?'Agotado. ':'Bajo stock. ')+'Faltan '+format(alert.missing[0].needed)+' '+alert.missing[0].unit+' para preparar al menos una unidad de '+alert.affectedProducts.map(p=>p.name).join(', ')+'.';
    if(alert.kind==='ingredient')return 'Disponible: '+format(alert.available)+' '+alert.missing[0].unit+'. '+(alert.percent!=null?'Aviso al '+format(alert.percent)+' % de '+format(alert.baseQuantity)+' '+alert.missing[0].unit+' del último abastecimiento. ':'Mínimo configurado: '+format(alert.minimum??alert.target)+' '+alert.missing[0].unit+'. ')+(alert.missing[0].needed>0?'Repón '+format(alert.missing[0].needed)+' '+alert.missing[0].unit+' para recuperar esa existencia.':'');
    const prefix=(alert.available<=0?'Agotado. ':'Quedan '+format(alert.available)+'. ');
    if(alert.configuration)return prefix+'Revisa el vínculo de los insumos de esta receta.';
    if(alert.missing.length)return prefix+'Para '+alert.target+': repón '+alert.missing.map(p=>format(p.needed)+' '+p.unit+' de '+p.name).join('; ')+'.';
    return prefix+(alert.kind==='finished'?'Prepara o incorpora ':'Abastece ')+format(alert.target-alert.available)+' unidades para tener al menos '+alert.target+'.';
  }
  return {analyse,materialLevels,convert,nextReminder,slot,message};
})();
