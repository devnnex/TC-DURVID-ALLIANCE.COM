/* Shared raw-material rules. Managed recipes alone opt into the new workflow. */
globalThis.AllianceMaterialsEngine=(()=>{
  const E=()=>AllianceOperationsEngine,round=n=>Math.round(n*1e8)/1e8;
  const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
  const base=u=>['g','kg','lb','oz'].includes(u)?'g':['ml','l'].includes(u)?'ml':'u';
  const seasoned=state=>globalThis.BRANCH_CONFIG?.slug!=='gcobarf'&&state.operations.seasonedVersion===1;
  function preparedId(id){let hash=0;for(const c of id)hash=(hash*31+c.charCodeAt(0))%4294967296;return 'ali_'+id.slice(0,60)+'_'+hash;}
  function prepared(state,raw){
    if(raw.stage==='seasoned')return raw;
    const s=state.operations,id=preparedId(raw.id);let target=s.ingredients.find(i=>i.id===id);
    if(target&&target.sourceId!==raw.id)fail('El vínculo del insumo aliñado necesita revisión.','VERSION_CONFLICT');
    if(!target){target={...raw,id,sourceId:raw.id,stage:'seasoned',quantity:0,minStock:0,revision:1};s.ingredients.push(target);}
    raw.stage='raw';return target;
  }
  function initialize(state){
    if(globalThis.BRANCH_CONFIG?.slug==='gcobarf'){
      const s=state.operations,pairs=new Map();
      for(const shadow of s.ingredients.filter(i=>i.stage==='seasoned'&&!i.archived)){
        const raw=s.ingredients.find(i=>i.id===shadow.sourceId&&!i.archived&&i.stage!=='seasoned');if(!raw)continue;
        const q=E().convert(shadow.quantity,shadow.unit,raw.unit,state.units),total=raw.quantity+q;
        if(q>0){if(!Number.isFinite(raw.alertPercent)){const base=raw.alertBaseQuantity||raw.quantity||total;raw.alertPercent=base>0?Math.min(100,Math.max(0,raw.minStock||0)*100/base):0;}raw.alertBaseQuantity=total;raw.minStock=total*raw.alertPercent/100;raw.unitCost=total>0?(raw.quantity*raw.unitCost+shadow.quantity*shadow.unitCost)/total:0;raw.quantity=round(total);raw.revision=(raw.revision||1)+1;shadow.quantity=0;}pairs.set(shadow.id,raw);
      }
      for(const row of [...s.recipes,...(s.preparations||[]).filter(p=>p.status==='active')]){
        for(const part of row.lines||row.parts||[]){const raw=pairs.get(part.ingredientId);if(raw)part.ingredientId=raw.id;}
        for(const map of row.mappings||[]){const raw=pairs.get(map.stockId);if(raw)map.stockId=raw.id;}
      }
      for(const i of state.costing?.model?.ingredients||[]){const raw=pairs.get(i.stockId);if(raw)i.stockId=raw.id;}
      delete s.seasonedVersion;return state;
    }
    if(seasoned(state)){for(const raw of [...state.operations.ingredients].filter(i=>i.stage!=='seasoned'&&!i.archived))prepared(state,raw);return state;}const s=state.operations;
    const pairs=new Map([...s.ingredients].filter(i=>i.stage!=='seasoned').map(i=>[i.id,prepared(state,i)]));
    for(const recipe of s.recipes.filter(r=>r.managed)){
      for(const line of recipe.lines){const target=pairs.get(line.ingredientId);if(target)line.ingredientId=target.id;}
      for(const map of recipe.mappings||[]){const target=pairs.get(map.stockId);if(target)map.stockId=target.id;}
    }
    // Active consumptions were already prepared and deducted. Reclassify their
    // return destination without deducting their ingredients a second time.
    for(const preparation of s.preparations||[])if(preparation.status==='active')for(const part of preparation.parts||[]){const target=pairs.get(part.ingredientId);if(target)part.ingredientId=target.id;}
    for(const i of state.costing?.model?.ingredients||[]){const target=pairs.get(i.stockId);if(target)i.stockId=target.id;}
    s.seasonedVersion=1;return state;
  }
  function pricedModel(state,model,mappings=[]){
    if(!seasoned(state)&&globalThis.BRANCH_CONFIG?.slug!=='gcobarf')return model;const copy=structuredClone(model),mapped=new Map(mappings.map(m=>[m.ingredientId,m.stockId]));
    for(const ingredient of copy.ingredients){let raw=state.operations.ingredients.find(i=>i.id===(mapped.get(ingredient.id)||ingredient.stockId)&&!i.archived);if(seasoned(state)&&raw?.stage!=='seasoned')raw=state.operations.ingredients.find(i=>i.sourceId===raw?.id&&i.stage==='seasoned'&&!i.archived);if(!raw){const suggestion=stockSuggestion(state,ingredient);raw=state.operations.ingredients.find(i=>i.id===suggestion.stockId&&!i.archived);}if(raw&&['cafeteria','cocteleria','gcobarf'].includes(globalThis.BRANCH_CONFIG?.slug)&&raw.stage==='seasoned')raw=state.operations.ingredients.find(i=>i.id===raw.sourceId&&!i.archived);if(raw){ingredient.stockId=raw.id;ingredient.purchasePrice=raw.unitCost*E().convert(ingredient.quantity,ingredient.unit,raw.unit,state.units)*(ingredient.recoverableTax?1+ingredient.purchaseTaxRate/100:1);}}
    return copy;
  }
  function productCost(state,productId){
    if(!seasoned(state))return null;const recipe=state.operations.recipes.find(r=>r.productId===productId);if(!recipe)return null;
    let total=recipe.overheadCost||0;for(const part of recipe.lines){const raw=state.operations.ingredients.find(i=>i.id===part.ingredientId);if(!raw)return null;total+=E().convert(part.quantity,part.unit,raw.unit,state.units)*raw.unitCost;}return total;
  }
  function stockSuggestion(state,ingredient){
    const compatible=state.operations.ingredients.filter(raw=>!raw.archived&&(globalThis.BRANCH_CONFIG?.slug==='gcobarf'?raw.stage!=='seasoned':!seasoned(state)||raw.stage==='seasoned')&&base(raw.unit)===base(ingredient.unit));
    const unique=ids=>{const matches=compatible.filter(raw=>ids.has(raw.id));return {stockId:matches.length===1?matches[0].id:null,ambiguous:matches.length>1};};
    if(ingredient.stockId){const result=unique(new Set([ingredient.stockId,...compatible.filter(raw=>raw.sourceId===ingredient.stockId).map(raw=>raw.id)]));if(result.stockId)return result;}
    const linked=state.operations.recipes.filter(r=>r.managed&&state.docs.menu_items.some(p=>p.id===r.productId));
    const same=unique(new Set(linked.flatMap(r=>(r.mappings||[]).filter(m=>m.ingredientId===ingredient.id).map(m=>m.stockId))));
    if(same.stockId||same.ambiguous)return same;
    const exact=unique(new Set(compatible.filter(raw=>norm(raw.name)===norm(ingredient.name)).map(raw=>raw.id)));
    if(exact.stockId||exact.ambiguous)return exact;
    const catalog=state.costing?.model?.ingredients||[];
    const commonIds=new Set(catalog.filter(i=>norm(i.name)===norm(ingredient.name)&&base(i.unit)===base(ingredient.unit)).map(i=>i.id));
    return unique(new Set(linked.flatMap(r=>(r.mappings||[]).filter(m=>commonIds.has(m.ingredientId)).map(m=>m.stockId))));
  }
  function fail(message,code='MATERIALS_INPUT',details){const e=new Error(message);e.code=code;e.materials=details;throw e;}
  function number(v,label,min=0,max=1e12){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail('Revisa '+label+'.');return v;}
  function managedRecipe(state,product){if(globalThis.BRANCH_CONFIG?.slug==='gcobarf'&&state.operations.productions?.some(p=>p.productId===product&&p.output>0))return null;return state.operations.recipes.find(r=>r.managed&&r.productId===product);}
  function reserved(state,excludeSession){const sums=new Map();for(const line of state.docs.session_items||[]){if(state.operations.preparations?.some(p=>p.id===line.id&&p.status==='active')||line.status==='cancelled'||line.session_id===excludeSession||!state.docs.table_sessions.some(s=>s.id===line.session_id&&s.status==='open'))continue;const r=managedRecipe(state,line.menu_item_id);if(!r)continue;for(const p of r.lines){const i=state.operations.ingredients.find(i=>i.id===p.ingredientId);if(i)sums.set(i.id,(sums.get(i.id)||0)+E().convert(p.quantity,p.unit,i.unit,state.units)*line.quantity);}}return sums;}
  function recipeShortages(state,recipe){
    const held=reserved(state),demand=new Map(),invalid=new Set();
    for(const [index,line] of recipe.lines.entries()){
      const ingredient=state.costing?.model?.ingredients.find(i=>i.id===line.ingredientId);if(!ingredient?.name?.trim())continue;
      const suggestion=stockSuggestion(state,ingredient);
      // An ambiguous name needs an explicit selection before stock can be compared.
      if(suggestion.ambiguous)continue;
      const raw=state.operations.ingredients.find(i=>i.id===suggestion.stockId&&!i.archived),id=raw?.id||'missing:'+ingredient.id,unit=raw?.unit||ingredient.unit;
      try{
        const quantity=AllianceCosting.lineQuantity(line)*(line.stage==='portion'?number(recipe.output,'porciones',0.000001):1),needed=E().convert(quantity,line.unit,unit,state.units);
        const row=demand.get(id)||{id:raw?.id||null,name:raw?.name||ingredient.name,unit,available:Math.max(0,(raw?.quantity||0)-(held.get(raw?.id)||0)),needed:0,indexes:[]};
        row.needed+=needed;row.indexes.push(index);demand.set(id,row);
      }catch{invalid.add(id);}
    }
    return [...demand.entries()].filter(([id,row])=>!invalid.has(id)&&row.needed>row.available+1e-8).map(([,row])=>({...row,missing:row.needed-row.available}));
  }
  function shortages(state,items=[],excludeSession){const held=reserved(state,excludeSession),demand=new Map(held);for(const line of items){const r=managedRecipe(state,line.menu_item_id||line.menuItemId||line.productId);if(!r)continue;for(const p of r.lines){const i=state.operations.ingredients.find(i=>i.id===p.ingredientId);if(!i||i.archived)fail('Falta '+(i?.name||p.name||'un insumo')+' para '+(r.name||'preparar este producto')+'. El insumo fue retirado; selecciona un reemplazo disponible.','MATERIALS_MISSING',[{id:p.ingredientId,name:i?.name||p.name||'Insumo no disponible',archived:!!i?.archived}]);demand.set(i.id,(demand.get(i.id)||0)+E().convert(p.quantity,p.unit,i.unit,state.units)*line.quantity);}}
    return [...demand].flatMap(([id,needed])=>{const i=state.operations.ingredients.find(i=>i.id===id);return !i||needed>i.quantity+1e-8?[{id,name:i?.name||'Insumo no disponible',unit:i?.unit||'',available:items.length?Math.max(0,(i?.quantity||0)-(held.get(id)||0)):i?.quantity||0,needed:round(items.length?needed-(held.get(id)||0):needed),missing:round(needed-(i?.quantity||0))}]:[];});}
  function guard(state,items=[],excludeSession,actor){if(actor)globalThis.AllianceProduction?.reconcile(state,actor);const missing=shortages(state,items,excludeSession);if(missing.length)fail('No alcanza '+missing.map(i=>i.name).join(', ')+'. '+(seasoned(state)?'Faltan insumos aliñados para preparación. Traslada existencias desde la macro.':'Abastece la macro de insumos.'),'MATERIALS_INSUFFICIENT',missing);}
  function portions(state,product,held=reserved(state)){const r=managedRecipe(state,product);if(!r)return null;return Math.max(0,Math.floor(Math.min(...r.lines.filter(p=>p.quantity>0).map(p=>{const i=state.operations.ingredients.find(i=>i.id===p.ingredientId);return i&&!i.archived?(i.quantity-(held.get(i.id)||0))/E().convert(p.quantity,p.unit,i.unit,state.units):0;}))+1e-8));}
  function cartReservations(state,items=[]){
    const held=reserved(state);
    for(const line of items){const recipe=managedRecipe(state,line.productId||line.menu_item_id);if(!recipe||!Number.isFinite(line.quantity)||line.quantity<=0)continue;
      for(const part of recipe.lines){const raw=state.operations.ingredients.find(i=>i.id===part.ingredientId);if(raw)held.set(raw.id,(held.get(raw.id)||0)+E().convert(part.quantity,part.unit,raw.unit,state.units)*line.quantity);}
    }
    return held;
  }
  const cartCapacity=(state,product,items=[])=>portions(state,product,cartReservations(state,items));
  function cartCapacities(state,items=[]){const held=cartReservations(state,items);return new Map(state.operations.recipes.filter(r=>r.managed).map(r=>[r.productId,portions(state,r.productId,held)]));}
  function supplyNeeds(state,recipeId,parts,output,salePortions=1){
    const previous=state.operations.recipeSupplies?.find(r=>r.recipeId===recipeId),held=reserved(state);
    return parts.map(p=>{const raw=state.operations.ingredients.find(i=>i.id===p.ingredientId),quantity=round(E().convert(p.quantity,p.unit,raw.unit,state.units)*output/salePortions),covered=previous?.parts.find(i=>i.ingredientId===raw.id)?.quantity||0;return {ingredientId:raw.id,name:raw.name,unit:raw.unit,quantity,covered,missing:round(Math.max(0,quantity-Math.max(raw.quantity-(held.get(raw.id)||0),covered)))};});
  }
  function alertCapacities(state){return new Map((state.operations.recipes||[]).filter(r=>r.managed).map(r=>{let n=0;try{n=portions(state,r.productId);}catch{}return [r.productId,n];}));}
  function refreshAlerts(state,before,initialize=false){for(const [id,capacity]of alertCapacities(state)){const stock=state.stock?.[id];if(!stock)continue;if(capacity>(before.get(id)||0)||initialize&&!(stock.alertBaseQuantity>0)&&capacity>0)stock.alertBaseQuantity=capacity;if(Number.isFinite(stock.alertPercent))stock.minStock=(stock.alertBaseQuantity||0)*stock.alertPercent/100;}}
  function apply(state,command,actor){const alertBefore=alertCapacities(state),p=command.payload,k=command.command,s=state.operations,meta={id:command.id,at:new Date().toISOString(),actorId:actor.id,actorName:actor.full_name||actor.name};
    if(k==='materials_history_clear'){
      if(globalThis.BRANCH_CONFIG?.slug!=='gcobarf'||actor.role!=='boss')fail('Solo el jefe de GCoBarF puede eliminar este historial.','FORBIDDEN');
      if(p.confirmation!=='ELIMINAR HISTORIAL'||Object.keys(p).some(key=>key!=='confirmation'))fail('Confirma la eliminación del historial.');
      s.materialHistory=[];s.settings||={};s.settings.materialHistoryClearedAt=meta.at;
      s.settings.materialHistoryBoundaryIds=(s.materialMovements||[]).filter(row=>row.at===meta.at).map(row=>row.id);
      return state;
    }
    if(k==='materials_delete_many'){
      if(actor.role!=='boss')fail('Solo un jefe puede eliminar insumos.','FORBIDDEN');
      if(!Array.isArray(p.ingredients)||!p.ingredients.length||p.ingredients.length>200)fail('Selecciona entre 1 y 200 insumos para eliminar.');const seen=new Set();
      for(const item of p.ingredients){if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.ingredientId!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(item.ingredientId)||!Number.isInteger(item.expectedRevision)||item.expectedRevision<1||seen.has(item.ingredientId))fail('Revisa los insumos seleccionados y sus revisiones.');seen.add(item.ingredientId);const raw=s.ingredients.find(i=>i.id===item.ingredientId&&!i.archived);if(!raw)fail('Insumo no disponible en esta sucursal.','MATERIALS_MISSING');if(raw.revision!==item.expectedRevision)fail('Un insumo cambió en otro equipo. Actualiza antes de eliminar los seleccionados.','VERSION_CONFLICT');}
      for(const item of p.ingredients)apply(state,{id:command.id+':'+item.ingredientId,command:'materials_delete',payload:item},actor);return state;
    }
    const accounting=['cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug);
    if(accounting&&['materials_save','materials_adjust'].includes(k)&&p.totalCost!==undefined&&actor.role!=='boss')fail('Solo los jefes pueden registrar o cambiar costos.','FORBIDDEN');
    if(globalThis.BRANCH_CONFIG?.slug==='gcobarf'&&['materials_capacity','materials_save','materials_adjust','materials_delete'].includes(k)&&actor.role!=='boss')fail('Solo el jefe puede modificar los insumos de GCOBARF.');
    const historyBefore=['materials_save','materials_adjust','materials_delete'].includes(k)?structuredClone(s.ingredients.find(i=>i.id===(p.id||p.ingredientId))||null):null;
    if(k==='materials_season'){
      if(globalThis.BRANCH_CONFIG?.slug==='gcobarf')fail('Los insumos aliñados no están disponibles en GCoBarF. Usa la macro normal.');if(!seasoned(state))fail('Actualiza los datos para abrir los insumos aliñados.');
      if(globalThis.BRANCH_CONFIG?.slug==='gcobarf'&&actor.role!=='boss')fail('Solo el jefe puede modificar los insumos de GCOBARF.','FORBIDDEN');
      const raw=s.ingredients.find(i=>i.id===p.ingredientId&&!i.archived&&i.stage!=='seasoned');if(!raw)fail('Insumo no disponible en la macro.');
      const target=s.ingredients.find(i=>i.sourceId===raw.id&&i.stage==='seasoned'&&!i.archived);if(!target)fail('Insumo aliñado no disponible.');
      if(p.expectedRawRevision!==raw.revision||p.expectedPreparedRevision!==target.revision)fail('Las existencias cambiaron. Actualiza antes de trasladar.','VERSION_CONFLICT');
      if(!['prepare','return'].includes(p.direction))fail('Elige traer a aliñados o devolver a la macro.');
      number(p.quantity,'cantidad a trasladar',0.00000001);const q=round(E().convert(p.quantity,p.unit,raw.unit,state.units));if(q<1e-8)fail('La cantidad a trasladar es demasiado pequeña.');
      const from=p.direction==='prepare'?raw:target,to=p.direction==='prepare'?target:raw,held=reserved(state).get(from.id)||0;
      if(q>from.quantity-held+1e-8)fail('No alcanza '+from.name+'. Disponible para trasladar: '+round(Math.max(0,from.quantity-held))+' '+from.unit+'.','MATERIALS_INSUFFICIENT');
      const value=q*from.unitCost,reference=p.direction==='prepare'?'Traslado a insumos aliñados':'Devolución a macro de insumos';
      to.unitCost=(to.quantity*to.unitCost+value)/(to.quantity+q);
      E().move(s,from,-q,'season_out',reference,meta);E().move(s,to,q,'season_in',reference,meta);
      s.materialHistory||=[];s.materialHistory.push({...meta,ingredientId:raw.id,name:raw.name,unit:raw.unit,action:p.direction==='prepare'?'season':'unseason',quantity:q,totalCost:value,reference,before:{quantity:from.quantity+q},after:{quantity:from.quantity,unitCost:from.unitCost}});
    }else if(k==='materials_link'){const capacityBefore=portions(state,p.productId);
      if(state.costing?.revision!==p.revision)fail('La hoja cambió. Guarda y vuelve a abrir el vínculo.','VERSION_CONFLICT');const model=state.costing.model,r=model.recipes.find(r=>r.id===p.recipeId);if(!r?.lines.length)fail('Elige una receta guardada.');
      if(!state.docs.menu_items.some(i=>i.id===p.productId))fail('Producto no disponible.');if(state.docs.session_items.some(l=>l.menu_item_id===p.productId&&l.status!=='cancelled'&&state.docs.table_sessions.some(s=>s.id===l.session_id&&s.status==='open')))fail('Cobra o retira los consumos de este producto antes de cambiar su receta.');
      number(p.salePortions,'porciones por unidad',0.000001,1e6);if(!Array.isArray(p.mappings)||p.mappings.length>100)fail('Revisa los vínculos de los insumos.');const mapping=new Map(p.mappings.map(m=>[m.ingredientId,m.stockId]));if(mapping.size!==p.mappings.length)fail('Vínculo de insumo repetido.');const parts=new Map();
      for(const line of r.lines){const ing=model.ingredients.find(i=>i.id===line.ingredientId),rawId=mapping.get(ing.id);if(typeof rawId!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(rawId))fail('Selecciona el insumo de '+ing.name+'.');let raw=s.ingredients.find(i=>i.id===rawId);if(!raw){if(s.ingredients.some(i=>!i.archived&&i.stage!=='seasoned'&&norm(i.name)===norm(ing.name)&&base(i.unit)===base(ing.unit)))fail('Ya existe '+ing.name+' en la macro. Selecciónalo para compartir sus existencias.','VERSION_CONFLICT');raw={id:rawId,name:ing.name,unit:base(ing.unit),quantity:0,unitCost:AllianceCosting.ingredientCost(ing)*E().convert(1,base(ing.unit),ing.unit,state.units),minStock:0,revision:1,...meta};raw.id=rawId;s.ingredients.push(raw);}if(raw.archived)fail('El insumo está retirado de la macro.');
        if(seasoned(state)){raw=prepared(state,raw);mapping.set(ing.id,raw.id);}
        const q=E().convert(AllianceCosting.lineQuantity(line),line.unit,raw.unit,state.units)*p.salePortions/(line.stage==='portion'?1:r.output);if(q>0){const old=parts.get(raw.id);parts.set(raw.id,{ingredientId:raw.id,name:raw.name,unit:raw.unit,quantity:(old?.quantity||0)+q});}}
      if(!parts.size)fail('La receta necesita cantidades mayores que cero.');const c=AllianceCosting.calculate(pricedModel(state,model,[...mapping].map(([ingredientId,stockId])=>({ingredientId,stockId}))),r),overhead=(r.sheet?(c.worksheet.unforeseen+c.worksheet.management)/r.output:c.direct)*p.salePortions;
      s.recipes=s.recipes.filter(v=>v.productId!==p.productId);s.recipes.push({id:p.productId,productId:p.productId,name:state.docs.menu_items.find(i=>i.id===p.productId).name,recipeId:r.id,managed:true,salePortions:p.salePortions,mappings:[...mapping].map(([ingredientId,stockId])=>({ingredientId,stockId})),overheadCost:overhead,lines:[...parts.values()].sort((a,b)=>a.ingredientId<b.ingredientId?-1:a.ingredientId>b.ingredientId?1:0),...meta,id:p.productId});
      if(p.supplyRecipe!==undefined&&typeof p.supplyRecipe!=='boolean')fail('Revisa el abastecimiento de la receta.');
      if(p.supplyRecipe&&seasoned(state)&&['cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug)){
        const needs=supplyNeeds(state,r.id,[...parts.values()],r.output,p.salePortions),transfers=needs.filter(need=>need.missing>0).map(need=>{const target=s.ingredients.find(i=>i.id===need.ingredientId),source=s.ingredients.find(i=>i.id===target.sourceId&&!i.archived);if(!source)fail('Selecciona el insumo crudo disponible para '+target.name+'.');const quantity=round(E().convert(need.missing,target.unit,source.unit,state.units));if(quantity>source.quantity-(reserved(state).get(source.id)||0)+1e-8)fail('No alcanza '+source.name+' en la macro de insumos crudos para preparar la receta.','MATERIALS_INSUFFICIENT');return {target,source,quantity};});
        for(const {target,source,quantity}of transfers)apply(state,{id:command.id+':prepare:'+target.id,command:'materials_season',payload:{ingredientId:source.id,direction:'prepare',quantity,unit:source.unit,expectedRawRevision:source.revision,expectedPreparedRevision:target.revision}},actor);
        s.recipeSupplies=(s.recipeSupplies||[]).filter(v=>v.recipeId!==r.id);s.recipeSupplies.push({...meta,id:r.id,recipeId:r.id,output:r.output,parts:needs.map(need=>({ingredientId:need.ingredientId,unit:need.unit,quantity:Math.max(need.quantity,need.covered)}))});
      }
      if(p.supplyRecipe&&!seasoned(state)){
        if(!['cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug))fail('Este abastecimiento pertenece a Jesspreso Olivia y Coctelería.');
        const needs=supplyNeeds(state,r.id,[...parts.values()],r.output,p.salePortions),previous=s.recipeSupplies?.find(v=>v.recipeId===r.id),covered=new Map((previous?.parts||[]).map(p=>[p.ingredientId,p]));
        for(const need of needs){const raw=s.ingredients.find(i=>i.id===need.ingredientId);if(need.missing>0)E().move(s,raw,need.missing,'in','Abastecimiento de receta · '+r.name,meta);covered.set(raw.id,{ingredientId:raw.id,unit:raw.unit,quantity:Math.max(need.quantity,need.covered)});}
        s.recipeSupplies=(s.recipeSupplies||[]).filter(v=>v.recipeId!==r.id);s.recipeSupplies.push({...meta,id:r.id,recipeId:r.id,output:r.output,parts:[...covered.values()]});
      }
      if(p.supplyRecipe&&!seasoned(state)&&Array.isArray(state.movements)&&['cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug)){const linked=s.recipes.find(r=>r.productId===p.productId),capacityAfter=portions(state,p.productId),product=state.docs.menu_items.find(i=>i.id===p.productId);state.movements.push({movementId:'RECIPE-'+command.id,productId:p.productId,product:product?.name,code:state.stock?.[p.productId]?.code||'',type:'CAPACIDAD_RECETA',reference:'Registro desde costeo',delta:0,before:0,after:0,stockBasis:'capacity',capacityBefore,capacityAfter,user:meta.actorName,date:meta.at,ingredients:linked.lines.map(part=>{const raw=s.ingredients.find(i=>i.id===part.ingredientId);return {ingredientId:raw.id,name:raw.name,unit:raw.unit,available:Math.max(0,raw.quantity-(reserved(state).get(raw.id)||0)),perPreparation:E().convert(part.quantity,part.unit,raw.unit,state.units)};})});}
      if(p.available!==undefined)state.docs.menu_items.find(i=>i.id===p.productId).is_available=!!p.available;
    }else if(k==='materials_empty'){
      if(!['cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug)||actor.role!=='boss')fail('Solo un jefe puede vaciar los insumos.');if(p.confirmation!=='VACIAR')fail('Escribe VACIAR para confirmar.');if(state.docs.session_items.some(i=>i.status!=='cancelled'&&state.docs.table_sessions.some(a=>a.id===i.session_id&&a.status==='open')&&s.recipes.some(r=>r.managed&&r.productId===i.menu_item_id)))fail('Cobra o retira los consumos abiertos antes de vaciar los insumos.','OPEN_CONSUMPTION');for(const raw of s.ingredients.filter(i=>!i.archived&&i.stage!=='seasoned'&&i.quantity!==0))E().move(s,raw,-raw.quantity,'out','Vaciado de macro confirmado por el jefe',meta);guard(state);s.recipeSupplies=[];
    }else if(k==='materials_capacity'){
      if(!['gcobarf','cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug))fail('Este negocio no admite aumentos de capacidad.');
      const production=globalThis.BRANCH_CONFIG?.slug==='gcobarf'?s.productions?.find(r=>r.productId===p.productId&&r.output>0):null;
      const recipe=s.recipes.find(r=>r.productId===p.productId&&r.managed)||(production?{recipeId:production.recipeId,name:state.docs.menu_items.find(i=>i.id===p.productId)?.name||'Producción',lines:production.parts.map(part=>({...part,quantity:part.quantity/production.output}))}:null);if(!recipe?.lines.length)fail('Vincula el producto con su receta antes de aumentar la capacidad.');
      number(p.quantity,'posibles preparaciones',0,1e9);number(p.expectedCapacity,'capacidad anterior',0,1e9);if(!Number.isInteger(p.quantity)||!Number.isInteger(p.expectedCapacity))fail('Escribe un número entero de preparaciones.');
      const current=production?state.stock[p.productId]?.stock:portions(state,p.productId);if(current!==p.expectedCapacity)fail('La capacidad cambió en otro equipo. Actualiza antes de guardar.','VERSION_CONFLICT');if(p.quantity<current)fail('Para retirar insumos, registra la salida desde la macro.');
      const delta=p.quantity-current;if(delta){
        const old=s.recipeSupplies?.find(r=>r.recipeId===recipe.recipeId),covered=new Map((old?.parts||[]).map(i=>[i.ingredientId,i]));
        for(const part of recipe.lines){const raw=s.ingredients.find(i=>i.id===part.ingredientId&&!i.archived);if(!raw)fail('Un insumo de la receta ya no está disponible.');const q=round(E().convert(part.quantity,part.unit,raw.unit,state.units)*delta);if(q>0){
          const reference='Capacidad de preparación · '+recipe.name;
          if(seasoned(state)&&raw.stage==='seasoned'){
            const source=s.ingredients.find(i=>i.id===raw.sourceId&&!i.archived);if(!source)fail('La fuente del insumo aliñado ya no está disponible.');
            const sourceQuantity=round(E().convert(q,raw.unit,source.unit,state.units)),value=sourceQuantity*source.unitCost;
            // A single physical entry passes through the macro to prepared stock.
            // The transfer preserves the value and never counts the entry twice.
            E().move(s,source,sourceQuantity,'in',reference,{...meta,id:meta.id+':entry'});
            raw.unitCost=(raw.quantity*raw.unitCost+value)/(raw.quantity+q);
            E().move(s,source,-sourceQuantity,'season_out',reference,{...meta,id:meta.id+':transfer-out'});E().move(s,raw,q,'season_in',reference,{...meta,id:meta.id+':transfer-in'});
          }else E().move(s,raw,q,'in',reference,meta);
        }if(production&&q>0)E().move(s,raw,-q,'production','Producción adicional · '+recipe.name,{...meta,id:meta.id+':production'});covered.set(raw.id,{ingredientId:raw.id,unit:raw.unit,quantity:round((covered.get(raw.id)?.quantity||0)+q)});}
        if(production){const stock=state.stock[p.productId];stock.stock+=delta;stock.version=(stock.version||0)+1;state.movements.push({movementId:command.id+':production',productId:p.productId,product:recipe.name,before:current,after:stock.stock,delta,type:'ENTRADA_PRODUCCION',reference:'Producción adicional · '+production.recipeId,date:meta.at,user:meta.actorName,unitCost:stock.costPrice,ingredients:recipe.lines.map(part=>({...part,quantity:part.quantity*delta}))});}
        s.recipeSupplies=(s.recipeSupplies||[]).filter(r=>r.recipeId!==recipe.recipeId);s.recipeSupplies.push({...old,...meta,id:recipe.recipeId,recipeId:recipe.recipeId,output:old?.output||0,parts:[...covered.values()]});
      }
    }else if(k==='materials_delete'){
      if(actor.role!=='boss')fail('Solo un jefe puede eliminar insumos.','FORBIDDEN');const raw=s.ingredients.find(i=>i.id===p.ingredientId&&!i.archived);if(!raw)fail('Insumo no disponible.','MATERIALS_MISSING');if(p.expectedRevision!==undefined&&(!Number.isInteger(p.expectedRevision)||p.expectedRevision!==raw.revision))fail('El insumo cambió. Actualiza antes de eliminarlo.','VERSION_CONFLICT');raw.archived=true;raw.revision++;
    }else if(k==='materials_save'){
      if(seasoned(state)&&s.ingredients.find(i=>i.id===p.id)?.stage==='seasoned')fail('Las cantidades y costos aliñados se actualizan mediante traslados.');
      const old=s.ingredients.find(i=>i.id===p.id);if((old?.revision||0)!==p.revision)fail('El insumo cambió. Actualiza antes de guardar.','VERSION_CONFLICT');if(old?.archived)fail('El insumo está retirado de la macro.');if(typeof p.name!=='string'||!p.name.trim()||p.name.length>160)fail('Escribe el nombre del insumo.');E().convert(1,p.unit,p.unit,state.units);if(old&&old.unit!==p.unit){if(globalThis.BRANCH_CONFIG?.slug!=='gcobarf')fail('Conserva la unidad del insumo. Las entradas admiten otras presentaciones.');const factor=E().convert(1,old.unit,p.unit,state.units);for(const collection of ['recipes','productions','preparations','recipeSupplies'])for(const row of s[collection]||[])for(const part of row.lines||row.parts||[])if(part.ingredientId===old.id){part.quantity=E().convert(part.quantity,part.unit,p.unit,state.units);part.unit=p.unit;}old.quantity=round(old.quantity*factor);old.unitCost/=factor;old.unit=p.unit;}if(p.alertPercent!==undefined)number(p.alertPercent,'porcentaje de alerta',0,100);else number(p.minStock,'alerta de existencias');if(s.ingredients.some(i=>i.id!==p.id&&!i.archived&&i.stage!=='seasoned'&&norm(i.name)===norm(p.name)&&base(i.unit)===base(p.unit)))fail('Ya existe un insumo con este nombre y medida.');
      const target=p.quantity===undefined?(old?.quantity||0):round(number(p.quantity,'cantidad en existencia')),delta=round(target-(old?.quantity||0));
      const unitCost=p.totalCost===undefined?old?.unitCost||0:target>0?number(p.totalCost,'costo total')/target:0;
      if(p.totalCost!==undefined&&target===0&&number(p.totalCost,'costo total')!==0)fail('Sin existencias, el costo total debe ser cero.');
      const row={...old,...meta,id:p.id,name:p.name.trim(),unit:p.unit,minStock:p.minStock||0,...(p.alertPercent!==undefined?{alertPercent:p.alertPercent,alertBaseQuantity:delta!==0?target:old?.alertBaseQuantity||target}:{}),quantity:old?.quantity||0,unitCost,revision:(old?.revision||0)+1};s.ingredients=s.ingredients.filter(i=>i.id!==p.id);s.ingredients.push(row);
      if(seasoned(state)){const target=prepared(state,row);if(target.unit!==row.unit)fail('Conserva la unidad del insumo que tiene existencias aliñadas.');target.name=row.name;}
      if(delta)E().move(s,row,delta,'adjustment',old?'Corrección de existencia al editar':'Existencia inicial',meta);if(Number.isFinite(row.alertPercent))row.minStock=row.alertBaseQuantity*row.alertPercent/100;guard(state);
    }else if(k==='materials_adjust'){
      if(seasoned(state)&&s.ingredients.find(i=>i.id===p.ingredientId)?.stage==='seasoned')fail('Usa traer o devolver para mover los insumos aliñados.');
      const current=s.ingredients.find(i=>i.id===p.ingredientId&&!i.archived);if(p.expectedRevision!==undefined&&p.expectedRevision!==(current?.revision||0))fail('Las existencias o su costo cambiaron. Actualiza antes de guardar esta entrada.','VERSION_CONFLICT');
      if(globalThis.BRANCH_CONFIG?.slug==='gcobarf'){const stored=s.ingredients.find(i=>i.id===p.ingredientId);if(stored&&(p.unit==='unit'?'u':p.unit)!==(stored.unit==='unit'?'u':stored.unit))fail('Conserva la unidad guardada del insumo.');}
      const raw=s.ingredients.find(i=>i.id===p.ingredientId&&!i.archived);if(!raw)fail('Insumo no disponible.');number(p.quantity,'cantidad',0.00000001);if(p.totalCost!==undefined)number(p.totalCost,'valor de entrada');else if(!accounting)fail('Revisa el valor de entrada.');if(!['in','out'].includes(p.kind))fail('Elige entrada o salida.');if(p.reason!=null&&(typeof p.reason!=='string'||p.reason.length>300))fail('Revisa el motivo del movimiento.');const reason=p.reason?.trim()||(p.kind==='in'?'Entrada de insumos':'Retiro de insumos');const q=E().convert(p.quantity,p.unit,raw.unit,state.units),total=p.totalCost??q*raw.unitCost;if(p.kind==='in'){const existing=accounting?Math.max(0,raw.quantity):raw.quantity;raw.unitCost=(existing*raw.unitCost+total)/(existing+q);}E().move(s,raw,p.kind==='in'?q:-q,p.kind,reason,meta);guard(state);
    }else fail('Operación de insumos no disponible.');
    if(['materials_save','materials_adjust','materials_delete'].includes(k)){
      const after=s.ingredients.find(i=>i.id===(p.id||p.ingredientId));s.materialHistory||=[];
      s.materialHistory.push({...meta,ingredientId:after.id,name:after.name,unit:after.unit,action:k==='materials_save'?(historyBefore?'edit':'create'):k==='materials_delete'?'delete':p.kind,before:historyBefore,after:structuredClone(after),totalCost:p.totalCost,reference:p.reason||''});
      if(accounting){const delta=after.quantity-(historyBefore?.quantity||0),source=k==='materials_adjust'?(p.kind==='in'?'entry':'withdrawal'):k==='materials_delete'?'archive':historyBefore?'correction':'opening',unitCost=source==='entry'&&delta>0&&p.totalCost!==undefined?p.totalCost/delta:after.unitCost;const entry={...meta,id:meta.id+':'+after.id,movementId:delta?meta.id+':'+after.id:null,ingredientId:after.id,name:after.name,unit:after.unit,delta,before:historyBefore?.quantity||0,after:after.quantity,costBefore:historyBefore?.unitCost||0,costAfter:after.unitCost,unitCost,totalCost:source==='entry'&&p.totalCost!==undefined?p.totalCost:Math.abs(delta)*unitCost,source,kind:p.kind||'adjustment',estimated:source==='entry'||source==='opening'?p.totalCost===undefined:true,reference:p.reason||''};s.materialLedger||=[];s.materialLedger=s.materialLedger.filter(r=>r.id!==entry.id);s.materialLedger.push(entry);}
    }
    refreshAlerts(state,alertBefore);return state;
  }
  function syncProcessing(state,oldModel,actor){
    if(!oldModel)return;
    for(const linked of [...state.operations.recipes].filter(r=>r.managed&&state.docs.menu_items.some(item=>item.id===r.productId))){
      const before=oldModel.recipes.find(r=>r.id===linked.recipeId),after=state.costing.model.recipes.find(r=>r.id===linked.recipeId);
      if(!before||!after||state.operations.productions?.some(p=>p.recipeId===after.id))continue;
      const key=r=>JSON.stringify(r.lines.filter(l=>l.processing||l.initialQuantity!==undefined).map(l=>({ingredientId:l.ingredientId,...(l.initialQuantity!==undefined?{initialQuantity:l.initialQuantity,quantity:l.quantity,unit:l.unit}:{}),...(l.processing?{processing:l.processing}:{})})));
      const mappings=[...new Set(after.lines.map(l=>l.ingredientId))].map(ingredientId=>({ingredientId,stockId:state.costing.model.ingredients.find(i=>i.id===ingredientId)?.stockId||linked.mappings.find(m=>m.ingredientId===ingredientId)?.stockId}));
      if(mappings.some(m=>!m.stockId))continue;if(key(before)===key(after)&&JSON.stringify(mappings)===JSON.stringify(linked.mappings))continue;
      for(const map of mappings){const ing=state.costing.model.ingredients.find(i=>i.id===map.ingredientId),raw=state.operations.ingredients.find(i=>i.id===map.stockId);if(ing&&raw)ing.purchasePrice=raw.unitCost*E().convert(ing.quantity,ing.unit,raw.unit,state.units)*(ing.recoverableTax?1+ing.purchaseTaxRate/100:1);}
      apply(state,{id:crypto.randomUUID(),command:'materials_link',payload:{productId:linked.productId,recipeId:linked.recipeId,revision:state.costing.revision,salePortions:linked.salePortions,mappings}},actor);
    }
  }
  return {seasoned,preparedId,prepared,initialize,pricedModel,productCost,norm,base,stockSuggestion,reserved,recipeShortages,shortages,guard,portions,cartCapacity,cartCapacities,supplyNeeds,apply,syncProcessing,alertCapacities,refreshAlerts};
})();
