import { backend } from './backend.js';
import { current, logout } from './cuentas.js';
import { reportFilters, renderReport, downloadReportCsv, minimumStock } from './reportes.js?v=pedido-1';
import { invoiceView, receiptView, webInvoice, missingSalesSchema, invoiceDay, printInvoices, lineSubtotal, date as documentDate, money as documentMoney } from './documentos-venta.js';
import { manualInvoice, manualReceipt, clientDirectory, renderDirectory, manualOrderItems, manualOrderTotals, registerManualOrder } from './admin-ventas.js?v=pedido-1';
import { bindFiscalDocument, validateFiscalDocument } from './documentos-fiscales.js';
'use strict';
import { canEditOrderStatus, manualOrderStatuses, orderStatusLabel, paymentMethodLabel } from './pagos-simulados.js';
const $=s=>document.querySelector(s);
const pages={panel:'Panel Principal',clientes:'Clientes',productos:'Productos',pedidos:'Pedidos',reportes:'Reportes',pagos:'Pagos',configuracion:'Configuración'};
const titles={...pages,clientes:'Gestión de Clientes',productos:'Inventario de Productos',pedidos:'Pedidos y Ventas',pagos:'Pagos y Cobros'};
const icons=['⊞','♙','◇','🛒','▤','▭','⚙'];
const money=n=>'RD$ '+Number(n).toLocaleString('es-DO',{minimumFractionDigits:2,maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Date().toLocaleDateString('sv-SE');
let db,version,page,query='',filter='';
let adminClient;
let verification=[], directoryCsv, webPaymentsEnabled=false;
let reportType='inventory', reportCsv;
let invoiceDates={from:'',to:''};
const storeData = {
 clients: { rows: [], state: 'loading' },
 orders: { rows: [], state: 'loading' },
};
$('#logout').onclick=async()=>{
 try{await logout();location.replace('index.html#login')}
 catch{alert('No se pudo cerrar la sesión. Inténtalo de nuevo.')}
};
async function persist(){
 const client=await backend();
 const {data,error}=await client.from('administracion')
  .update({datos:db,version:version+1}).eq('id',1).eq('version',version).select('version').single();
 if(error)throw new Error('No se pudo guardar. Recarga el panel para recuperar los últimos cambios.');
 version=data.version;
}
function route(){if(!db)return;page=location.hash.slice(1);if(page==='facturas')page='reportes';if(!Object.hasOwn(pages,page))page='panel';query='';filter='';render()}
window.onhashchange=route;
const next=(rows,prefix)=>prefix+'-'+String(1+Math.max(0,...rows.map(r=>Number(r.id.split('-')[1])))).padStart(4,'0');
const paid=o=>db.payments.filter(p=>p.invoice===o.invoice).reduce((n,p)=>n+p.cents,0);
const balance=o=>o.total-paid(o);
const status=o=>balance(o)===0?'Pagada':paid(o)?'Parcial':'Pendiente';
const table=(heads,rows)=>'<div class="table"><table><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+(rows.length?rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join(''):'<tr><td class="empty" colspan="'+heads.length+'">Sin registros</td></tr>')+'</tbody></table></div>';
const btn=(action,label,id='')=>'<button data-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button>';
const badge=s=>'<span class="badge">'+esc(s)+'</span>';
const select=(items,selected)=>items.map(x=>'<option '+(x===selected?'selected':'')+'>'+esc(x)+'</option>').join('');
const card=(title,body)=>'<article class="card"><h2>'+title+'</h2>'+body+'</article>';
function dashboard(){
 const invoices=db.orders.filter(o=>o.invoice),low=db.products.filter(p=>p.stock<=minimumStock(p)),months=[];
 for(let i=5;i>=0;i--){const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-i);const month=d.toLocaleDateString('sv-SE').slice(0,7);months.push([month,invoices.filter(o=>o.issued.startsWith(month)).reduce((a,o)=>a+o.total,0)])}
 const sums=['Efectivo','Tarjeta','Transferencia'].map(m=>[m,db.payments.filter(p=>p.method===m).reduce((a,p)=>a+p.cents,0)]);
 const stats=[['Ventas totales',money(invoices.reduce((a,o)=>a+o.total,0)/100),'Según facturas emitidas'],['Facturas pendientes',invoices.filter(o=>balance(o)>0).length,'Por cobrar: '+money(invoices.reduce((a,o)=>a+balance(o),0)/100)],['Alertas de stock bajo',low.length,'Productos por reponer'],['Clientes de la tienda',storeData.clients.state==='ready'?storeData.clients.rows.length:'—','Cuentas registradas en Supabase'],['Pedidos de la tienda',storeData.orders.state==='ready'?storeData.orders.rows.length:'—','Pedidos realizados en el checkout']];
 return '<div class="stats">'+stats.map(([s,n,h])=>'<article class="card"><small>'+s+'</small><strong>'+n+'</strong><small>'+h+'</small></article>').join('')+'</div>'+storefrontDashboard()+'<div class="panels">'+card('Ventas por mes (DOP)','<p>Últimos 6 meses según facturas emitidas</p><div class="bars">'+months.map(([m,n])=>'<div title="'+money(n/100)+'"><i style="height:'+150*n/Math.max(1,...months.map(x=>x[1]))+'px"></i><small>'+m+'</small></div>').join('')+'</div>')+card('Cobros por método',sums.map(([m,n])=>m+' · '+money(n/100)+'<progress value="'+n+'" max="'+Math.max(1,sums.reduce((a,x)=>a+x[1],0))+'"></progress>').join(''))+card('Pedidos manuales recientes',table(['Pedido','Cliente','Total'],db.orders.slice(-5).reverse().map(o=>[o.id,esc(o.client),money(o.total/100)])))+card('Stock bajo',table(['Producto','Existencia'],low.slice(0,5).map(p=>[esc(p.name),p.stock])))+'</div>';
}
function storefrontDashboard(){
 const matches=()=>true;
 return '<section aria-label="Actividad de la tienda en Supabase" style="display:grid;gap:16px;margin-bottom:22px">'+
  storeRecords(false,matches,{preview:true})+storeRecords(true,matches,{preview:true})+'</section>';
}
function field(name,label,value='',type='text',attrs='required'){return '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>'}
const fiscalField = (name,value,required='') => field(name,'Cédula / RNC',value,'text',
 `data-fiscal-document inputmode="numeric" placeholder="000-0000000-0" ${required}`);
function editProduct(id){
 const product=db.products.find(entry=>entry.id===id);
 if(id&&!product) return;
 const saved=product??{};
 const required=id?'':'required';
 modal(id?'Editar producto y existencia':'Nuevo producto',`<div class="product-fields">
  ${field('name','Nombre del producto',saved.name)}
  ${field('sku','SKU',saved.sku,'text',required)}
  <div class="product-category">${field('category','Categoría',saved.category)}</div>
  ${field('price','Precio de venta (DOP)',saved.price,'number','required min=".01" step=".01"')}
  ${field('cost','Costo (DOP)',saved.cost,'number',`${required} min="0" step=".01"`)}
  ${field('stock','Stock actual',saved.stock??0,'number','required min="0" step="1"')}
  ${field('minStock','Stock mínimo',minimumStock(saved),'number','required min="0" step="1"')}
 </div>`,values=>{
  const name=values.name.trim(),sku=values.sku.trim(),category=values.category.trim();
  if(!name||!category) throw new Error('Completa el nombre y la categoría.');
  if(!id&&!sku) throw new Error('Introduce el SKU del producto.');
  if(sku&&db.products.some(entry=>entry!==product&&[entry.sku,entry.id]
   .some(code=>String(code??'').toLowerCase()===sku.toLowerCase()))) throw new Error('Ese SKU ya está en uso.');
  const stock=Number(values.stock),minStock=Number(values.minStock);
  if(!Number.isSafeInteger(stock)||!Number.isSafeInteger(minStock)||stock<0||minStock<0) throw new Error('Introduce cantidades de stock enteras y no negativas.');
  const updated={name,sku,category,price:Number(values.price),cost:values.cost===''?null:Number(values.cost),stock,minStock};
  if(product) Object.assign(product,updated);
  else db.products.push({...updated,id:next(db.products,'PRO')});
 },{productEditor:true,saveLabel:id?'Guardar':'Crear',clear:!id});
}
function choice(name,label,items){return '<label>'+label+'<select required name="'+name+'">'+items.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('')+'</select></label>'}
function newOrder(){
 const available=db.products.filter(product=>product.stock>0);
 if(!db.clients.length||!available.length) return modal('Nuevo pedido','<p>Registra un cliente y asigna existencias a por lo menos un producto para crear un pedido.</p>');
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Santo_Domingo'}).format(new Date());
 const orderId=next(db.orders,'PED');
 const tax=Number(db.company.tax);
 const products=new Map(available.map(product=>[product.id,product]));
 const options='<option value="">Seleccionar producto</option>'+available.map(product=>
  `<option value="${esc(product.id)}">${esc(product.name)}</option>`).join('');
 const rowHtml=`<tr><td><output data-code>—</output></td>
  <td><select data-product aria-label="Producto" required>${options}</select></td>
  <td><input data-quantity type="number" aria-label="Cantidad" value="1" min="1" step="1" required></td>
  <td><output data-price>—</output></td><td><output data-subtotal>—</output></td>
  <td><button type="button" data-remove-line aria-label="Quitar producto">Quitar</button></td></tr>`;
 let orderLines;
 const readLines=()=>Array.from(orderLines.rows,row=>({
  productId:row.querySelector('[data-product]').value, qty:row.querySelector('[data-quantity]').valueAsNumber,
 }));
 function updateAmounts(){
  const items=readLines().map(({productId,qty},index)=>{
   const row=orderLines.rows[index], product=products.get(productId);
   const hasQuantity=product&&Number.isSafeInteger(qty)&&qty>0;
   row.querySelector('[data-code]').textContent=product?(product.sku||product.id):'—';
   row.querySelector('[data-price]').textContent=product?money(product.price):'—';
   row.querySelector('[data-subtotal]').textContent=hasQuantity?money(lineSubtotal({price:product.price,qty})):'—';
   row.querySelector('[data-remove-line]').disabled=orderLines.rows.length===1;
   return {price:Number(product?.price??0),qty:hasQuantity?qty:0};
  });
  const {subtotal,total}=manualOrderTotals(items,tax);
  $('#orderTax').textContent=money((total-subtotal)/100);
  $('#orderTotal').textContent=money(total/100);
 }
 modal('Nuevo pedido',`<div class="order-fields">
  ${field('number','Número de pedido',orderId,'text','readonly')}
  ${choice('client','Cliente',[['','Seleccionar cliente'],...db.clients.map(client=>[client.id,client.name])])}
  ${field('date','Fecha',date,'date')}
 </div><div class="table order-lines"><table aria-label="Productos del pedido">
  <thead><tr><th>Código</th><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Subtotal</th><th>Acción</th></tr></thead>
  <tbody id="orderLines">${rowHtml}</tbody></table></div>
 <button type="button" id="addOrderLine">+ Agregar producto</button>
 <dl class="order-totals"><div><dt>ITBIS (${esc(tax)} %)</dt><dd><output id="orderTax"></output></dd></div>
  <div><dt>Monto total (DOP)</dt><dd><output id="orderTotal"></output></dd></div></dl>`,values=>{
  const customer=db.clients.find(client=>client.id===values.client);
  if(!customer) throw new Error('Selecciona un cliente válido.');
  registerManualOrder(db,{
   id:orderId, client:customer.name, clientId:customer.id, clientDoc:customer.doc, clientEmail:customer.email,
   date:values.date, tax, invoice:next(db.orders.filter(order=>order.invoice).map(order=>({id:order.invoice})),'FAC'),
   issued:date, company:{...db.company},
  },readLines());
 },{dialogClass:'order-editor',saveLabel:'Crear',clear:true,onReset:event=>{
  event.preventDefault();
  event.currentTarget.elements.client.value='';
  event.currentTarget.elements.date.value=date;
  orderLines.innerHTML=rowHtml;
  updateAmounts();
  event.currentTarget.elements.client.focus();
 }});
 orderLines=$('#orderLines');
 orderLines.oninput=updateAmounts;
 orderLines.onclick=event=>{
  const remove=event.target.closest('[data-remove-line]');
  if(!remove||remove.disabled) return;
  remove.closest('tr').remove();
  updateAmounts();
  $('#addOrderLine').focus();
 };
 $('#addOrderLine').onclick=()=>{
  orderLines.insertAdjacentHTML('beforeend',rowHtml);
  updateAmounts();
  orderLines.lastElementChild.querySelector('select').focus();
 };
 updateAmounts();
}
function settings(){const c=db.company;return '<div class="panels">'+card('Datos de la empresa','<p>Esta información aparece en el encabezado de las facturas.</p><form id="company">'+field('name','Nombre de la empresa',c.name)+fiscalField('info0',c.info0,'required')+['Teléfono','Correo','Dirección'].map((l,i)=>field('info'+(i+1),l,c['info'+(i+1)],i===1?'email':'text','')).join('')+field('tax','IVA por defecto (%)',c.tax,'number','required min="0" max="100" step=".01"')+field('note','Nota al pie de la factura',c.note,'text','')+'<button>Guardar cambios</button></form>')+card('Roles y permisos','<h3>Administrador</h3><p>Acceso a clientes, inventario, pedidos, facturación, cobros y configuración.</p><small>Los registros se guardan en la base de datos de NO NAME.</small>')+'</div>'}
const accountName = client => [client?.nombre, client?.apellido].filter(Boolean).join(' ');
const deliveryName = address => [address?.firstName, address?.lastName].filter(Boolean).join(' ');
const reference = order => '#' + order.id.slice(0,8).toUpperCase();
const formatDate = new Intl.DateTimeFormat('es-DO', {
 dateStyle:'medium', timeStyle:'short', timeZone:'America/Santo_Domingo',
});
const orderDate = order => formatDate.format(new Date(order.created_at));

async function readStoreRecords(source, columns, orderQuery, key){
 const records=[];
 const pageSize=100;
 for(let offset=0;;offset+=pageSize){
  const {data,error}=await orderQuery(adminClient.from(source).select(columns))
   .order(key).range(offset,offset+pageSize-1);
  if(error) throw error;
  records.push(...data);
  if(data.length<pageSize) return records;
 }
}

async function refreshStoreRecords(){
 if(storeData.clients.state==='refreshing'||storeData.orders.state==='refreshing') return;
 const sources=[
  [storeData.clients,'perfiles','id,nombre,apellido,telefono',req=>req.eq('rol','cliente').order('nombre').order('apellido')],
  [storeData.orders,'pedidos_cliente','*,pagos_tienda(id,fecha,monto,metodo,referencia,saldo)',req=>req.order('created_at',{ascending:false})],
 ];
 for(const [target] of sources) target.state='refreshing';
 render();
 const metadata=async()=>{
  try{
   const rows=[];
   for(let offset=0;;offset+=100){
    const {data,error}=await adminClient.rpc('directorio_clientes_tienda').order('id').range(offset,offset+99);
    if(error) throw error;
    rows.push(...data);
    if(data.length<100) break;
   }
   verification=rows;
  }catch{verification=[]}
 };
 await Promise.all([metadata(),...sources.map(async ([target,source,columns,sort,key='id'])=>{
  try{
   try{
    target.rows=await readStoreRecords(source,columns,sort,key);
    if(target===storeData.orders) webPaymentsEnabled=true;
   }catch(error){
    if(target!==storeData.orders||!missingSalesSchema(error)) throw error;
    target.rows=await readStoreRecords(source,'*',sort,key);
    webPaymentsEnabled=false;
   }
   target.state='ready';
  }catch{
   target.state='error';
  }
 })]);
 render();
}

function storeCustomer(order){
 const customer=storeData.clients.rows.find(entry=>entry.id===order.usuario_id);
 return accountName(customer)||deliveryName(order.direccion)||order.direccion?.email||'Cliente de la tienda';
}

function storeRecords(clients,matches,{preview=false}={}){
 const {rows,state}=clients?storeData.clients:storeData.orders;
 const loading=state==='loading'||state==='refreshing';
 const notice=loading?'<p role="status">Cargando registros de la tienda…</p>':
  state==='error'?'<p role="alert">No se pudieron cargar los registros de la tienda. Pulsa «Actualizar» para reintentar.</p>':'';
 const tools='<div class="toolbar"><button type="button" data-action="refreshStoreRecords" '+(loading?'disabled':'')+'>Actualizar</button></div>';
 const headers=clients?['Cliente','Teléfono','ID de cuenta']:['Pedido','Cliente','Unidades','Fecha','Estado','Total','Acciones'];
 const visibleRows=preview?rows.slice(0,5):rows;
 const records=clients
  ? visibleRows.filter(client=>matches(accountName(client),client.telefono)).map(client=>[
    esc(accountName(client)),esc(client.telefono||'—'),esc(client.id),
   ])
  : visibleRows.filter(order=>matches(reference(order),order.id,storeCustomer(order),order.direccion?.email)).map(order=>[
    esc(reference(order)),esc(storeCustomer(order)),(order.items??[]).reduce((sum,item)=>sum+Number(item.qty||0),0),
    esc(orderDate(order)),badge(orderStatusLabel(order.estado_pedido))+
      (order.metodo_pago?'<small>'+esc(paymentMethodLabel(order.metodo_pago))+'</small>':''),
    money(order.total),btn('viewStoreOrder','Ver pedido',order.id)+
      (!preview&&canEditOrderStatus(order)?btn('editStoreOrderStatus','Cambiar estado',order.id):''),
   ]);
 const summary=preview
  ? '<p><a href="#'+(clients?'clientes':'pedidos')+'">'+(clients?'Ver todos los clientes':'Ver todos los pedidos')+'</a></p>'
  : '';
 const title=clients?'Clientes registrados en la tienda':preview?'Pedidos recientes de la tienda':'Historial de pedidos de la tienda';
 return card(title,tools+notice+(state==='ready'||rows.length?table(headers,records):'')+summary);
}

function viewStoreOrder(order){
 const address=order.direccion??{};
 const delivery=[deliveryName(address),address.email,address.address,address.address2,address.province,address.zip,address.country]
  .filter(Boolean).map(esc).join('<br>');
 const lines=(order.items??[]).map(item=>[esc(item.name),esc(item.size),esc(item.qty),money(item.price)]);
 modal('Pedido '+reference(order),
  '<p>'+esc(storeCustomer(order))+' · '+esc(orderDate(order))+'</p>'+
  (order.metodo_pago?'<p>'+esc(paymentMethodLabel(order.metodo_pago))+' · '+esc(orderStatusLabel(order.estado_pedido))+'</p>':'')+
  table(['Producto','Talla','Cantidad','Precio unitario'],lines)+
  '<p><strong>Total: '+money(order.total)+'</strong></p>'+
  (delivery?'<h3>Datos de entrega</h3><p>'+delivery+'</p>':'')+
  '<small>Referencia: '+esc(order.id)+'</small>');
}

function editStoreOrderStatus(order){
 if(!canEditOrderStatus(order)) return;
 const options=manualOrderStatuses.map(([value,label])=>
  '<option value="'+value+'"'+(value===order.estado_pedido?' selected':'')+'>'+label+'</option>').join('');
 modal('Cambiar estado del pedido '+reference(order),
  '<p>'+esc(paymentMethodLabel(order.metodo_pago))+'</p><label>Estado<select name="status" required>'+options+'</select></label>',
  async ({status})=>{
   const {error}=await adminClient.rpc('actualizar_estado_pedido_simulado',{
    pedido:order.id, estado_actual:order.estado_pedido, nuevo_estado:status,
   });
   if(error) throw new Error('No se pudo cambiar el estado. Actualiza el historial e inténtalo de nuevo.');
   return ()=>{void refreshStoreRecords()};
  },{external:true});
}

function openSalesDocument(title,html){
 const dlg=$('dialog');
 if(dlg.open) dlg.close();
 modal(title,html);
 dlg.classList.add('nn-doc-dialog');
}
function filteredInvoices(){
 const manual=db.orders.filter(order=>order.invoice).map(order=>({
  ...manualInvoice(order,db), action:btn('view','Ver factura',order.id),
 }));
 const web=storeData.orders.rows.map(order=>({
  ...webInvoice(order,storeCustomer(order)), action:btn('webInvoice','Ver factura',order.id),
 }));
 return [...web,...manual].filter(invoice=>{
  if(filter&&filter!=='Todas'&&invoice.status!==filter) return false;
  if(!invoiceDates.from&&!invoiceDates.to) return true;
  const day=invoiceDay(invoice.issued);
  return day&&(!invoiceDates.from||day>=invoiceDates.from)&&(!invoiceDates.to||day<=invoiceDates.to);
 }).sort((a,b)=>String(b.issued).localeCompare(String(a.issued)));
}
function issuedInvoicesReport(){
 const invoices=filteredInvoices();
 const {state}=storeData.orders;
 const loading=state==='loading'||state==='refreshing';
 const rows=invoices.map(invoice=>[esc(invoice.number),esc(invoice.customer),documentDate(invoice.issued),documentMoney(invoice.total),
  documentMoney(invoice.paid),documentMoney(invoice.due),badge(invoice.status),invoice.action]);
 return `<form id="invoiceFilters" class="card report-filter report-controls" aria-label="Filtrar facturas por fecha">
   ${field('from','Desde',invoiceDates.from,'date','')}
   ${field('to','Hasta',invoiceDates.to,'date','')}
   <button type="submit">Aplicar filtros</button>
   <p id="invoiceFilterError" role="alert" hidden></p>
  </form>
  <div class="toolbar invoice-toolbar">
   <span>Facturas de tienda y administración</span>
   <select id="filter" aria-label="Estado">${select(['Todas','Pendiente','Parcial','Pagada','Sin registro de pago'],filter)}</select>
   <button type="button" data-action="printInvoices"${state!=='ready'||!invoices.length?' disabled':''}>Imprimir facturas filtradas</button>
   <button type="button" data-action="refreshStoreRecords"${loading?' disabled':''}>Actualizar</button>
  </div>
  ${loading?'<p role="status">Cargando facturas de la tienda.</p>':state==='error'?'<p role="alert">No se pudo cargar el historial completo. Pulsa «Actualizar» para reintentar.</p>':''}
  <section id="invoiceResults" aria-label="Facturas emitidas" tabindex="-1">
   ${table(['Factura','Cliente','Fecha','Total','Pagado','Saldo','Estado','Acciones'],rows)}
  </section>`;
}
function directoryReport(){
 const directory=clientDirectory(db,storeData.clients.rows,storeData.orders.rows,verification,filter,query);
 const report=renderDirectory(directory,table);
 directoryCsv=report.csv;
 const states=[storeData.clients.state,storeData.orders.state];
 const message=states.includes('error')?'No se pudieron actualizar todos los datos de la tienda.':
  states.some(state=>state!=='ready')?'Cargando datos de clientes y pedidos…':'';
 return '<div class="toolbar report-controls">'+btn('refreshStoreRecords','Actualizar')+
  btn('exportDirectory','Descargar CSV')+'<button type="button" data-sale-print>Imprimir / Guardar PDF</button></div>'+
  (message?'<p role="status">'+esc(message)+'</p>':'')+report.html;
}
function openWebPayment(){
 if(!webPaymentsEnabled||storeData.orders.state!=='ready'){
  return modal('Registrar pago de tienda','<p>Los pagos de tienda aún no están disponibles. Actualiza los datos y comprueba la activación del registro de pagos en Supabase.</p>');
 }
 const pending=storeData.orders.rows.filter(order=>webInvoice(order).due>0);
 if(!pending.length) return modal('Registrar pago de tienda','<p>No hay facturas de tienda con saldo pendiente.</p>');
 let request;
 modal('Registrar pago de tienda',
  choice('pedido','Factura',pending.map(order=>[order.id,webInvoice(order).number+' · '+storeCustomer(order)+' · '+documentMoney(webInvoice(order).due)]))+
  choice('metodo','Método',['Efectivo','Tarjeta','Transferencia'].map(method=>[method,method]))+
  field('monto','Monto (DOP)','','number','required min=".01" step=".01"')+field('referencia','Referencia','','text','maxlength="120"'),
  async values=>{
   const payload=JSON.stringify(values);
   if(request?.payload!==payload) request={payload,id:crypto.randomUUID()};
   const {data,error}=await adminClient.rpc('registrar_pago_tienda',{
    solicitud:request.id,pedido:values.pedido,importe:Number(values.monto),forma:values.metodo,referencia_pago:values.referencia,
   });
   if(error) throw new Error('No se pudo registrar el pago. Verifica el monto y el saldo antes de reintentar.');
   const {data:payment}=await adminClient.from('pagos_tienda')
    .select('id,fecha,monto,metodo,referencia,saldo').eq('id',data).maybeSingle();
   const order=pending.find(entry=>entry.id===values.pedido);
   void refreshStoreRecords();
   return ()=>payment ? openSalesDocument('Comprobante de pago',receiptView(webInvoice(order,storeCustomer(order)),payment))
    : modal('Pago registrado','<p>El pago quedó guardado. Usa Actualizar para ver el comprobante.</p>');
  },{external:true});
}
function reports(){
 const views=[['inventory','Inventario'],['sales','Ventas y pedidos'],['invoices','Facturas emitidas']];
 const tabs='<div class="report-tabs report-controls" role="group" aria-label="Tipo de reporte">'+views.map(([id,label])=>
  '<button type="button" data-action="selectReport" data-id="'+id+'" aria-pressed="'+(reportType===id)+'">'+label+'</button>').join('')+'</div>';
 if(reportType==='invoices') return tabs+issuedInvoicesReport();
 const report=renderReport(reportType,db,storeData.orders,reportFilters,{esc,table,money});
 reportCsv=report.csv;
 return tabs+report.html;
}

function listing(){
 let tools='',heads,rows;
 const search=placeholder=>'<input id="search" aria-label="Buscar" placeholder="'+placeholder+'" value="'+esc(query)+'">';
 const matches=(...parts)=>parts.join(' ').toLowerCase().includes(query.toLowerCase());
 if(page==='clientes'){
 tools=search('Buscar cliente, documento, teléfono o correo')+'<select id="filter" aria-label="Estado de cliente">'+select(['Todos','Activos','Con saldo'],filter)+'</select>'+btn('client','＋ Nuevo cliente');heads=['Cliente','Documento','Contacto','Dirección','Registrado','Acciones'];
 rows=db.clients.filter(c=>matches(c.name,c.doc,c.email,c.phone)).map(c=>[esc(c.name),esc(c.doc),esc(c.email)+'<small>'+esc(c.phone)+'</small>',esc(c.address),c.date,btn('client','Editar',c.id)+btn('deleteClient','Eliminar',c.id)]);
 }else if(page==='productos'){
 tools=search('Buscar producto o código')+'<select id="filter" aria-label="Categoría">'+select(['Todas las categorías',...new Set(db.products.map(p=>p.category))],filter)+'</select>'+btn('product','＋ Nuevo producto');heads=['Producto','Categoría','Precio (DOP)','Existencia','Estado de stock','Acciones'];
 rows=db.products.filter(p=>matches(p.name,p.id,p.sku)&&(!filter||filter==='Todas las categorías'||p.category===filter)).map(p=>[esc(p.name)+'<small>'+esc(p.sku||p.id)+'</small>',esc(p.category),money(p.price),p.stock,badge(p.stock<=minimumStock(p)?'Stock bajo':'Disponible'),btn('product','Editar / Stock',p.id)+btn('deleteProduct','Eliminar',p.id)]);
 }else if(page==='pedidos'){
 tools=search('Buscar por pedido o cliente')+'IVA aplicado: '+esc(db.company.tax)+'%'+btn('order','＋ Nuevo pedido');heads=['Pedido','Cliente','Ítems','Fecha','Estado','Total','Acciones'];
 rows=db.orders.filter(o=>matches(o.id,o.client)).map(o=>[esc(o.id),esc(o.client),o.qty,esc(o.date),badge(o.invoice?'Facturado':'Pendiente'),money(o.total/100),btn('viewManualOrder','Ver pedido',o.id)+(o.invoice?'':btn('invoice','Facturar',o.id))]);
 }else{
 tools='Registra cobros contra facturas pendientes o parciales.'+btn('payment','＋ Registrar pago');heads=['Pago','Factura','Cliente','Método','Referencia','Fecha','Monto','Acciones'];
 rows=db.payments.map(p=>[p.id,p.invoice,esc(db.orders.find(o=>o.invoice===p.invoice)?.client),badge(p.method),esc(p.ref),esc(p.date),money(p.cents/100),btn('receipt','Ver comprobante',p.id)+btn('deletePayment','Eliminar',p.id)]);
 for(const order of storeData.orders.rows){
  const invoice=webInvoice(order,storeCustomer(order));
  for(const p of order.pagos_tienda??[]) rows.push([esc(p.id),esc(invoice.number),esc(invoice.customer),badge(p.metodo),esc(p.referencia),documentDate(p.fecha),documentMoney(p.monto),btn('webReceipt','Ver comprobante',p.id)]);
 }
 }
 let records=table(heads,rows);
 if(page==='clientes'){
  tools='<div class="report-controls toolbar">'+tools+'</div>';
  return tools+directoryReport()+'<section class="report-controls"><h2>Gestionar clientes manuales</h2>'+records+'</section>';
 }
 if(page==='pedidos') records='<div style="display:grid;gap:16px">'+storeRecords(false,matches)+card('Pedidos creados desde administración',records)+'</div>';
 if(page==='pagos') records='<div class="toolbar">'+btn('webPayment','Registrar pago de tienda')+btn('refreshStoreRecords','Actualizar')+'</div>'+records;
 return '<div class="toolbar">'+tools+'</div>'+records;
}
function render(){
 document.body.classList.toggle('printing-report',page==='clientes'||(page==='reportes'&&reportType!=='invoices'));
 $('nav').innerHTML=Object.entries(pages).map(([id,name],i)=>'<a class="'+(page===id?'active':'')+'" href="#'+id+'"><span aria-hidden="true">'+icons[i]+'</span>'+name+'</a>').join('');
 $('#title').textContent=titles[page];$('#content').innerHTML=page==='panel'?dashboard():page==='configuracion'?settings():page==='reportes'?reports():listing();
 if($('#reportFilters'))$('#reportFilters').onsubmit=event=>{
  event.preventDefault();
  for(const [name,value] of new FormData(event.currentTarget)) reportFilters[name]=value;
  render();
  $('#reportDocument').focus();
 };
 const invoiceForm=$('#invoiceFilters');
 if(invoiceForm){
  const printButton=$('[data-action="printInvoices"]');
  const canPrint=!printButton.disabled;
  invoiceForm.oninput=()=>{
   const dates=new FormData(invoiceForm);
   printButton.disabled=!canPrint||dates.get('from')!==invoiceDates.from||dates.get('to')!==invoiceDates.to;
   $('#invoiceFilterError').hidden=true;
  };
  invoiceForm.onsubmit=event=>{
   event.preventDefault();
   const {from,to}=Object.fromEntries(new FormData(invoiceForm));
   if(from&&to&&from>to){
    const error=$('#invoiceFilterError');
    error.textContent='La fecha «Hasta» debe ser igual o posterior a «Desde».';
    error.hidden=false;
    invoiceForm.elements.to.focus();
    return;
   }
   invoiceDates={from,to};
   render();
   $('#invoiceResults').focus();
  };
 }
 if($('#search'))$('#search').oninput=e=>{query=e.target.value;const pos=e.target.selectionStart;render();$('#search').focus();$('#search').setSelectionRange(pos,pos)};
 if($('#filter'))$('#filter').onchange=e=>{filter=e.target.value;render()};
 const companyForm=$('#company');
 if(companyForm){
  const fiscal=companyForm.elements.info0;
  bindFiscalDocument(fiscal);
  companyForm.onsubmit=async event=>{
   event.preventDefault();
   validateFiscalDocument(fiscal);
   if(!fiscal.reportValidity()) return;
   const values=Object.fromEntries(new FormData(companyForm));
   await change(()=>db.company=values);
   alert('Configuración guardada.');
  };
 }
}
async function change(fn){const before=structuredClone(db);try{fn();await persist();render()}catch(err){db=before;throw err}}

function modal(title,html,submit,{external=false,productEditor=false,dialogClass,saveLabel='Guardar',clear=false,onReset}={}){
 const dlg=$('dialog');$('#editor h2').textContent=title;$('#fields').innerHTML=html;$('#feedback').textContent='';$('#save').hidden=!submit;$('#cancel').textContent=submit?'Cancelar':'Cerrar';
 dlg.classList.remove('nn-doc-dialog','order-editor');
 if(dialogClass) dlg.classList.add(dialogClass);
 dlg.classList.toggle('product-editor',productEditor);
 $('#save').textContent=saveLabel;
 $('#clearEditor').hidden=!clear;
 const fiscal=$('#fields [data-fiscal-document]');
 if(fiscal) bindFiscalDocument(fiscal);
 $('#editor').onreset=event=>{
  $('#feedback').textContent='';
  if(onReset) onReset(event);
  else $('#fields input')?.focus();
 };
 $('#editor').onsubmit=async e=>{e.preventDefault();if(!submit)return;
 if(fiscal&&!validateFiscalDocument(fiscal)){fiscal.reportValidity();return;}
 const values=Object.fromEntries(new FormData(e.target));$('#save').disabled=true;
 try{
  let show;
  if(external) show=await submit(values);
  else await change(()=>{show=submit(values)});
  dlg.close();
  show?.();
 }catch(err){$('#feedback').textContent=err.message}finally{$('#save').disabled=false}};
 dlg.showModal();
}
$('#cancel').onclick=()=>$('dialog').close();
function salesAction(e){
 const b=e.target.closest('[data-action]');if(!b)return;
 const {action,id}=b.dataset;
 if(action==='exportDirectory'){
  if(directoryCsv) downloadReportCsv(directoryCsv,'NO-NAME-clientes-'+today()+'.csv');
 }else if(action==='webInvoice'){
  const order=storeData.orders.rows.find(entry=>entry.id===id);
  if(order) openSalesDocument('Factura de venta',invoiceView(webInvoice(order,storeCustomer(order))));
 }else if(action==='webReceipt'){
  const order=storeData.orders.rows.find(entry=>entry.pagos_tienda?.some(payment=>payment.id===id));
  if(order) openSalesDocument('Comprobante de pago',receiptView(webInvoice(order,storeCustomer(order)),order.pagos_tienda.find(payment=>payment.id===id)));
 }else if(action==='receipt'){
  const payment=db.payments.find(entry=>entry.id===id);
  const order=payment&&db.orders.find(entry=>entry.invoice===payment.invoice);
  if(order) openSalesDocument('Comprobante de pago',receiptView(manualInvoice(order,db),manualReceipt(payment,order,db)));
 }else if(action==='webPayment'){
  openWebPayment();
 }else if(action==='selectReport'){
  reportType=id;
  render();
  $('#content [aria-pressed="true"]').focus();
 }else if(action==='printReport'){
  window.print();
 }else if(action==='printInvoices'){
  if(!b.disabled&&storeData.orders.state==='ready') printInvoices(filteredInvoices());
 }else if(action==='exportReport'){
  if(reportCsv) downloadReportCsv(reportCsv,'NO-NAME-'+(reportType==='inventory'?'inventario':'ventas-y-pedidos')+'-'+today()+'.csv');
 }else if(action==='refreshStoreRecords'){
  void refreshStoreRecords();
 }else if(action==='refreshInventory'){
  location.reload();
 }else if(action==='viewStoreOrder'){
  const order=storeData.orders.rows.find(entry=>entry.id===id);
  if(order) viewStoreOrder(order);
 }else if(action==='editStoreOrderStatus'){
  const order=storeData.orders.rows.find(entry=>entry.id===id);
  if(order) editStoreOrderStatus(order);
 }else if(action==='client'){
 const c=db.clients.find(x=>x.id===id)||{};
 modal(id?'Editar cliente':'Nuevo cliente',field('name','Nombre',c.name)+fiscalField('doc',c.doc)+field('email','Correo',c.email,'email','')+field('phone','Teléfono',c.phone,'tel','')+field('address','Dirección',c.address,'text','')
  +field('type','Tipo de cliente',c.type,'text','maxlength="80"')
  +'<label>Estado<select name="active"><option value="Sí">Activo</option><option value="No" '+(c.active==='No'?'selected':'')+'>Inactivo</option></select></label>',v=>{if(!id)db.clients.push(c);Object.assign(c,v,{id:id||next(db.clients.filter(x=>x!==c),'CLI'),date:c.date||today()})});
 }else if(action==='product'){
 editProduct(id);
 }else if(action==='order'){
 newOrder();
 }else if(action==='viewManualOrder'){
  const order=db.orders.find(entry=>entry.id===id);
  if(order){
   const rows=manualOrderItems(order).map(item=>[esc(item.code||'—'),esc(item.name),esc(item.qty),money(item.price),
    money(order.items?lineSubtotal(item):order.subtotal/100)]);
   modal('Pedido '+order.id,'<p>'+esc(order.client)+' · '+documentDate(order.date)+'</p>'+
    table(['Código','Producto','Cantidad','Precio unitario','Subtotal'],rows)+
    '<p><strong>Monto total '+money(order.total/100)+'</strong></p>',null,{dialogClass:'order-editor'});
  }
 }else if(action==='invoice'){
 const o=db.orders.find(x=>x.id===id);modal('Emitir factura','<p>'+esc(o.client)+' · '+money(o.total/100)+'</p>',()=>{o.invoice=next(db.orders.filter(x=>x.invoice).map(x=>({id:x.invoice})),'FAC');o.issued=today();o.company={...db.company}});
 }else if(action==='view'){
 const o=db.orders.find(x=>x.id===id);
 if(o) openSalesDocument('Factura de venta',invoiceView(manualInvoice(o,db)));
 }else if(action==='payment'){
 const pending=db.orders.filter(o=>o.invoice&&balance(o)>0);if(!pending.length)return modal('Registrar pago','<p>No hay facturas con saldo pendiente.</p>');
 modal('Registrar pago',choice('invoice','Factura',pending.map(o=>[o.invoice,o.invoice+' · '+o.client+' · '+money(balance(o)/100)]))+choice('method','Método',['Efectivo','Tarjeta','Transferencia'].map(x=>[x,x]))+field('amount','Monto (DOP)','','number','required min=".01" step=".01"')+field('ref','Referencia','','text',''),v=>{
 const cents=Math.round(Number(v.amount)*100);if(cents<=0||cents>balance(pending.find(o=>o.invoice===v.invoice)))throw Error('Ingresa un monto dentro del saldo pendiente.');
 const order=pending.find(o=>o.invoice===v.invoice);
 const payment={id:next(db.payments,'PAG'),invoice:v.invoice,method:v.method,ref:v.ref,cents,date:today(),saldo:(balance(order)-cents)/100};
 db.payments.push(payment);
 return ()=>openSalesDocument('Comprobante de pago',receiptView(manualInvoice(order,db),manualReceipt(payment,order,db)))});
 }else{
 const list={deletePayment:'payments',deleteClient:'clients',deleteProduct:'products'}[action];
 if(list)modal('Eliminar registro','<p>¿Eliminar '+esc(id)+'?</p>',()=>{db[list]=db[list].filter(x=>x.id!==id)});
 }
}
$('#content').onclick=salesAction;
$('#fields').onclick=salesAction;

async function initializeAdmin(){
 try{
  const profile=await current();
  if(profile?.rol!=='admin'){location.replace('index.html#login');return}
  const client=await backend();
  const {data,error}=await client.from('administracion').select('datos,version').eq('id',1).single();
  if(error)throw error;
  db=data.datos;version=data.version;
  adminClient=client;
  $('#login').hidden=true;$('#shell').hidden=false;route();
  void refreshStoreRecords();
  client.auth.onAuthStateChange(event=>{
   if(event==='SIGNED_OUT')location.replace('index.html#login');
  });
 }catch{
  location.replace('index.html#login');
 }
}
initializeAdmin();
