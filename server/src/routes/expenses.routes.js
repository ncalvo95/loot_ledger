const express = require("express");
const db = require("../db");
const { requireAuth } = require("../auth");
const { validateCurrency, validatePaymentMethod } = require("../validators");
const {
  loadProject,
  requireProjectAccess,
  canManageProject,
  getActiveMembers,
} = require("../services/projectAccess");
const {
  listExpenses,
  reconcileMirrors,
  resolveCategoryByName,
  resolveEntityByName,
  resolvePaymentEntityByName,
} = require("../services/expenses");

const router = express.Router({ mergeParams: true });
router.use(requireAuth, loadProject, requireProjectAccess);

function toCents(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function splitCents(totalCents, participantIds) {
  const sorted = [...participantIds].sort((a, b) => a - b);
  const n = sorted.length;
  const base = Math.floor(totalCents / n);
  const remainder = totalCents - base * n;
  return sorted.map((userId, idx) => ({
    userId,
    shareCents: base + (idx < remainder ? 1 : 0),
  }));
}

function canEditExpense(req, expense) {
  return req.user.role === "admin" || canManageProject(req.project, req) || expense.created_by === req.user.id;
}

function validateExpenseInput(req, body) {
  const {
    title, currency, amount, paidBy, date, categoryId, categoryName, entityId, entityName,
    participantIds, paidByTreasury, mirrorEnabled,
    paymentMethod, paymentEntityId, paymentEntityName, secondaryCurrency, secondaryAmount,
  } = body || {};
  const isTreasury = !!paidByTreasury;

  const trimmedTitle = (title || "").trim();
  if (!trimmedTitle) return { error: "El título del gasto es obligatorio." };
  if (!validateCurrency(currency)) return { error: "Moneda inválida." };
  const amountCents = toCents(amount);
  if (amountCents === null) return { error: "El importe debe ser un número mayor a cero." };
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Fecha inválida." };
  if (!isTreasury && (!Array.isArray(participantIds) || participantIds.length === 0)) {
    return { error: "Seleccioná al menos una persona en 'Para'." };
  }

  const activeMembers = getActiveMembers(req.project.id);
  const activeIds = new Set(activeMembers.map((m) => m.id));

  if (!activeIds.has(Number(paidBy))) {
    return { error: "El pagador debe ser un miembro activo del proyecto." };
  }
  // Un gasto pagado desde Treasury no se reparte entre nadie: sale del
  // fondo común, no del bolsillo de ningún miembro.
  const participants = isTreasury ? [] : participantIds.map(Number);
  if (!isTreasury) {
    const invalidParticipant = participants.find((id) => !activeIds.has(id));
    if (invalidParticipant) {
      return { error: "Todos los seleccionados en 'Para' deben ser miembros activos." };
    }
  }

  // La categoría es opcional, igual que la entidad -- un gasto no necesita
  // tener ninguna de las dos asignada.
  let category = null;
  if (categoryId) {
    category = db.prepare("SELECT * FROM categories WHERE id = ? AND project_id = ?").get(categoryId, req.project.id);
    if (!category) return { error: "Categoría inválida." };
  } else if (categoryName && categoryName.trim()) {
    category = resolveCategoryByName(req.project.id, categoryName);
  }

  let entity = null;
  if (entityId) {
    entity = db.prepare("SELECT * FROM entities WHERE id = ? AND project_id = ?").get(entityId, req.project.id);
    if (!entity) return { error: "Entidad inválida." };
  } else if (entityName && entityName.trim()) {
    entity = resolveEntityByName(req.project.id, entityName);
  }

  // Método de pago y, si es tarjeta/transferencia, con qué entidad (banco):
  // ambos opcionales, y la entidad solo tiene sentido para esos dos medios
  // -- para efectivo/otro se descarta aunque venga en el body.
  let paymentMethodValue = null;
  if (paymentMethod) {
    if (!validatePaymentMethod(paymentMethod)) return { error: "Método de pago inválido." };
    paymentMethodValue = paymentMethod;
  }
  const usesPaymentEntity = paymentMethodValue === "card" || paymentMethodValue === "transfer";
  let paymentEntity = null;
  if (usesPaymentEntity) {
    if (paymentEntityId) {
      paymentEntity = db
        .prepare("SELECT * FROM payment_entities WHERE id = ? AND project_id = ?")
        .get(paymentEntityId, req.project.id);
      if (!paymentEntity) return { error: "Entidad de pago inválida." };
    } else if (paymentEntityName && paymentEntityName.trim()) {
      paymentEntity = resolvePaymentEntityByName(req.project.id, paymentEntityName);
    }
  }

  // Monto "espejo" en otra moneda (ej. pagado en ARS con una tarjeta
  // española, y también se quiere ver cuánto fue en EUR): opcional, pero si
  // se manda una de las dos partes hay que mandar la otra, y tiene que ser
  // una moneda distinta a la principal (si no, no tiene sentido).
  let secondaryCurrencyValue = null;
  let secondaryAmountCents = null;
  const hasSecondaryCurrency = secondaryCurrency !== undefined && secondaryCurrency !== null && secondaryCurrency !== "";
  const hasSecondaryAmount = secondaryAmount !== undefined && secondaryAmount !== null && secondaryAmount !== "";
  if (hasSecondaryCurrency || hasSecondaryAmount) {
    if (!hasSecondaryCurrency || !hasSecondaryAmount) {
      return { error: "Para el monto en otra moneda hacen falta la moneda y el importe." };
    }
    if (!validateCurrency(secondaryCurrency)) return { error: "La segunda moneda es inválida." };
    if (secondaryCurrency === currency) return { error: "La segunda moneda debe ser distinta a la principal." };
    const secondaryCents = toCents(secondaryAmount);
    if (secondaryCents === null) return { error: "El importe en la segunda moneda debe ser un número mayor a cero." };
    secondaryCurrencyValue = secondaryCurrency;
    secondaryAmountCents = secondaryCents;
  }

  return {
    trimmedTitle,
    currency,
    amountCents,
    paidBy: Number(paidBy),
    date,
    category,
    entity,
    participants,
    isTreasury,
    mirrorEnabled: mirrorEnabled !== false,
    paymentMethod: paymentMethodValue,
    paymentEntity,
    secondaryCurrency: secondaryCurrencyValue,
    secondaryAmountCents,
  };
}

router.get("/", (req, res) => {
  const { month, year } = req.query;
  const expenses = listExpenses(req.project.id, { month, year });
  res.json({ expenses });
});

router.post("/", (req, res) => {
  const result = validateExpenseInput(req, req.body);
  if (result.error) return res.status(400).json({ error: result.error });
  const {
    trimmedTitle, currency, amountCents, paidBy, date, category, entity, participants, isTreasury, mirrorEnabled,
    paymentMethod, paymentEntity, secondaryCurrency, secondaryAmountCents,
  } = result;

  const splits = splitCents(amountCents, participants);

  const createExpense = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO expenses (project_id, category_id, entity_id, title, currency, amount_cents, paid_by, expense_date, created_by, paid_by_treasury, mirror_enabled, payment_method, payment_entity_id, secondary_currency, secondary_amount_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.project.id, category ? category.id : null, entity ? entity.id : null, trimmedTitle, currency, amountCents,
        paidBy, date, req.user.id, isTreasury ? 1 : 0, mirrorEnabled ? 1 : 0,
        paymentMethod, paymentEntity ? paymentEntity.id : null, secondaryCurrency, secondaryAmountCents
      );
    const expenseId = info.lastInsertRowid;
    const insertSplit = db.prepare(
      "INSERT INTO expense_splits (expense_id, user_id, share_cents) VALUES (?, ?, ?)"
    );
    for (const s of splits) insertSplit.run(expenseId, s.userId, s.shareCents);
    reconcileMirrors({
      projectType: req.project.type,
      projectId: req.project.id,
      expenseId,
      splits,
      title: trimmedTitle,
      currency,
      date,
      categoryName: category ? category.name : null,
      entityName: entity ? entity.name : null,
      mirrorEnabled,
    });
    return expenseId;
  });

  const expenseId = createExpense();
  res.status(201).json({ id: expenseId });
});

router.put("/:expenseId", (req, res) => {
  const expense = db
    .prepare("SELECT * FROM expenses WHERE id = ? AND project_id = ?")
    .get(req.params.expenseId, req.project.id);
  if (!expense) return res.status(404).json({ error: "Gasto no encontrado." });
  if (expense.mirror_source_expense_id) {
    return res.status(400).json({ error: "Este gasto es un espejo automático -- editalo desde el proyecto grupal de origen." });
  }
  if (!canEditExpense(req, expense)) return res.status(403).json({ error: "No podés editar este gasto." });

  const result = validateExpenseInput(req, req.body);
  if (result.error) return res.status(400).json({ error: result.error });
  const {
    trimmedTitle, currency, amountCents, paidBy, date, category, entity, participants, isTreasury, mirrorEnabled,
    paymentMethod, paymentEntity, secondaryCurrency, secondaryAmountCents,
  } = result;

  const splits = splitCents(amountCents, participants);

  const updateExpense = db.transaction(() => {
    db.prepare(
      `UPDATE expenses SET category_id = ?, entity_id = ?, title = ?, currency = ?, amount_cents = ?, paid_by = ?, expense_date = ?, paid_by_treasury = ?, mirror_enabled = ?,
       payment_method = ?, payment_entity_id = ?, secondary_currency = ?, secondary_amount_cents = ?
       WHERE id = ?`
    ).run(
      category ? category.id : null, entity ? entity.id : null, trimmedTitle, currency, amountCents, paidBy, date,
      isTreasury ? 1 : 0, mirrorEnabled ? 1 : 0,
      paymentMethod, paymentEntity ? paymentEntity.id : null, secondaryCurrency, secondaryAmountCents,
      expense.id
    );
    db.prepare("DELETE FROM expense_splits WHERE expense_id = ?").run(expense.id);
    const insertSplit = db.prepare(
      "INSERT INTO expense_splits (expense_id, user_id, share_cents) VALUES (?, ?, ?)"
    );
    for (const s of splits) insertSplit.run(expense.id, s.userId, s.shareCents);
    reconcileMirrors({
      projectType: req.project.type,
      projectId: req.project.id,
      expenseId: expense.id,
      splits,
      title: trimmedTitle,
      currency,
      date,
      categoryName: category ? category.name : null,
      entityName: entity ? entity.name : null,
      mirrorEnabled,
    });
  });

  updateExpense();
  res.json({ ok: true });
});

router.delete("/:expenseId", (req, res) => {
  const expense = db
    .prepare("SELECT * FROM expenses WHERE id = ? AND project_id = ?")
    .get(req.params.expenseId, req.project.id);
  if (!expense) return res.status(404).json({ error: "Gasto no encontrado." });
  if (expense.mirror_source_expense_id) {
    return res.status(400).json({ error: "Este gasto es un espejo automático -- borralo desde el proyecto grupal de origen." });
  }
  if (!canEditExpense(req, expense)) return res.status(403).json({ error: "No podés eliminar este gasto." });

  db.prepare("DELETE FROM expenses WHERE id = ?").run(expense.id);
  res.json({ ok: true });
});

module.exports = router;
