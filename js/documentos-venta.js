export const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
export const money = value => Number.isFinite(Number(value)) && value != null
  ? new Intl.NumberFormat('es-DO', { style:'currency', currency:'DOP' }).format(Number(value)) : 'No registrado';
const invoiceTimeZone = 'America/Santo_Domingo';
const dateLabel = new Intl.DateTimeFormat('es-DO', { dateStyle:'medium', timeZone:invoiceTimeZone });
const dateKey = new Intl.DateTimeFormat('sv-SE', {
  year:'numeric', month:'2-digit', day:'2-digit', timeZone:invoiceTimeZone,
});
const dateValue = value => new Date(value?.length === 10 ? value + 'T12:00:00Z' : value ?? NaN);
export function date(value) {
  const issued = dateValue(value);
  return Number.isNaN(issued.getTime()) ? 'No registrada' : dateLabel.format(issued);
}
export function invoiceDay(value) {
  const issued = dateValue(value);
  return Number.isNaN(issued.getTime()) ? '' : dateKey.format(issued);
}
export const person = address => [address?.firstName, address?.lastName].filter(Boolean).join(' ');
export const invoiceNumber = id => 'FAC-WEB-' + id.replaceAll('-', '').toUpperCase();
export const lineSubtotal = item => Math.round(Number(item.price) * 100) * Number(item.qty) / 100;
export const orderLink = id => 'pedidos.html?pedido=' + encodeURIComponent(id);
export const invoiceLink = id => orderLink(id) + '&vista=factura';

export function webInvoice(order, customer = '') {
  const payments = order.pagos_tienda;
  const paid = Array.isArray(payments) ? payments.reduce((sum, payment) => sum + Math.round(Number(payment.monto) * 100), 0) : null;
  const total = Number(order.total);
  const items = order.items ?? [];
  const due = paid === null ? null : Math.max(0, Math.round(total * 100) - paid) / 100;
  return {
    number:invoiceNumber(order.id), issued:order.created_at, total,
    subtotal:items.reduce((sum,item)=>sum+Math.round(lineSubtotal(item)*100),0)/100, tax:null,
    orderId:order.id, customer:person(order.direccion) || customer, customerDoc:order.direccion?.documento,
    email:order.direccion?.email, issuer:order.emisor_factura?.nombre || 'NO NAME', issuerDoc:order.emisor_factura?.documento,
    items, paid:paid === null ? null : paid / 100, due,
    status:due === null ? 'Sin registro de pago' : due === 0 ? 'Pagada' : paid ? 'Parcial' : 'Pendiente',
  };
}

export const detailRow = (label, value) => `<div><dt>${esc(label)}</dt><dd>${esc(value || 'No registrado')}</dd></div>`;
export function itemTable(items) {
  return `<div class="nn-doc-overflow"><table><thead><tr>
    <th>Código</th><th>Descripción</th><th>Cant.</th><th>Precio unitario</th><th>Subtotal</th>
    </tr></thead><tbody>${items.map(item => `<tr>
      <td>${esc(item.code || item.img || '—')}</td><td>${esc(item.name)}${item.size ? `<small>Talla ${esc(item.size)}</small>` : ''}</td>
      <td>${esc(item.qty)}</td><td>${money(item.price)}</td><td>${money(lineSubtotal(item))}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

function mailAction(email, subject, lines) {
  if (!/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email ?? '')) return '';
  return `<a href="mailto:${esc(encodeURIComponent(email))}?subject=${esc(encodeURIComponent(subject))}&amp;body=${esc(encodeURIComponent(lines.join('\n')))}">Abrir correo</a>`;
}

function documentView(title, number, issued, issuer, fields, body, mail) {
  return `<article class="nn-sale-document">
    <div class="nn-doc-heading"><div><strong>${esc(issuer || 'NO NAME')}</strong><h2>${title}</h2></div>
      <div><strong>${esc(number)}</strong><small>Fecha: ${date(issued)}</small></div></div>
    <dl class="nn-doc-meta">${fields}</dl>${body}
    <div class="nn-doc-actions"><button type="button" data-sale-print>Imprimir / Guardar PDF</button>${mail}</div>
  </article>`;
}

export function invoiceView(invoice) {
  const fields = [
    ['RNC/Cédula del emisor', invoice.issuerDoc], ['Cliente', invoice.customer], ['Cédula/RNC del cliente', invoice.customerDoc],
    ['Pedido', invoice.orderId], ['Estado de pago', invoice.status],
  ].map(([label, value]) => detailRow(label, value)).join('');
  const amounts = [
    ['Subtotal de productos', invoice.subtotal === null ? 'No desglosado' : money(invoice.subtotal)],
    ['ITBIS / impuestos', invoice.tax === null ? 'No desglosado' : money(invoice.tax)],
    ['Total', money(invoice.total)], ['Pagado', money(invoice.paid)], ['Saldo pendiente', money(invoice.due)],
  ].map(([label, value]) => detailRow(label, value)).join('');
  return documentView('Factura de venta', invoice.number, invoice.issued, invoice.issuer, fields,
    itemTable(invoice.items) + `<dl class="nn-doc-totals">${amounts}</dl>`,
    mailAction(invoice.email, 'Factura ' + invoice.number, [
      'NO NAME · Factura ' + invoice.number, 'Fecha: ' + date(invoice.issued),
      ...invoice.items.map(item => item.qty + ' × ' + item.name + ' · ' + money(lineSubtotal(item))),
      'Total: ' + money(invoice.total), 'Estado: ' + invoice.status,
    ]));
}

export function receiptView(invoice, payment) {
  const fields = [
    ['Cliente', invoice.customer], ['Cédula/RNC', invoice.customerDoc], ['Método de pago', payment.metodo],
    ['Referencia de cobro', payment.referencia], ['Factura aplicada', invoice.number], ['Fecha de factura', date(invoice.issued)],
  ].map(([label, value]) => detailRow(label, value)).join('');
  const totals = [
    ['Monto de la factura', money(invoice.total)], ['Total pagado en este cobro', money(payment.monto)],
    ['Saldo después de este cobro', money(payment.saldo)],
  ].map(([label, value]) => detailRow(label, value)).join('');
  return documentView('Comprobante de pago', payment.id, payment.fecha, invoice.issuer, fields,
    `<dl class="nn-doc-totals">${totals}</dl>`,
    mailAction(invoice.email, 'Comprobante ' + payment.id, [
      'NO NAME · Pago ' + payment.id, 'Factura: ' + invoice.number,
      'Total pagado: ' + money(payment.monto), 'Saldo: ' + money(payment.saldo),
    ]));
}

export function missingSalesSchema(error) {
  return ['42P01','42703','PGRST200','PGRST202','PGRST204','PGRST205'].includes(error?.code);
}

document.addEventListener('click', event => {
  if (!event.target.closest('[data-sale-print]')) return;
  window.print();
});

let printCopy;
function showPrintCopy(content) {
  printCopy = document.createElement('div');
  printCopy.id = 'nn-sale-print-copy';
  printCopy.append(content);
  document.body.append(printCopy);
  document.body.classList.add('nn-print-sales');
}

export function printInvoices(invoices) {
  if (!invoices.length || printCopy) return;
  const batch = document.createElement('template');
  batch.innerHTML = invoices.map(invoiceView).join('');
  showPrintCopy(batch.content);
  window.print();
}

window.addEventListener('beforeprint', () => {
  if (printCopy) return;
  const documentView = document.querySelector('.nn-doc-dialog[open] .nn-sale-document, #customerContent .nn-sale-document');
  if (!documentView) return;
  showPrintCopy(documentView.cloneNode(true));
});
window.addEventListener('afterprint', () => {
  printCopy?.remove();
  printCopy = null;
  document.body.classList.remove('nn-print-sales');
});
