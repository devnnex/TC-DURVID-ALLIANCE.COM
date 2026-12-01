/* Pure rules shared by demonstration and the durable offline queue. servicio seguro validates independently. */
globalThis.AllianceOperationsEngine=(()=>{
  const collections=['suppliers','ingredients','recipes','purchases','customers','debts','settlements','cashSessions','cashMovements','tickets','customerPayments','deliveryHolds','materialMovements','cashReviews','productions','preparations','recipeSupplies'];
  const empty=()=>Object.fromEntries([...collections.map(k=>[k,[]]),['settings',{cashRequired:false,allowNegative:false}]]);
  const clone=v=>structuredClone(v),money=n=>Math.round(n*100)/100;
  const materialName=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
  const purchaseStockEnabled=()=>['gcobarf','cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug);
  function purchaseStock(s,previous,row,selected,units,meta){
    const before=previous?.stockReceipt;let target;
    // Older records were expense-only. Editing them must not receive the same purchase again.
    if(previous&&!before)return;
    if(row){
      if(row.quantityText!==undefined)fail('Elige una unidad y una cantidad numérica para ingresar la compra a la macro.');
      const compatible=i=>{try{convert(1,row.unit,i.unit,units);return true;}catch{return false;}};
      if(!selected&&before&&materialName(previous.name)===materialName(row.name))target=s.ingredients.find(i=>i.id===before.ingredientId&&compatible(i));
      if(selected){target=s.ingredients.find(i=>i.id===selected&&i.stage!=='seasoned'&&(!i.archived||i.id===before?.ingredientId));if(!target||!compatible(target))fail('Selecciona un insumo crudo disponible con una unidad compatible.');}
      else if(!target){const matches=s.ingredients.filter(i=>!i.archived&&i.stage!=='seasoned'&&materialName(i.name)===materialName(row.name)&&compatible(i));if(matches.length>1)fail('Hay varios insumos con ese nombre. Selecciona el que recibirá la compra.');target=matches[0];}
      if(!target){target={id:'buy_'+row.id,name:row.name,unit:row.unit,quantity:0,unitCost:0,minStock:0,revision:1,stage:'raw'};if(target.id.length>80)target.id=target.id.slice(0,80);if(s.ingredients.some(i=>i.id===target.id))target.id=('buy_'+meta.id).slice(0,80);s.ingredients.push(target);}
      row.stockReceipt={ingredientId:target.id,quantity:convert(row.quantity,row.unit,target.unit,units),unit:target.unit,total:row.total};
    }
    const changes=new Map();for(const [receipt,sign]of [[before,-1],[row?.stockReceipt,1]])if(receipt){const raw=s.ingredients.find(i=>i.id===receipt.ingredientId);if(!raw)fail('No se encuentra el movimiento de inventario original. Conservamos la compra para revisar su vínculo.');const entry=changes.get(raw.id)||{raw,quantity:0,value:0};entry.quantity+=sign*convert(receipt.quantity,receipt.unit,raw.unit,units);entry.value+=sign*receipt.total;changes.set(raw.id,entry);}
    for(const {raw,quantity,value}of changes.values()){if(raw.archived&&quantity>0)fail('El insumo está retirado. Selecciona un insumo crudo disponible para aumentar la compra.');if(!quantity&&!value)continue;const after=Math.round((raw.quantity+quantity)*1e8)/1e8,balance=raw.quantity*raw.unitCost+value;if(after<0||balance<-.01||after===0&&Math.abs(balance)>.01)fail('La compra ya fue utilizada. Revisa las existencias antes de reducirla o eliminarla.','PURCHASE_STOCK_USED');const costBefore=raw.unitCost;raw.unitCost=after>0?Math.max(0,balance)/after:0;move(s,raw,quantity,'purchase',row?'Compra · '+row.name:'Anulación de compra',{...meta,id:meta.id+':purchase'});if(quantity>0&&value>=0)receipt(s,meta.id+':purchase:'+raw.id,costBefore,value,'Compra · '+row.name);}
  }
  function fail(message,code='INVALID_INPUT'){const e=new Error(message);e.code=code;throw e;}
  function num(v,name,min=0,max=1e12){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail(name+': revisa el valor.');return v;}
  function text(v,name,max=160){if(typeof v!=='string'||!v.trim()||v.length>max)fail('Completa '+name+'.');return v.trim();}
  function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number(value.slice(0,4))>=1900&&Number(value.slice(0,4))<=9999&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
  const crmEnabled=()=>['cocteleria','cafeteria'].includes(globalThis.BRANCH_CONFIG?.slug);
  const colombiaDate=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
  function phoneKey(phone){const digits=String(phone||'').replace(/\D/g,'');return digits.length===10?'57'+digits:digits;}
  function crmProfile(p,at=new Date().toISOString()){
    if(!crmEnabled())fail('El CRM está disponible en cafetería y coctelería.');
    const name=text(p.name,'el nombre del cliente'),phone=text(p.phone,'el teléfono',40),birthDate=p.birthDate;
    if(!/^[+\d\s().-]+$/.test(phone)||phoneKey(phone).length<7||phoneKey(phone).length>15)fail('Revisa el teléfono del cliente.');
    if(!validDate(birthDate)||birthDate>colombiaDate(at))fail('Selecciona una fecha de cumpleaños válida, anterior o igual a hoy.');
    if(p.contactConsent!==true)fail('Confirma que el cliente autorizó su registro.');
    return {name,phone,phoneKey:phoneKey(phone),birthDate,contactConsent:true};
  }
  function crmBirthdays(customers,today=colombiaDate(new Date())){
    const year=Number(today.slice(0,4)),occurrence=(birth,y)=>{
      const month=Number(birth.slice(5,7)),day=Number(birth.slice(8)),last=new Date(Date.UTC(y,month,0)).getUTCDate();
      return y+'-'+String(month).padStart(2,'0')+'-'+String(Math.min(day,last)).padStart(2,'0');
    };
    const rows=customers.filter(c=>c.active!==false&&validDate(c.birthDate)).map(customer=>{const current=occurrence(customer.birthDate,year);return {customer,date:current<today?occurrence(customer.birthDate,year+1):current,today:current===today};});
    return {today:rows.filter(r=>r.today),month:rows.filter(r=>r.customer.birthDate.slice(5,7)===today.slice(5,7)).sort((a,b)=>a.customer.birthDate.slice(8).localeCompare(b.customer.birthDate.slice(8))),upcoming:rows.sort((a,b)=>a.date.localeCompare(b.date)||a.customer.name.localeCompare(b.customer.name))};
  }
  function registerOrderCustomer(s,p,actor,at,orderId){
    const profile=crmProfile(p,at),old=s.customers.find(c=>phoneKey(c.phone)===profile.phoneKey);
    if(old){if(old.active===false)fail('El cliente está inhabilitado. Pide al encargado revisar su ficha.');return {id:old.id,name:old.name};}
    const id='crm-'+orderId,row={...profile,id,active:true,document:'',allowCredit:false,creditLimit:0,paymentFrequency:'once',paymentDate:'',source:'waiter',sourceOrderId:orderId,revision:1,createdAt:at,createdById:actor.id,createdByName:actor.full_name||actor.name,actorId:actor.id,actorName:actor.full_name||actor.name,at,occurredAt:at,consentAt:at,consentById:actor.id,consentByName:actor.full_name||actor.name};
    s.customers.push(row);return {id,name:profile.name};
  }
  function orderCustomerDirectory(s){
    const rows=new Map((s.orderCustomers||[]).map(c=>[c.id,c]));
    for(const c of s.customers||[])rows.set(c.id,{id:c.id,name:c.name,active:c.active!==false,phoneLast4:phoneKey(c.phone).slice(-4)});
    return [...rows.values()].filter(c=>c.active!==false).map(c=>({id:c.id,name:c.name,phoneLast4:c.phoneLast4||''})).sort((a,b)=>a.name.localeCompare(b.name,'es'));
  }
  function selectOrderCustomer(s,p){
    if(!crmEnabled())fail('El CRM está disponible en cafetería y coctelería.');
    if(!p||typeof p!=='object'||Array.isArray(p)||p.contactConsent!==true)fail('Confirma que el cliente autorizó asociar su ficha.');
    const customer=orderCustomerDirectory(s).find(c=>c.id===p.id);if(!customer)fail('El cliente ya no está disponible en este negocio. Selecciónalo de nuevo.');
    return {id:customer.id,name:customer.name};
  }
  // A visit is a distinct customer/day in Colombia, independent of rounds or invoices.
  function crmDailyVisits(data,{type='month',period=colombiaDate(new Date()).slice(0,7)}={}){
    const model=data.model||data.operations||{},docs=data.docs||{},days=new Map(),sales=data.sales||[],knownSales=new Set(sales.map(s=>s.id));
    const add=(id,day)=>{if(!id||!validDate(day))return;const set=days.get(id)||new Set();set.add(day);days.set(id,set);};
    const dayOf=stamp=>{try{return stamp?colombiaDate(stamp):'';}catch{return '';}};
    const visitedSessions=new Set();
    const validOrders=new Set((docs.session_items||[]).filter(l=>l.status!=='cancelled').map(l=>l.order_id)),cancelledOrders=new Set((model.tickets||[]).filter(t=>t.status==='cancelled').flatMap(t=>[t.orderId,t.id])),cancelledSessions=new Set((docs.table_sessions||[]).filter(s=>s.status==='cancelled').map(s=>s.id));
    for(const request of docs.service_requests||[]){
      if(request.request_type!=='order'||!request.session_id||!request.acknowledged_at||!['acknowledged','resolved'].includes(request.status)||!request.order?.customerId)continue;
      if(cancelledOrders.has(request.id)||cancelledOrders.has(request.ticket_id)||!validOrders.has(request.id)||cancelledSessions.has(request.session_id))continue;
      add(request.order.customerId,dayOf(request.created_at));visitedSessions.add(request.order.customerId+':'+request.session_id);
    }
    // Paying later (including after midnight) does not create another visit for an attended account.
    for(const fact of model.crmSaleDays||[])if(!knownSales.has(fact.saleId)&&!visitedSessions.has(fact.customerId+':'+fact.sessionId))add(fact.customerId,fact.day);
    for(const sale of sales)if(!sale.voided){const ids=new Set([sale.customerId,...(sale.items||[]).map(i=>i.customer_id||i.customerId)]);for(const id of ids)if(!visitedSessions.has(id+':'+sale.sessionId))add(id,dayOf(sale.createdAt));}
    const prefix=type==='year'?String(period).slice(0,4):String(period).slice(0,7),today=colombiaDate(new Date());
    const rows=(model.customers||[]).map(customer=>{const all=[...(days.get(customer.id)||[])].filter(d=>d<=today).sort(),visits=all.filter(d=>d.startsWith(prefix));return {customer,visits:visits.length,lastVisit:all.at(-1)||'',days:visits};}).sort((a,b)=>b.visits-a.visits||a.customer.name.localeCompare(b.customer.name,'es'));
    const total=rows.reduce((n,r)=>n+r.visits,0),maximum=rows[0]?.visits||0;
    return {rows,total,unique:rows.filter(r=>r.visits>0).length,returning:rows.filter(r=>r.visits>1).length,leaders:rows.filter(r=>r.visits===maximum&&maximum>0),partial:!!data.salesHistoryPartial&&!Array.isArray(model.crmSaleDays)};
  }
  function suggestedPaymentDate(customer,debts,today){
    const pending=debts.filter(d=>d.customerId===customer?.id&&!d.voided&&d.total>d.paid&&d.dueDate>=today).sort((a,b)=>a.dueDate.localeCompare(b.dueDate));
    const anchor=customer?.paymentDate,frequency=customer?.paymentFrequency||'once';
    if(!validDate(anchor))return pending[0]?.dueDate||'';
    if(anchor>=today)return anchor;
    if(frequency==='once')return pending[0]?.dueDate||'';
    if(frequency==='monthly'){
      const day=Number(anchor.slice(8)),year=Number(today.slice(0,4)),month=Number(today.slice(5,7))-1;
      const occurrence=(y,m)=>new Date(Date.UTC(y,m,Math.min(day,new Date(Date.UTC(y,m+1,0)).getUTCDate()),12)).toISOString().slice(0,10);
      const current=occurrence(year,month);return current>=today?current:occurrence(year,month+1);
    }
    const interval=frequency==='weekly'?7:15,start=Date.parse(anchor+'T12:00:00Z'),elapsed=(Date.parse(today+'T12:00:00Z')-start)/86400000;
    return new Date(start+Math.ceil(elapsed/interval)*interval*86400000).toISOString().slice(0,10);
  }
  function find(s,k,id){const row=s[k].find(r=>r.id===id);if(!row)fail('El registro ya no está disponible. Actualiza la sección.','NOT_FOUND');return row;}
  function unit(unit,units){const row=units.find(r=>r.id===(unit==='unit'?'u':unit));if(!row)fail('Unidad no disponible.');return row;}
  function convert(q,from,to,units){const a=unit(from,units),b=unit(to,units);if(a.dimension!==b.dimension)fail('No se pueden mezclar peso, volumen y unidades.');return q*a.factor/b.factor;}
  function expected(s,session){return money(session.opening+s.cashMovements.filter(m=>m.sessionId===session.id).reduce((a,m)=>a+m.amount,0));}
  function cash(s,amount,reference,method,meta){if(method!=='cash'||!amount)return;const session=s.cashSessions.find(r=>r.status==='open');if(!session){if(s.settings.cashRequired)fail('Abre la caja antes de registrar efectivo.','REGISTER_NOT_OPEN');return;}if(amount<0&&expected(s,session)+amount<0)fail('La caja no tiene ese efectivo disponible.');s.cashMovements.push({...meta,id:meta.id+':cash',sessionId:session.id,amount:money(amount),reference,kind:amount>0?'in':'out'});}
  function receipt(s,id,before,total,reference){if(!crmEnabled())return;const row=s.materialLedger?.find(r=>r.movementId===id);if(row){row.costBefore=before;row.costAfter=s.ingredients.find(i=>i.id===row.ingredientId).unitCost;row.unitCost=total/row.delta;row.totalCost=total;row.estimated=false;row.source='entry';if(reference)row.reference=reference;}}
  function move(s,ingredient,delta,kind,reference,meta){delta=Math.round(delta*1e8)/1e8;const before=ingredient.quantity,after=Math.round((before+delta)*1e8)/1e8;if(after<0&&!s.settings.allowNegative)fail('No alcanza '+ingredient.name+'. Disponible: '+ingredient.quantity+' '+ingredient.unit+'.','INSUFFICIENT_STOCK');const entry={...meta,id:meta.id+':'+ingredient.id,ingredientId:ingredient.id,name:ingredient.name,unit:ingredient.unit,delta,before,after,unitCost:ingredient.unitCost,kind,reference};s.materialMovements.push(entry);if(['cafeteria','cocteleria'].includes(globalThis.BRANCH_CONFIG?.slug)&&(delta>0||['out','adjustment'].includes(kind))){s.materialLedger||=[];s.materialLedger.push({...entry,movementId:entry.id,totalCost:Math.abs(delta)*ingredient.unitCost,costBefore:ingredient.unitCost,costAfter:ingredient.unitCost,estimated:true,source:kind==='season_in'||kind==='season_out'?'transfer':reference?.startsWith('Capacidad')?'capacity':reference?.startsWith('Abastecimiento')?'recipe_supply':kind==='return'?'return':kind==='purchase'?'purchase':delta>0?'other_in':'withdrawal'});}if(delta>0&&!Number.isFinite(ingredient.alertPercent)){const base=ingredient.alertBaseQuantity||before||after;ingredient.alertPercent=base>0?Math.min(100,Math.max(0,ingredient.minStock||0)*100/base):0;}ingredient.quantity=after;if(delta>0)ingredient.alertBaseQuantity=Math.max(0,after);if(Number.isFinite(ingredient.alertPercent)){ingredient.minStock=(ingredient.alertBaseQuantity||0)*ingredient.alertPercent/100;}ingredient.revision=(ingredient.revision||1)+1;}
  function apply(input,command,actor,units,at=new Date().toISOString(),catalog=[]){
    if(globalThis.BRANCH_CONFIG?.slug==='gcobarf'&&['ingredient_save','ingredient_adjust'].includes(command.command)&&actor.role!=='boss')fail('Solo el jefe puede modificar los insumos de GCOBARF.','FORBIDDEN');
    if(input.seasonedVersion===1&&['ingredient_save','ingredient_adjust'].includes(command.command)&&input.ingredients.find(i=>i.id===(command.payload.id||command.payload.ingredientId))?.stage==='seasoned')fail('Usa traer o devolver para mover los insumos aliñados.');const s=clone(input),p=command.payload||{},meta={id:command.id,at,occurredAt:at,actorId:actor.id,actorName:actor.full_name||actor.name},kind=command.command;
    function save(k,fields){const id=text(p.id,'identificador',80),old=s[k].find(r=>r.id===id);if((old?.revision||0)!==p.revision)fail('Alguien modificó este registro. Actualiza antes de guardar.','VERSION_CONFLICT');const row={...old,...fields,...meta,...(!old?{createdById:actor.id,createdByName:meta.actorName,createdAt:at}:{}),id,revision:(old?.revision||0)+1};s[k]=s[k].filter(r=>r.id!==id);s[k].push(row);return row;}
    if(kind==='policy_save'){if(actor.role!=='boss')fail('Solo el jefe decide esta opción.');if(!p.allowNegative&&(s.ingredients.some(i=>i.quantity<0)||s.goods?.some(i=>i.stock<0)))fail('Reconcilia los saldos negativos antes de desactivar esta opción.');s.settings.allowNegative=!!p.allowNegative;}
    else if(kind==='cash_shift_update'){
      const session=find(s,'cashSessions',p.sessionId);if(session.status!=='open'||(session.revision||1)!==p.revision)fail('El turno cambió. Actualiza antes de guardar.','VERSION_CONFLICT');
      if(!['replace','add','schedule'].includes(p.action))fail('Elige la operación del turno.');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(p.date)||new Date(p.date+'T12:00:00Z').toISOString().slice(0,10)!==p.date)fail('Revisa la fecha del turno.');
      if(![p.startTime,p.endTime].every(t=>/^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(t))||p.startTime===p.endTime)fail('Revisa las horas del turno.');
      const base=num(p.opening,'Base del turno'),before=session.opening,after=p.action==='add'?money(before+base):p.action==='replace'?base:before;
      if(after+s.cashMovements.filter(m=>m.sessionId===session.id).reduce((n,m)=>n+m.amount,0)<0)fail('La base dejaría el efectivo esperado en negativo.');
      session.openedBy??=session.actorName;session.openedById??=session.actorId;session.openedAt??=session.at;session.initialOpening??=before;session.opening=after;session.date=p.date;session.startTime=p.startTime;session.endTime=p.endTime;session.revision=(session.revision||1)+1;session.baseChanges||=[];session.baseChanges.push({...meta,before,after,action:p.action});
    }else if(kind==='cash_count_review'){const session=find(s,'cashSessions',p.sessionId);if(session.status!=='closed')fail('Actualiza la caja antes de revisar el conteo.');s.cashReviews||=[];s.cashReviews.push({...meta,sessionId:session.id,actual:num(p.actual,'Conteo'),expected:session.expected,difference:money(p.actual-session.actual),notes:String(p.notes||'')});}
    else if(kind==='supplier_save'){const contactType=p.contactType||'supplier',notes=String(p.notes||'');if(!['supplier','delivery','courier','other'].includes(contactType)||notes.length>500)throw Error('Revisa el tipo y la información del contacto.');save('suppliers',{name:text(p.name,'contacto'),phone:String(p.phone||''),document:String(p.document||''),contactType,notes,active:p.active!==false});}
    else if(kind==='ingredient_save'){const old=s.ingredients.find(r=>r.id===p.id);if(old&&old.unit!==p.unit)fail('Conserva la unidad base del insumo con movimientos.');unit(p.unit,units);save('ingredients',{name:text(p.name,'insumo'),unit:p.unit,quantity:old?.quantity||0,unitCost:old?.unitCost||0,minStock:num(p.minStock,'Alerta de existencias')});}
    else if(kind==='ingredient_adjust'){const ingredient=find(s,'ingredients',p.ingredientId),costBefore=ingredient.unitCost;num(p.quantity,'Cantidad',0.00000001);text(p.reason,'motivo',300);if(!['waste','in','out'].includes(p.kind))fail('Ajuste no disponible.');if(p.kind==='in')ingredient.unitCost=(Math.max(ingredient.quantity,0)*ingredient.unitCost+num(p.totalCost,'Costo real de la entrada'))/(Math.max(ingredient.quantity,0)+p.quantity);move(s,ingredient,p.quantity*(p.kind==='in'?1:-1),p.kind,p.reason,meta);if(p.kind==='in')receipt(s,meta.id+':'+ingredient.id,costBefore,p.totalCost);}
    else if(['purchase_record','purchase_update','purchase_delete'].includes(kind)){
      const deleting=kind==='purchase_delete';if(purchaseStockEnabled()&&actor.role!=='boss'&&kind!=='purchase_record')fail('Solo el jefe puede editar o eliminar compras.','FORBIDDEN');
      if(Object.keys(p).some(k=>!(deleting?['id','revision']:['id','revision','name','quantity','quantityText','unit','total','invoiceNumber',...(purchaseStockEnabled()?['ingredientId']:[])]).includes(k)))fail('La compra contiene campos no admitidos.');
      const id=text(p.id,'identificador',80),old=s.purchases.find(r=>r.id===id);
      if(kind==='purchase_record'){if(old)fail('Esta compra ya existe.','DUPLICATE_OPERATION');}
      else {if(!old)fail('La compra ya no está disponible.','NOT_FOUND');if(old.kind!=='simple')fail('Esta compra tiene movimientos de inventario o pagos asociados.');if((old.revision||1)!==p.revision)fail('La compra cambió. Actualiza antes de guardar.','VERSION_CONFLICT');}
      if(deleting){if(purchaseStockEnabled())purchaseStock(s,old,null,null,units,meta);s.purchases=s.purchases.filter(r=>r.id!==id);}
      else {
        const fields={kind:'simple',name:text(p.name,'nombre del producto'),total:money(num(p.total,'Valor total')),...(kind==='purchase_record'||Object.hasOwn(p,'invoiceNumber')?{invoiceNumber:text(p.invoiceNumber,'numero de factura',80)}:old?.invoiceNumber?{invoiceNumber:old.invoiceNumber}:{})};
        if(Object.hasOwn(p,'quantityText')){if(Object.hasOwn(p,'quantity')||Object.hasOwn(p,'unit'))fail('Elige cantidad con unidad o texto libre.');fields.quantityText=text(p.quantityText,'cantidad comprada');}
        else {fields.quantity=num(p.quantity,'Cantidad comprada',0.000001);fields.unit=unit(p.unit??'u',units).id;fields.unitPrice=fields.total/fields.quantity;}
        const row={...fields,...meta,id,revision:(old?.revision||1)+(old?1:0),createdById:old?.createdById||old?.actorId||actor.id,createdByName:old?.createdByName||old?.actorName||meta.actorName,createdAt:old?.createdAt||old?.occurredAt||old?.at||at};
        if(purchaseStockEnabled())purchaseStock(s,old,row,p.ingredientId,units,meta);
        if(old)s.purchases[s.purchases.indexOf(old)]=row;else s.purchases.push(row);
      }
    }
    else if(kind==='purchase_add'){
      const supplier=find(s,'suppliers',p.supplierId);if(!supplier.active)fail('El proveedor está deshabilitado.');if(!p.lines?.length||p.lines.length>100)fail('Agrega los insumos comprados.');let total=0;
      const lines=p.lines.map((l,i)=>{const q=num(l.quantity,'Cantidad comprada',0.000001),t=money(num(l.total,'Total de la línea')),yieldRate=num(l.yieldPercent,'Rendimiento',0.000001,100)/100;
        if(l.productId){if(l.ingredientId||s.recipes.some(r=>r.productId===l.productId))fail('Compra los ingredientes de los productos preparados.');const product=s.goods?.find(r=>r.productId===l.productId);if(!product)fail('Registra el producto y su inventario antes de comprarlo.');const base=units.some(u=>u.id===product.unit)?product.unit:'u',usable=convert(q,l.unit,base,units)*yieldRate;product.costPrice=(Math.max(product.stock,0)*product.costPrice+t)/(Math.max(product.stock,0)+usable);product.stock+=usable;product.version=(product.version||1)+1;total+=t;return {...l,name:product.name,usable,baseUnit:base,unitPrice:t/q};}
        const ingredient=find(s,'ingredients',l.ingredientId);if(s.seasonedVersion===1&&ingredient.stage==='seasoned')fail('Recibe la compra en la macro y trasládala a Insumos aliñados.');const costBefore=ingredient.unitCost,usable=convert(q,l.unit,ingredient.unit,units)*yieldRate;ingredient.unitCost=(Math.max(ingredient.quantity,0)*ingredient.unitCost+t)/(Math.max(ingredient.quantity,0)+usable);move(s,ingredient,usable,'purchase',p.id,{...meta,id:meta.id+':'+i});receipt(s,meta.id+':'+i+':'+ingredient.id,costBefore,t,'Compra de proveedor · '+p.reference);total+=t;return {...l,name:ingredient.name,usable,baseUnit:ingredient.unit,unitPrice:t/q};});
      const paid=money(num(p.paid,'Pago',0,money(total)));if(!['cash','transfer','card','other'].includes(p.method))fail('Elige el medio de pago.');cash(s,-paid,p.id,p.method,meta);s.purchases.push({...meta,id:p.id,supplierId:supplier.id,supplierName:supplier.name,reference:text(p.reference,'referencia',100),lines,total:money(total),paid,dueDate:p.dueDate||'',method:p.method});
    }else if(kind==='purchase_pay'||kind==='debt_pay'){
      const record=find(s,kind==='purchase_pay'?'purchases':'debts',p.recordId);if(record.kind==='simple')fail('Esta compra es un registro de costo por unidad y no utiliza abonos de proveedor.');const balance=money(record.total-record.paid);const amount=money(num(p.amount,'Abono',0.01,balance));if(!['cash','transfer','card','other'].includes(p.method))fail('Elige el medio de pago.');cash(s,kind==='purchase_pay'?-amount:amount,record.id,p.method,meta);record.paid=money(record.paid+amount);s.settlements.push({...meta,recordId:record.id,type:kind,amount,method:p.method,reference:String(p.reference||'')});
    }else if(kind==='customer_crm_save'){
      const profile=crmProfile(p,at),old=s.customers.find(c=>c.id===p.id);
      if(s.customers.some(c=>c.id!==p.id&&phoneKey(c.phone)===profile.phoneKey))fail('Ya existe un cliente con este teléfono. Busca su ficha para editarlo.','DUPLICATE_CUSTOMER');
      save('customers',{...profile,active:p.active!==false,document:old?.document||'',allowCredit:old?.allowCredit??false,creditLimit:old?.creditLimit||0,paymentFrequency:old?.paymentFrequency||'once',paymentDate:old?.paymentDate||'',source:old?.source||'crm',consentAt:old?.contactConsent?old.consentAt||at:at,consentById:old?.contactConsent?old.consentById||actor.id:actor.id,consentByName:old?.contactConsent?old.consentByName||meta.actorName:meta.actorName});
    }else if(kind==='customer_save'){
      const old=s.customers.find(c=>c.id===p.id),paymentFrequency=p.paymentFrequency??old?.paymentFrequency??'once',paymentDate=p.paymentDate??old?.paymentDate??'';
      if(!['once','weekly','fortnightly','monthly'].includes(paymentFrequency)||paymentDate&&!validDate(paymentDate)||paymentFrequency!=='once'&&!paymentDate)fail('Revisa la frecuencia y la fecha de pago.');
      for(const expected of p.rescheduleDebts||[]){const debt=find(s,'debts',expected.id);if(debt.customerId!==p.id||debt.voided||debt.paid>=debt.total||debt.dueDate!==expected.dueDate||debt.paid!==expected.paid||debt.total!==expected.total)fail('El saldo o su fecha cambió. Actualiza antes de guardar.','VERSION_CONFLICT');if(!validDate(paymentDate))fail('Selecciona la nueva fecha de pago.');debt.dueDateChanges||=[];debt.dueDateChanges.push({...meta,previousDate:debt.dueDate,newDate:paymentDate});debt.dueDate=paymentDate;}
      save('customers',{name:text(p.name,'cliente'),phone:String(p.phone||''),document:String(p.document||''),contactConsent:!!p.contactConsent,allowCredit:true,creditLimit:num(p.creditLimit,'Límite de crédito'),active:p.active!==false,paymentFrequency,paymentDate});
    }
    else if(kind==='debt_add'){const customer=find(s,'customers',p.customerId);if(!customer.active||customer.allowCredit===false)fail('Este cliente no tiene crédito habilitado.');const total=money(num(p.total,'Saldo',0.01));const owed=s.debts.filter(r=>r.customerId===customer.id&&!r.voided).reduce((a,r)=>a+r.total-r.paid,0);if(customer.creditLimit>0&&owed+total>customer.creditLimit)fail('El saldo excede el límite de crédito.');s.debts.push({...meta,id:p.id,customerId:customer.id,customerName:customer.name,total,paid:0,dueDate:text(p.dueDate,'vencimiento',10),reference:text(p.reference,'origen del saldo',160),source:'opening'});}
    else if(kind==='cash_open'){if(s.cashSessions.some(r=>r.status==='open'))fail('La caja ya está abierta.','REGISTER_ALREADY_OPEN');s.cashSessions.push({...meta,revision:1,date:p.date||at.slice(0,10),id:p.id,status:'open',opening:money(num(p.opening,'Base de caja')),name:text(p.name,'nombre del turno',80),...(p.startTime||p.endTime?{startTime:p.startTime,endTime:p.endTime}:{})});if((p.startTime||p.endTime)&&(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(p.startTime)||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(p.endTime)))fail('Revisa las horas del turno.');s.settings.cashRequired=true;}
    else if(kind==='cash_move'){const session=find(s,'cashSessions',p.sessionId);if(session.status!=='open')fail('La caja ya está cerrada.');const amount=money(num(p.amount,'Movimiento',0.01));if(!['in','out'].includes(p.kind))fail('Movimiento no disponible.');if(p.kind==='out'&&expected(s,session)<amount)fail('La caja no tiene ese efectivo disponible.');s.cashMovements.push({...meta,sessionId:session.id,amount:p.kind==='out'?-amount:amount,kind:p.kind,reference:text(p.reason,'motivo',160)});}
    else if(kind==='cash_close'){const session=find(s,'cashSessions',p.sessionId);if(session.status!=='open')fail('La caja ya está cerrada.');const value=expected(s,session);if(money(p.expected)!==value)fail('La caja cambió mientras contabas. Revisa el nuevo esperado.','CASH_CHANGED');session.expected=value;session.actual=money(num(p.actual,'Efectivo contado'));session.difference=money(session.actual-value);session.status='closed';session.closedAt=at;session.closedBy=meta.actorName;session.notes=String(p.notes||'');}
    else if(kind==='recipe_link'){if(s.recipes.some(r=>r.productId===p.productId&&r.managed))fail('Actualiza esta receta desde la macro de insumos.');const product=catalog.find(r=>r.id===p.productId);if(!product)fail('Elige un producto del menú.');const recipe=p.recipe;if(!recipe?.lines?.length)fail('La receta necesita ingredientes.');s.recipes=s.recipes.filter(r=>r.productId!==p.productId);s.recipes.push({...meta,id:p.productId,productId:p.productId,name:product.name,recipeId:p.recipeId,lines:clone(recipe.lines)});}
    else if(kind==='ticket_send'){if(!p.items?.length)fail('Agrega productos a la comanda.');s.tickets.push({...meta,id:p.id,sessionId:p.sessionId,table:p.table,sentBy:meta.actorName,sentById:meta.actorId,status:'queued',notes:String(p.notes||''),items:clone(p.items)});}
    else if(kind==='ticket_status'){const ticket=find(s,'tickets',p.ticketId),transitions={queued:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['delivered','cancelled'],delivered:[],cancelled:[]};if(!transitions[ticket.status].includes(p.status))fail('La comanda cambió. Actualiza la cocina.');ticket.status=p.status;ticket.updatedAt=at;ticket.updatedBy=meta.actorName;}
    else fail('Operación no disponible.');
    return s;
  }
  return {empty,apply,convert,expected,move,cash,money,find,collections,validDate,suggestedPaymentDate,crmEnabled,colombiaDate,phoneKey,crmProfile,crmBirthdays,registerOrderCustomer,orderCustomerDirectory,selectOrderCustomer,crmDailyVisits};
})();
