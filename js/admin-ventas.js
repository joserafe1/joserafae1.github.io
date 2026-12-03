import { esc, money, webInvoice } from './documentos-venta.js';

export function manualOrderItems(order) {
  return order.items ?? [{
    productId:order.productId, code:order.productId, name:order.product,
    qty:Number(order.qty), price:Number(order.subtotal) / (Number(order.qty) || 1) / 100,
  }];
}

export function manualOrderTotals(items, tax) {
  const qty = items.reduce((total, item) => total + item.qty, 0);
  const subtotal = items.reduce((total, item) => total + Math.round(item.price * 100) * item.qty, 0);
  return { qty, subtotal, total:subtotal + Math.round(subtotal * tax / 100) };
}

export function registerManualOrder(db, order, selections) {
  const products = new Map(db.products.map(product => [product.id, product]));
  const requested = new Map();
  const items = selections.map(({productId, qty}) => {
    const product = products.get(productId);
    if (!product || !Number.isSafeInteger(qty) || qty < 1) throw new Error('Selecciona un producto y una cantidad válida en cada línea.');
    const quantity = (requested.get(productId) ?? 0) + qty;
    if (quantity > product.stock) throw new Error('La cantidad supera las existencias disponibles de ' + product.name + '.');
    requested.set(productId, quantity);
    return {productId, code:product.sku || productId, name:product.name, qty, price:Number(product.price)};
  });
  if (!items.length) throw new Error('Agrega al menos un producto.');
  const totals = manualOrderTotals(items, order.tax);
  if (!Number.isSafeInteger(totals.total)) throw new Error('El monto del pedido está fuera del rango admitido.');
  for (const [id, quantity] of requested) products.get(id).stock -= quantity;
  db.orders.push({...order, ...totals, items});
}

export function manualInvoice(order, db) {
  const client = db.clients.find(entry => entry.id === order.clientId) ||
    (order.clientId ? undefined : db.clients.find(entry => entry.name === order.client));
  const paid = db.payments.filter(payment => payment.invoice === order.invoice)
    .reduce((sum, payment) => sum + payment.cents, 0);
  const issuer = order.company ?? db.company;
  return {
    number:order.invoice, issued:order.issued, orderId:order.id, issuer:issuer.name, issuerDoc:issuer.info0,
    customer:order.client, customerDoc:order.clientDoc ?? client?.doc, email:order.clientEmail ?? client?.email,
    subtotal:order.subtotal / 100, tax:(order.total - order.subtotal) / 100, total:order.total / 100,
    paid:paid / 100, due:Math.max(0, order.total - paid) / 100,
    status:paid >= order.total ? 'Pagada' : paid ? 'Parcial' : 'Pendiente',
    items:manualOrderItems(order),
  };
}

export function manualReceipt(payment, order, db) {
  let balance = order.total;
  for (const entry of db.payments) {
    if (entry.invoice === payment.invoice) balance -= entry.cents;
    if (entry.id === payment.id) break;
  }
  return { id:payment.id, fecha:payment.date, monto:payment.cents / 100,
    metodo:payment.method, referencia:payment.ref, saldo:payment.saldo ?? Math.max(0,balance) / 100 };
}

export function clientDirectory(db, profiles, orders, verification, filter, query) {
  const names = new Map();
  for (const client of db.clients) names.set(client.name, (names.get(client.name) || 0) + 1);
  const manual = db.clients.map(client => ({
    id:client.id, name:client.name, doc:client.doc, phone:client.phone, email:client.email,
    address:client.address, type:client.type || 'Directorio manual', active:client.active === undefined ? null : client.active !== 'No',
    balance:db.orders.filter(order => order.invoice && (order.clientId === client.id ||
      (!order.clientId && names.get(client.name) === 1 && order.client === client.name)))
      .reduce((sum, order) => sum + manualInvoice(order,db).due, 0),
  }));
  const metadata = new Map(verification.map(client=>[client.id,client]));
  const web = profiles.map(client => {
    const history = orders.filter(order => order.usuario_id === client.id);
    const address = history[0]?.direccion ?? {};
    const profile = metadata.get(client.id);
    const invoices = history.map(order => webInvoice(order));
    return {
      id:client.id, name:[client.nombre,client.apellido].filter(Boolean).join(' '),
      doc:history.find(order=>order.direccion?.documento)?.direccion.documento,
      phone:client.telefono, email:profile?.email || address.email,
      address:[address.address,address.address2,address.province,address.zip,address.country].filter(Boolean).join(', '),
      type:'Tienda web', active:profile?.activo ?? null,
      balance:invoices.some(invoice=>invoice.due===null) ? null : invoices.reduce((sum,invoice)=>sum+invoice.due,0),
    };
  });
  const all = [...web,...manual];
  const entries = all.filter(client => (filter !== 'Activos' || client.active === true) &&
    (filter !== 'Con saldo' || client.balance > 0) &&
    [client.id,client.name,client.doc,client.phone,client.email,client.address,client.type].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return { all, entries };
}

export function renderDirectory(directory, table) {
  const columns = ['Código','Nombre / Razón social','RNC / Cédula','Teléfono','Correo','Dirección','Tipo','Estado','Saldo pendiente'];
  const values = directory.entries.map(client=>[
    client.id,client.name,client.doc||'—',client.phone||'—',client.email||'—',client.address||'—',client.type,
    client.active===null?'Sin verificar':client.active?'Activo':'Inactivo',client.balance??'No registrado',
  ]);
  const active = directory.all.filter(client=>client.active===true).length;
  const balance = directory.all.reduce((sum,client)=>sum+Math.round((client.balance??0)*100),0)/100;
  return {
    csv:[['NO NAME · Listado de clientes'],['Registrados','Activos','Saldo pendiente conocido (DOP)'],
      [directory.all.length,active,balance],[],columns,...values],
    html:`<article id="reportDocument" class="card report-document">
      <div class="report-heading"><div><strong>NO·NAME</strong><h2>Listado de clientes</h2></div></div>
      <div class="report-metrics"><div><small>Registrados</small><strong>${directory.all.length}</strong></div>
      <div><small>Activos</small><strong>${active}</strong></div>
      <div><small>Saldo pendiente conocido</small><strong>${money(balance)}</strong></div></div>
      ${table(columns,values.map(row=>[...row.slice(0,8).map(esc),typeof row[8]==='number'?money(row[8]):esc(row[8])]))}
    </article>`,
  };
}
