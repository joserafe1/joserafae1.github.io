import { renderPersonalInfo } from './mi-informacion.js';
import { date as documentDate, detailRow, invoiceLink, invoiceView, money as amount, orderLink, person, receiptView, webInvoice, lineSubtotal } from './documentos-venta.js';

import { orderStatusLabel, paymentMethodLabel } from './pagos-simulados.js';

const money = new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP' });
const date = new Intl.DateTimeFormat('es-DO', { dateStyle: 'long', timeZone: 'America/Santo_Domingo' });
const yearFormat = new Intl.DateTimeFormat('es-DO', { year: 'numeric', timeZone: 'America/Santo_Domingo' });
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function thumbnail(item) {
  const source = /^img\/[\w./-]+\.(?:webp|png|jpe?g|avif)$/i.test(item.img ?? '') ? item.img : '';
  return source ? `<img src="${escape(source)}" alt="" loading="lazy">` :
    '<span class="nn-image-placeholder"><i class="bi bi-image" aria-hidden="true"></i></span>';
}

function orderCard(order) {
  const items = order.items ?? [];
  const shortId = escape(order.id.slice(0, 8).toUpperCase());
  const invoice = webInvoice(order);
  const placed = escape(order.created_at ? date.format(new Date(order.created_at)) : order.date);
  const photos = items.slice(0, items.length > 4 ? 3 : 4).map(thumbnail).join('');
  const overflow = items.length > 4 ? `<span class="nn-image-placeholder">+${items.length - 3}</span>` : '';
  return `<article class="nn-order-card">
    <div class="nn-order-photos" data-photo-count="${Math.min(items.length, 4)}" aria-hidden="true">${photos}${overflow}</div>
    <div class="nn-order-info">
      <span class="nn-order-status">${orderStatusLabel(order.estado_pedido)}</span>
      <h3>Pedido #${shortId}</h3>
      <p>${placed}</p>
      <strong>${money.format(order.total)}</strong>
      <p>Factura: ${escape(invoice.status)}</p>
      <a href="${orderLink(order.id)}">Ver pedido</a>
    </div>
  </article>`;
}

function customerOrder(order, profile, params) {
  const invoice = webInvoice(order, [profile.name, profile.lastName].filter(Boolean).join(' '));
  const crumbs = '<p class="nn-order-back"><a href="pedidos.html">Mis pedidos</a></p>';
  if (params.get('vista') === 'factura') {
    return crumbs+`<p class="nn-order-back"><a href="${orderLink(order.id)}">Volver al pedido</a></p>`+invoiceView(invoice);
  }
  const payments = [...(order.pagos_tienda ?? [])].sort((a,b)=>b.fecha.localeCompare(a.fecha));
  const payment = payments.find(entry => entry.id === params.get('pago'));
  if (payment) return crumbs+`<p class="nn-order-back"><a href="${orderLink(order.id)}">Volver al pedido</a></p>`+receiptView(invoice,payment);
  const address = order.direccion ?? {};
  const delivery = [person(address), address.address, address.address2, address.province, address.zip, address.country]
    .filter(Boolean).map(escape).join('<br>');
  const items = order.items ?? [];
  return `${crumbs}<section class="nn-order-detail">
    <div class="nn-doc-heading"><div><span class="nn-order-status">${orderStatusLabel(order.estado_pedido)}</span>
      <h2>Pedido #${escape(order.id.slice(0,8).toUpperCase())}</h2><small>Referencia: ${escape(order.id)}</small></div>
      <a href="${invoiceLink(order.id)}">Ver factura</a></div>
    <dl class="nn-doc-meta">
      ${detailRow('Fecha del pedido',documentDate(order.created_at))}
      ${detailRow('Cliente',invoice.customer)}
      ${detailRow('Cédula/RNC',invoice.customerDoc)}
      ${order.metodo_pago ? detailRow('Método de pago',paymentMethodLabel(order.metodo_pago)) : ''}
      ${detailRow('Estado de la factura',invoice.status)}
      ${detailRow('Total del pedido',amount(invoice.total))}
      ${detailRow('Pagado',amount(invoice.paid))}
      ${detailRow('Saldo pendiente',amount(invoice.due))}
    </dl>
    <h3>Datos de entrega</h3><p>${delivery || 'No registrados'}</p>
    <h3>Productos del pedido</h3>
    <div class="nn-order-detail-items">${items.map(item => `<article>
      <div class="nn-order-detail-photo">${thumbnail(item)}</div>
      <div><strong>${escape(item.name)}</strong><p>Talla: ${escape(item.size)} · Cantidad: ${escape(item.qty)}</p>
      <p>Precio unitario: ${amount(item.price)} · Subtotal: ${amount(lineSubtotal(item))}</p></div>
    </article>`).join('')}</div>
    <h3>Comprobantes de pago</h3>
    ${payments.length ? '<ul>'+payments.map(entry => `<li><a href="${orderLink(order.id)}&amp;pago=${encodeURIComponent(entry.id)}">
      ${documentDate(entry.fecha)} · ${amount(entry.monto)} · Ver comprobante</a></li>`).join('')+'</ul>' : '<p>No hay comprobantes disponibles.</p>'}
    <a href="contacto.html">Obtener ayuda con mi pedido</a>
  </section>`;
}

function orderGrid(orders, emptyMessage) {
  return orders.length ? orders.map(orderCard).join('') :
    `<p class="nn-customer-empty">${emptyMessage}</p>`;
}

function favoritesPreview(wishes) {
  if (!wishes.length) {
    return '<div class="nn-customer-empty">Aún no has guardado productos. <a href="camisetas.html">Explorar camisetas</a></div>';
  }
  return `<div class="nn-favorite-preview">${wishes.slice(0, 4).map(item => `
    <a href="favoritos.html">${thumbnail(item)}<span>${escape(item.name)}</span></a>`).join('')}</div>`;
}

export function renderCustomerPage(page, profile, wishes, error) {
  if (!page) return;
  const content = page.querySelector('#customerContent');
  page.querySelectorAll('[data-customer-private], [data-customer-logout]').forEach(element => {
    element.hidden = !profile;
  });
  if (!profile) {
    content.onclick = null;
    content.onsubmit = null;
    const status = page.querySelector('#customerInfoStatus');
    if (status) status.textContent = '';
    content.innerHTML = error
      ? '<div class="nn-customer-empty"><p>No pudimos cargar tu cuenta. Intenta de nuevo.</p><button type="button" data-customer-retry>Reintentar</button></div>'
      : '<div class="nn-customer-empty"><p>Inicia sesión para ver tu cuenta y tus pedidos.</p><button type="button" data-customer-login>Iniciar sesión</button></div>';
    return;
  }
  if (page.dataset.customerPage === 'info') {
    renderPersonalInfo(page, profile);
    return;
  }
  const orders = profile.orders ?? [];
  if (page.dataset.customerPage === 'panel') {
    content.innerHTML = `<div class="nn-customer-identity"><strong>${escape([profile.name, profile.lastName].filter(Boolean).join(' '))}</strong>
      <span>${escape(profile.email)}</span></div>
      <section class="nn-customer-section">
        <header><h2>Pedidos recientes</h2><a href="pedidos.html">Ver todos <i class="bi bi-arrow-right" aria-hidden="true"></i></a></header>
        <div class="nn-order-grid">${orderGrid(orders.slice(0, 4), 'Todavía no tienes pedidos.')}</div>
      </section>
      <section class="nn-customer-section">
        <header><h2>Lista de deseos</h2><a href="favoritos.html">Ver lista <i class="bi bi-arrow-right" aria-hidden="true"></i></a></header>
        ${favoritesPreview(wishes)}
      </section>`;
    return;
  }
  const params = new URLSearchParams(location.search);
  if (params.has('pedido')) {
    const order = orders.find(entry => entry.id === params.get('pedido'));
    content.innerHTML = order ? customerOrder(order, profile, params) :
      '<p class="nn-customer-empty">Pedido no disponible en esta cuenta. <a href="pedidos.html">Volver a mis pedidos</a></p>';
    return;
  }
  const yearOf = order => order.created_at ? yearFormat.format(new Date(order.created_at)) : '';
  const years = [...new Set(orders.map(yearOf).filter(Boolean))].sort().reverse();
  const previousYear = content.querySelector('#orderYear')?.value;
  const previousStatus = content.querySelector('#invoiceStatus')?.value;
  content.innerHTML = `<div class="nn-orders-filter">
    <label for="orderYear">Año de compra</label>
    <select id="orderYear"><option value="">Todos los pedidos</option>${years.map(year => `<option value="${year}">${year}</option>`).join('')}</select>
    <label for="invoiceStatus">Estado de la factura</label>
    <select id="invoiceStatus"><option value="">Todos</option>${['Pagada','Parcial','Pendiente','Sin registro de pago'].map(status => `<option>${status}</option>`).join('')}</select>
  </div><div class="nn-order-grid" data-order-grid></div>`;
  const filter = content.querySelector('#orderYear');
  if (years.includes(previousYear)) filter.value = previousYear;
  const paymentFilter = content.querySelector('#invoiceStatus');
  if (previousStatus) paymentFilter.value = previousStatus;
  const grid = content.querySelector('[data-order-grid]');
  const update = () => {
    const selected = filter.value;
    const payment = paymentFilter.value;
    grid.innerHTML = orderGrid(orders.filter(order => (!selected || yearOf(order) === selected) &&
      (!payment || webInvoice(order).status === payment)),
      selected || payment ? 'No hay pedidos que coincidan con los filtros.' : 'Todavía no tienes pedidos.');
  };
  filter.addEventListener('change', update);
  paymentFilter.addEventListener('change', update);
  update();
}
