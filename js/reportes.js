import { webInvoice } from './documentos-venta.js';

const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santo_Domingo', year: 'numeric', month: '2-digit', day: '2-digit' });
const displayDate = value => value ? value.split('-').reverse().join('/') : '';
const orderDay = value => dayFormat.format(new Date(value));
const compare = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });
const sum = (rows, read) => rows.reduce((total, row) => total + read(row), 0);
const cents = value => Math.round(Number(value) * 100);

export const reportFilters = {
  category: '', stock: '', search: '', sort: 'name', direction: 'asc', from: '', to: '',
};

export const minimumStock = product => product.minStock ?? 4;
const stockState = (quantity, minimum) => quantity === null ? 'Sin control de stock' :
  quantity === 0 ? 'Agotado' : quantity <= minimum ? 'Existencia baja' : 'Disponible';

const inventoryName = name => String(name ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
function inventoryKey(row) {
  const category = inventoryName(row.category);
  return JSON.stringify([category === 'colección principal' ? 'camisetas' : category, inventoryName(row.name)]);
}

function inventoryRows(products, catalog) {
  const manual = products.map(product => ({
    code: product.sku || product.id, name: product.name, category: product.category,
    stock: Number(product.stock), minimum: minimumStock(product),
  }));
  const online = catalog.map(product => ({
    code: product.sku, name: product.nombre,
    category: product.sku.startsWith('img/camisetas/') ? 'Camisetas' :
      product.sku.startsWith('img/pantalones/') ? 'Pantalones' : 'Colección principal',
    stock: null,
  }));
  const linkedRows = new Set();
  const linkedCodes = new Set();
  const catalogCodes = new Set(online.map(row => row.code));
  const catalogCounts = new Map();
  const manualMatches = new Map();
  for (const row of online) {
    const key = inventoryKey(row);
    catalogCounts.set(key, (catalogCounts.get(key) ?? 0) + 1);
  }
  // El SKU tiene prioridad. Los registros antiguos se enlazan solo si la coincidencia es única.
  for (const row of manual) {
    const key = inventoryKey(row);
    manualMatches.set(key, manualMatches.has(key) ? null : row);
    if (catalogCodes.has(row.code)) {
      linkedRows.add(row);
      linkedCodes.add(row.code);
    }
  }
  for (const entry of online) {
    if (linkedCodes.has(entry.code) || !inventoryName(entry.name)) continue;
    const key = inventoryKey(entry);
    const row = manualMatches.get(key);
    if (!row || catalogCounts.get(key) !== 1 || linkedRows.has(row)) continue;
    row.catalogCode = entry.code;
    linkedRows.add(row);
    linkedCodes.add(entry.code);
  }
  return [...manual, ...online.filter(row => !linkedCodes.has(row.code))]
    .map(row => ({ ...row, state: stockState(row.stock, row.minimum) }));
}

function inventoryReport(db, catalog, filters) {
  const rows = inventoryRows(db.products, catalog);
  const term = filters.search.toLocaleLowerCase('es').trim();
  const visible = rows.filter(row =>
    (!filters.category || row.category === filters.category) &&
    (!filters.stock || row.state === filters.stock) &&
    (!term || [row.name, row.code, row.category, row.catalogCode ?? ''].some(value => String(value).toLocaleLowerCase('es').includes(term))));
  const direction = filters.direction === 'desc' ? -1 : 1;
  visible.sort((a, b) => {
    if (filters.sort === 'stock' && (a.stock === null || b.stock === null)) {
      return Number(a.stock === null) - Number(b.stock === null);
    }
    return direction * (filters.sort === 'stock' ? a.stock - b.stock : compare(a[filters.sort], b[filters.sort]));
  });
  return { rows: visible, categories: [...new Set(rows.map(row => row.category))].sort(compare) };
}

function salesReport(db, online, filters) {
  const productsById = new Map(db.products.map(product => [product.id, product]));
  const payments = new Map();
  for (const payment of db.payments) {
    payments.set(payment.invoice, (payments.get(payment.invoice) || 0) + Number(payment.cents));
  }
  const manual = db.orders.map(order => {
    const current = productsById.get(order.productId) ?? db.products.find(product => product.name === order.product);
    const received = order.invoice ? payments.get(order.invoice) || 0 : 0;
    const total = Number(order.total);
    const pending = Math.max(0, total - received);
    return {
      id: order.id, date: order.date, total, received, pending, source: 'Administración',
      status: !order.invoice ? 'Sin facturar' : pending === 0 ? 'Pagado' : received ? 'Parcial' : 'Pendiente',
      lines: [{
        code: order.productId || current?.id || '', name: order.product, quantity: Number(order.qty),
        amount: Number(order.subtotal),
      }],
    };
  });
  const checkout = online.map(order => {
    const invoice = webInvoice(order);
    return ({
    id: '#' + order.id.slice(0, 8).toUpperCase(), date: orderDay(order.created_at), total: cents(order.total),
    received: cents(invoice.paid ?? 0), pending: cents(invoice.due ?? 0), source: 'Tienda', status: invoice.status,
    lines: (order.items ?? []).map(item => ({
      code: item.img || '', name: item.name, quantity: Number(item.qty), amount: cents(item.price) * Number(item.qty),
    })),
    });
  });
  const rows = [...checkout, ...manual]
    .filter(order => (!filters.from || order.date >= filters.from) && (!filters.to || order.date <= filters.to))
    .sort((a, b) => compare(b.date, a.date) || compare(b.id, a.id));
  const products = new Map();
  const days = new Map();
  for (const order of rows) {
    days.set(order.date, (days.get(order.date) || 0) + order.total);
    for (const line of order.lines) {
      const key = line.code || line.name;
      const entry = products.get(key) ?? { ...line, quantity: 0, amount: 0 };
      entry.quantity += line.quantity;
      entry.amount += line.amount;
      products.set(key, entry);
    }
  }
  return {
    rows, total: sum(rows, order => order.total), paid: sum(rows, order => order.received),
    pending: sum(rows, order => order.pending),
    unconfirmed: sum(rows.filter(order => order.status === 'Sin registro de pago'), order => order.total),
    products: [...products.values()].sort((a, b) => b.quantity - a.quantity || b.amount - a.amount || compare(a.name, b.name)),
    days: [...days].slice(0, 12).reverse(),
  };
}

const metric = (label, value) => `<div><small>${label}</small><strong>${value}</strong></div>`;
const option = (value, label, selected, esc) =>
  `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
const input = (label, name, type, value, esc) =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}"></label>`;
const dropdown = (label, name, items, value, esc) =>
  `<label>${label}<select name="${name}">${items.map(([key, text]) => option(key, text, value, esc)).join('')}</select></label>`;
const headings = {
  inventory: ['Código', 'Producto', 'Categoría', 'Cantidad disponible', 'Estado'],
  products: ['Código', 'Producto', 'Unidades', 'Importe de productos (DOP)'],
  orders: ['Pedido', 'Fecha', 'Origen', 'Unidades', 'Estado del pago', 'Total (DOP)'],
};

function inventoryView(db, catalog, filters, ui) {
  const { esc, table } = ui;
  const { rows, categories } = inventoryReport(db, catalog, filters);
  const filtersHtml = input('Buscar producto', 'search', 'search', filters.search, esc) +
    dropdown('Categoría', 'category', [['', 'Todas'], ...categories.map(category => [category, category])], filters.category, esc) +
    dropdown('Existencia', 'stock', [['', 'Todos'], ...['Disponible', 'Existencia baja', 'Agotado', 'Sin control de stock'].map(state => [state, state])], filters.stock, esc) +
    dropdown('Ordenar por', 'sort', [['name', 'Nombre'], ['code', 'Código'], ['category', 'Categoría'], ['stock', 'Cantidad']], filters.sort, esc) +
    dropdown('Orden', 'direction', [['asc', 'Ascendente'], ['desc', 'Descendente']], filters.direction, esc);
  const values = rows.map(row => [row.code, row.name, row.category, row.stock ?? '—', row.state]);
  const display = values.map(([code, name, category, stock, state]) => [
    esc(code), esc(name), esc(category), esc(stock),
    `<span class="badge" data-stock="${state === 'Agotado' ? 'out' : state === 'Existencia baja' ? 'low' : 'other'}">${esc(state)}</span>`,
  ]);
  return {
    filtersHtml,
    title: 'Reporte de inventario',
    period: 'Al ' + displayDate(dayFormat.format(new Date())),
    body: `<div class="report-metrics">${metric('Productos', rows.length)}
      ${metric('Unidades en inventario', sum(rows, row => row.stock ?? 0))}
      ${metric('Existencia baja', rows.filter(row => row.state === 'Existencia baja').length)}
      ${metric('Agotados', rows.filter(row => row.state === 'Agotado').length)}</div>
      <p>Los productos con existencias iguales o inferiores a su stock mínimo aparecen con existencia baja. «Sin control de stock» indica productos del catálogo web sin una cantidad registrada en inventario.</p>
      ${table(headings.inventory, display)}`,
    csv: [headings.inventory, ...values],
  };
}

function salesView(db, online, filters, ui) {
  const { esc, table, money } = ui;
  const filtersHtml = input('Desde', 'from', 'date', filters.from, esc) +
    input('Hasta', 'to', 'date', filters.to, esc);
  const title = 'Reporte de ventas y pedidos';
  const period = filters.from && filters.to ? `Del ${displayDate(filters.from)} al ${displayDate(filters.to)}` :
    filters.from ? 'Desde ' + displayDate(filters.from) : filters.to ? 'Hasta ' + displayDate(filters.to) : 'Todo el historial';
  if (filters.from && filters.to && filters.from > filters.to) {
    return { title, period, filtersHtml, body: '<p role="alert">La fecha inicial debe ser anterior o igual a la final.</p>', csv: null };
  }
  const report = salesReport(db, online, filters);
  const totals = [report.rows.length, report.total / 100, report.paid / 100, report.pending / 100, report.unconfirmed / 100];
  const labels = ['Pedidos', 'Monto total (DOP)', 'Pagado registrado (DOP)', 'Pendiente identificado (DOP)', 'Sin registro de pago (DOP)'];
  const products = report.products.map(row => [row.code || '—', row.name, row.quantity, row.amount / 100]);
  const orders = report.rows.map(row => [row.id, displayDate(row.date), row.source,
    sum(row.lines, line => line.quantity), row.status, row.total / 100]);
  const max = report.days.reduce((n, [, amount]) => Math.max(n, amount), 1);
  const chart = report.days.length ? `<ul class="report-bars">${report.days.map(([day, amount]) =>
    `<li><span>${displayDate(day)}</span><meter max="${max}" value="${amount}" aria-hidden="true"></meter><strong>${money(amount / 100)}</strong></li>`).join('')}</ul>` :
    '<p>Sin actividad en este período.</p>';
  return {
    title, period, filtersHtml,
    body: `<div class="report-metrics">${totals.map((value, index) => metric(labels[index], index ? money(value) : value)).join('')}</div>
      <p>Los pedidos web se incluyen en el saldo pendiente cuando el registro de pagos está disponible. El importe por producto se calcula antes de impuestos adicionales del pedido.</p>
      <section class="report-block"><h3>Importe de pedidos por día</h3><p>Hasta los últimos 12 días con actividad del período.</p>${chart}</section>
      <section class="report-block"><h3>Productos más vendidos</h3>${table(headings.products, products.map(row => [...row.slice(0, 3).map(esc), money(row[3])]))}</section>
      <section class="report-block"><h3>Detalle de pedidos</h3>${table(headings.orders, orders.map(row => [...row.slice(0, 5).map(esc), money(row[5])]))}</section>`,
    csv: [labels, totals, [], ['Productos más vendidos'], headings.products, ...products, [], ['Detalle de pedidos'], headings.orders, ...orders],
  };
}

export function renderReport(type, db, source, filters, ui) {
  const { rows, state } = source;
  const report = type === 'inventory' ? inventoryView(db, rows, filters, ui) : salesView(db, rows, filters, ui);
  const warning = state === 'ready' ? '' : state === 'error' ?
    'No se pudo actualizar la fuente de la tienda. El reporte puede estar incompleto.' : 'Cargando datos de la tienda…';
  const csv = report.csv && [[report.title], [report.period], ['Generado', displayDate(dayFormat.format(new Date()))],
    ...(warning ? [[warning]] : []), [], ...report.csv];
  const buttons = state === 'loading' || state === 'refreshing' || !csv ? ' disabled' : '';
  return {
    csv,
    html: `<form id="reportFilters" class="card report-filter report-controls" aria-label="Filtros del reporte">
      ${report.filtersHtml}<button type="submit">Aplicar filtros</button>
    </form>
    <div class="toolbar report-controls report-actions">
      <button type="button" data-action="refreshStoreRecords"${state === 'loading' || state === 'refreshing' ? ' disabled' : ''}>Actualizar datos de la tienda</button>
      <button type="button" data-action="exportReport"${buttons}>Descargar CSV</button>
      <button type="button" data-action="printReport"${buttons}>Imprimir / Guardar PDF</button>
    </div>
    <article id="reportDocument" tabindex="-1" class="card report-document">
      <div class="report-heading"><div><strong>NO·NAME</strong><h2>${report.title}</h2><p>${report.period}</p></div>
      <small>Generado el ${displayDate(dayFormat.format(new Date()))}</small></div>
      ${warning ? `<p class="report-warning" role="status">${warning}</p>` : ''}
      ${report.body}
    </article>`,
  };
}

export function downloadReportCsv(rows, filename) {
  const cell = value => {
    const text = String(value ?? '');
    const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const output = rows.map(row => row.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', output], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
