const cedulaPattern = /^(?:[0-9]{11}|[0-9]{3}-[0-9]{7}-[0-9])$/;
const rncPattern = /^(?:[0-9]{9}|[0-9]-[0-9]{2}-[0-9]{5}-[0-9])$/;

export function normalizeFiscalDocument(value) {
  const document = value.trim();
  if (!document || rncPattern.test(document)) return document;
  if (!cedulaPattern.test(document)) {
    throw new Error('Escribe una cédula con el formato 000-0000000-0 o un RNC de 9 dígitos.');
  }
  const digits = document.replaceAll('-', '');
  const prefix = Number(digits.slice(0, 3));
  if (prefix < 1 || prefix > 402) throw new Error('Los tres primeros dígitos de la cédula deben estar entre 001 y 402.');
  return `${digits.slice(0, 3)}-${digits.slice(3, 10)}-${digits.slice(10)}`;
}

export function validateFiscalDocument(input) {
  try {
    input.value = normalizeFiscalDocument(input.value);
    input.setCustomValidity('');
    return true;
  } catch (error) {
    input.setCustomValidity(error.message);
    return false;
  }
}

export function bindFiscalDocument(input) {
  input.addEventListener('input', () => input.setCustomValidity(''));
  input.addEventListener('blur', () => validateFiscalDocument(input));
}
