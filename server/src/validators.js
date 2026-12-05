const USERNAME_REGEX = /^[A-Za-z0-9._-]{4,10}$/;
const PASSWORD_REGEX = /^[A-Za-z0-9._-]{6,16}$/;
const CURRENCIES = ["EUR", "USD", "ARS"];
const PAYMENT_METHODS = ["cash", "card", "transfer", "other"];

function validateUsername(username) {
  if (typeof username !== "string") return "El usuario es obligatorio.";
  if (!USERNAME_REGEX.test(username)) {
    return "El usuario debe tener entre 4 y 10 caracteres, solo letras, números, puntos, guiones o guion bajo.";
  }
  return null;
}

function validatePassword(password) {
  if (typeof password !== "string") return "La contraseña es obligatoria.";
  if (!PASSWORD_REGEX.test(password)) {
    return "La contraseña debe tener entre 6 y 16 caracteres, solo letras, números, puntos, guiones o guion bajo.";
  }
  return null;
}

function validateCurrency(currency) {
  return CURRENCIES.includes(currency);
}

function validatePaymentMethod(method) {
  return PAYMENT_METHODS.includes(method);
}

module.exports = {
  USERNAME_REGEX,
  PASSWORD_REGEX,
  CURRENCIES,
  PAYMENT_METHODS,
  validateUsername,
  validatePassword,
  validateCurrency,
  validatePaymentMethod,
};
