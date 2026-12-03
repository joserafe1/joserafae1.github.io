const methods = new Map([
  ['tarjeta', 'Tarjeta (simulada)'],
  ['efectivo', 'Efectivo'],
  ['contra_entrega', 'Contra entrega'],
]);

const statuses = new Map([
  ['pendiente', 'Pendiente'],
  ['en_preparacion', 'En preparación'],
  ['completado', 'Completado'],
  ['cancelado', 'Cancelado'],
]);

export const paymentMethodLabel = method => methods.get(method) ?? '';
export const orderStatusLabel = status => statuses.get(status) ?? 'Registrado';
export const manualOrderStatuses = [...statuses];
export const canEditOrderStatus = order => ['efectivo','contra_entrega'].includes(order.metodo_pago);

export const demoCard = {
  cardHolder: 'TITULAR DE PRUEBA',
  cardNumber: '4242424242424242',
  cardExpiry: '12/30',
  cardCode: '123',
};

export function isDemoCard(fields) {
  return fields.cardHolder.trim().toUpperCase() === demoCard.cardHolder &&
    fields.cardNumber.replace(/[ -]/g, '') === demoCard.cardNumber &&
    fields.cardExpiry.trim() === demoCard.cardExpiry &&
    fields.cardCode.trim() === demoCard.cardCode;
}
