const db = require("../db");

function listExpenses(projectId, { month, year } = {}) {
  let sql = `SELECT e.*, u.username AS paid_by_username, c.name AS category_name, ent.name AS entity_name,
                    pe.name AS payment_entity_name,
                    src.project_id AS mirror_source_project_id, srcp.name AS mirror_source_project_name, srcp.emoji AS mirror_source_project_emoji
             FROM expenses e
             JOIN users u ON u.id = e.paid_by
             LEFT JOIN categories c ON c.id = e.category_id
             LEFT JOIN entities ent ON ent.id = e.entity_id
             LEFT JOIN payment_entities pe ON pe.id = e.payment_entity_id
             LEFT JOIN expenses src ON src.id = e.mirror_source_expense_id
             LEFT JOIN projects srcp ON srcp.id = src.project_id
             WHERE e.project_id = ?`;
  const params = [projectId];
  if (year) {
    sql += " AND strftime('%Y', e.expense_date) = ?";
    params.push(String(year).padStart(4, "0"));
  }
  if (month) {
    sql += " AND strftime('%m', e.expense_date) = ?";
    params.push(String(month).padStart(2, "0"));
  }
  sql += " ORDER BY e.expense_date DESC, e.id DESC";
  const rows = db.prepare(sql).all(...params);

  const expenseIds = rows.map((r) => r.id);
  let splitsByExpense = {};
  if (expenseIds.length) {
    const placeholders = expenseIds.map(() => "?").join(",");
    const splits = db
      .prepare(
        `SELECT es.expense_id, es.user_id, es.share_cents, u.username
         FROM expense_splits es JOIN users u ON u.id = es.user_id
         WHERE es.expense_id IN (${placeholders})`
      )
      .all(...expenseIds);
    splitsByExpense = splits.reduce((acc, s) => {
      (acc[s.expense_id] = acc[s.expense_id] || []).push({
        userId: s.user_id,
        username: s.username,
        amount: s.share_cents / 100,
      });
      return acc;
    }, {});
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    currency: row.currency,
    amount: row.amount_cents / 100,
    paidBy: row.paid_by,
    paidByUsername: row.paid_by_username,
    categoryId: row.category_id,
    categoryName: row.category_name,
    entityId: row.entity_id,
    entityName: row.entity_name,
    paymentMethod: row.payment_method,
    paymentEntityId: row.payment_entity_id,
    paymentEntityName: row.payment_entity_name,
    secondaryCurrency: row.secondary_currency,
    secondaryAmount: row.secondary_amount_cents != null ? row.secondary_amount_cents / 100 : null,
    date: row.expense_date,
    createdBy: row.created_by,
    createdAt: row.created_at,
    isReimbursement: !!row.is_reimbursement,
    isTreasury: !!row.paid_by_treasury,
    isMirror: !!row.mirror_source_expense_id,
    mirrorEnabled: !!row.mirror_enabled,
    mirrorSourceExpenseId: row.mirror_source_expense_id,
    mirrorSourceProjectId: row.mirror_source_project_id,
    mirrorSourceProjectName: row.mirror_source_project_name,
    mirrorSourceProjectEmoji: row.mirror_source_project_emoji,
    installmentCurrent: row.installment_current,
    installmentTotal: row.installment_total,
    participants: splitsByExpense[row.id] || [],
  }));
}

// Crea un movimiento de reembolso que cancela una deuda puntual entre dos
// miembros de un proyecto: el que paga cubre el total y se lo asigna entero
// al que lo recibe, saldando esa deuda en la triangulación. Se marca con
// is_reimbursement en vez de con una categoría especial, para que nunca
// aparezca como opción seleccionable en el desplegable de categorías.
function createReimbursementExpense({ projectId, payerId, recipientId, amountCents, currency, createdBy }) {
  const insert = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO expenses (project_id, title, currency, amount_cents, paid_by, expense_date, created_by, is_reimbursement)
         VALUES (?, 'Reembolso', ?, ?, ?, date('now'), ?, 1)`
      )
      .run(projectId, currency, amountCents, payerId, createdBy);
    const expenseId = info.lastInsertRowid;
    db.prepare("INSERT INTO expense_splits (expense_id, user_id, share_cents) VALUES (?, ?, ?)").run(
      expenseId,
      recipientId,
      amountCents
    );
    return expenseId;
  });

  return insert();
}

// Busca una categoría/entidad por nombre en un proyecto dado, creándola si
// no existe -- se usa tanto para el gasto que se está cargando como para
// generar sus espejos en otros proyectos (cada uno con sus propias
// categorías/entidades, el nombre es lo único que viaja entre proyectos).
function resolveCategoryByName(projectId, name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return null;
  let category = db.prepare("SELECT * FROM categories WHERE project_id = ? AND name = ?").get(projectId, trimmed);
  if (!category) {
    const info = db.prepare("INSERT INTO categories (project_id, name) VALUES (?, ?)").run(projectId, trimmed);
    category = db.prepare("SELECT * FROM categories WHERE id = ?").get(info.lastInsertRowid);
  }
  return category;
}

function resolveEntityByName(projectId, name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return null;
  let entity = db.prepare("SELECT * FROM entities WHERE project_id = ? AND name = ?").get(projectId, trimmed);
  if (!entity) {
    const info = db.prepare("INSERT INTO entities (project_id, name) VALUES (?, ?)").run(projectId, trimmed);
    entity = db.prepare("SELECT * FROM entities WHERE id = ?").get(info.lastInsertRowid);
  }
  return entity;
}

function resolvePaymentEntityByName(projectId, name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return null;
  let paymentEntity = db
    .prepare("SELECT * FROM payment_entities WHERE project_id = ? AND name = ?")
    .get(projectId, trimmed);
  if (!paymentEntity) {
    const info = db.prepare("INSERT INTO payment_entities (project_id, name) VALUES (?, ?)").run(projectId, trimmed);
    paymentEntity = db.prepare("SELECT * FROM payment_entities WHERE id = ?").get(info.lastInsertRowid);
  }
  return paymentEntity;
}

// Un gasto compartido puede estar "vinculado" (checkbox mirrorEnabled) a los
// proyectos individuales de sus participantes: cada participante que tenga
// un personal_link para este proyecto grupal recibe un gasto espejo en su
// proyecto individual, con SU parte (share_cents), no el total. Se llama
// después de guardar los splits del gasto original, dentro de la misma
// transacción -- reconcilia (crea/actualiza/borra) en vez de recrear todo
// de cero, para no perder el id de los espejos ya existentes. También se
// reusa para "rellenar" espejos retroactivos cuando alguien vincula un
// proyecto individual después de que el gasto ya existía (ver
// projects.routes.js, POST /:id/personal-link).
function reconcileMirrors({ projectType, projectId, expenseId, splits, title, currency, date, categoryName, entityName, mirrorEnabled }) {
  if (projectType === "individual") return; // solo los proyectos grupales generan espejos

  const existingMirrors = db.prepare("SELECT * FROM expenses WHERE mirror_source_expense_id = ?").all(expenseId);
  const existingByProject = new Map(existingMirrors.map((m) => [m.project_id, m]));

  const desiredByProject = new Map(); // individual_project_id -> { userId, shareCents }
  if (mirrorEnabled) {
    for (const s of splits) {
      const link = db
        .prepare("SELECT * FROM personal_links WHERE user_id = ? AND group_project_id = ?")
        .get(s.userId, projectId);
      if (link) desiredByProject.set(link.individual_project_id, { userId: s.userId, shareCents: s.shareCents });
    }
  }

  for (const mirror of existingMirrors) {
    if (!desiredByProject.has(mirror.project_id)) {
      db.prepare("DELETE FROM expenses WHERE id = ?").run(mirror.id);
    }
  }

  for (const [targetProjectId, { userId, shareCents }] of desiredByProject) {
    const category = resolveCategoryByName(targetProjectId, categoryName);
    const entity = resolveEntityByName(targetProjectId, entityName);
    const existing = existingByProject.get(targetProjectId);
    if (existing) {
      db.prepare(
        `UPDATE expenses SET category_id = ?, entity_id = ?, title = ?, currency = ?, amount_cents = ?, paid_by = ?, expense_date = ?
         WHERE id = ?`
      ).run(category ? category.id : null, entity ? entity.id : null, title, currency, shareCents, userId, date, existing.id);
      db.prepare("DELETE FROM expense_splits WHERE expense_id = ?").run(existing.id);
      db.prepare("INSERT INTO expense_splits (expense_id, user_id, share_cents) VALUES (?, ?, ?)").run(
        existing.id,
        userId,
        shareCents
      );
    } else {
      const info = db
        .prepare(
          `INSERT INTO expenses (project_id, category_id, entity_id, title, currency, amount_cents, paid_by, expense_date, created_by, mirror_source_expense_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(targetProjectId, category ? category.id : null, entity ? entity.id : null, title, currency, shareCents, userId, date, userId, expenseId);
      db.prepare("INSERT INTO expense_splits (expense_id, user_id, share_cents) VALUES (?, ?, ?)").run(
        info.lastInsertRowid,
        userId,
        shareCents
      );
    }
  }
}

// Rellena espejos retroactivos para un usuario que recién vinculó un
// proyecto individual: busca todos los gastos de ese proyecto grupal que
// ya tenían mirrorEnabled y en los que participa, y los reconcilia de
// nuevo (ahora que el link existe, les va a crear su espejo faltante).
function backfillMirrorsForNewLink(groupProjectId, userId) {
  const expenses = db
    .prepare(
      `SELECT e.id, e.title, e.currency, e.expense_date, e.mirror_enabled, c.name AS category_name, ent.name AS entity_name
       FROM expenses e
       LEFT JOIN categories c ON c.id = e.category_id
       LEFT JOIN entities ent ON ent.id = e.entity_id
       WHERE e.project_id = ? AND e.mirror_source_expense_id IS NULL AND e.is_reimbursement = 0 AND e.mirror_enabled = 1
         AND EXISTS (SELECT 1 FROM expense_splits es WHERE es.expense_id = e.id AND es.user_id = ?)`
    )
    .all(groupProjectId, userId);

  for (const expense of expenses) {
    const splits = db
      .prepare("SELECT user_id AS userId, share_cents AS shareCents FROM expense_splits WHERE expense_id = ?")
      .all(expense.id);
    reconcileMirrors({
      projectType: "shared",
      projectId: groupProjectId,
      expenseId: expense.id,
      splits,
      title: expense.title,
      currency: expense.currency,
      date: expense.expense_date,
      categoryName: expense.category_name,
      entityName: expense.entity_name,
      mirrorEnabled: !!expense.mirror_enabled,
    });
  }
}

// Al borrar un proyecto grupal, sus gastos (y con ellos los espejos que
// apuntan a esos gastos via mirror_source_expense_id ON DELETE CASCADE)
// desaparecerían solos por la cascada de FKs -- pero los espejos viven en
// el proyecto INDIVIDUAL de cada participante, no en el que se está
// borrando, así que no corresponde que se pierdan con él. Esta función
// "desengancha" cada espejo (mirror_source_expense_id -> NULL) antes de
// borrar el proyecto grupal: el espejo queda como un gasto normal más en
// su proyecto individual, con el historial que ya tenía.
function detachMirrorsForProject(groupProjectId) {
  db.prepare(
    `UPDATE expenses SET mirror_source_expense_id = NULL
     WHERE mirror_source_expense_id IN (SELECT id FROM expenses WHERE project_id = ?)`
  ).run(groupProjectId);
}

module.exports = {
  listExpenses,
  createReimbursementExpense,
  resolveCategoryByName,
  resolveEntityByName,
  resolvePaymentEntityByName,
  reconcileMirrors,
  backfillMirrorsForNewLink,
  detachMirrorsForProject,
};
