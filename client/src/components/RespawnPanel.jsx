import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import { useConfirm } from "../context/ConfirmContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

const CURRENCIES = [
  { code: "EUR", label: "EUR - Euro" },
  { code: "USD", label: "USD - Dolar" },
  { code: "ARS", label: "ARS - Peso Argentino" },
];
const CURRENCY_SYMBOL = { EUR: "€", USD: "$", ARS: "AR$" };

function emptyForm(members, individual, defaultCurrency) {
  return {
    kind: "expense",
    title: "",
    categoryId: "",
    newCategory: "",
    entityId: "",
    newEntity: "",
    treasuryCategoryId: "",
    newTreasuryCategory: "",
    currency: defaultCurrency || "EUR",
    amount: "",
    paidBy: members[0]?.id || "",
    dayOfMonth: "1",
    paidByTreasury: false,
    participantIds: individual ? [] : members.map((m) => m.id),
    useInstallments: false,
    installmentTotal: "",
    installmentCurrent: "1",
    mirrorEnabled: true,
  };
}

export default function RespawnPanel({ projectId, members, categories, entities, individual, canManage }) {
  const { t, tError, showHelp } = useLanguage();
  const { user } = useAuth();
  const confirmAction = useConfirm();
  const showError = useToast();
  const [rules, setRules] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm(members, individual, user?.defaultCurrency));
  const [busy, setBusy] = useState(false);
  const [treasuryCategories, setTreasuryCategories] = useState([]);

  const load = async () => {
    const res = await api.get(`/projects/${projectId}/recurring`);
    setRules(res.rules);
  };

  useEffect(() => {
    load().catch((err) => showError(tError(err)));
  }, [projectId]);

  useEffect(() => {
    if (individual) return;
    api
      .get(`/projects/${projectId}/treasury`)
      .then((res) => setTreasuryCategories(res.categories))
      .catch(() => {});
  }, [projectId, individual]);

  const toggleParticipant = (id) => {
    setForm((f) => ({
      ...f,
      participantIds: f.participantIds.includes(id)
        ? f.participantIds.filter((x) => x !== id)
        : [...f.participantIds, id],
    }));
  };

  const startCreate = () => {
    setEditingId(null);
    setForm(emptyForm(members, individual, user?.defaultCurrency));
    setShowForm(true);
  };

  const startEdit = (rule) => {
    setEditingId(rule.id);
    setForm({
      kind: rule.kind || "expense",
      title: rule.title,
      categoryId: rule.categoryId || "",
      newCategory: "",
      entityId: rule.entityId || "",
      newEntity: "",
      treasuryCategoryId: rule.treasuryCategoryId || "",
      newTreasuryCategory: "",
      currency: rule.currency,
      amount: String(rule.amount),
      paidBy: rule.paidBy,
      dayOfMonth: String(rule.dayOfMonth),
      paidByTreasury: rule.isTreasury,
      participantIds: rule.participantIds,
      useInstallments: !!rule.installmentTotal,
      installmentTotal: rule.installmentTotal ? String(rule.installmentTotal) : "",
      installmentCurrent: rule.installmentCurrent ? String(rule.installmentCurrent) : "1",
      mirrorEnabled: rule.mirrorEnabled ?? true,
    });
    setShowForm(true);
  };

  const isContribution = !individual && form.kind === "contribution";

  const submit = async (e) => {
    e.preventDefault();
    const hideSplit = individual || form.paidByTreasury || isContribution;
    if (!hideSplit && form.participantIds.length === 0) {
      showError(t("ledger.forWhomError"));
      return;
    }
    setBusy(true);
    try {
      const payload = {
        kind: isContribution ? "contribution" : "expense",
        title: form.title,
        currency: form.currency,
        amount: form.amount,
        paidBy: Number(form.paidBy),
        dayOfMonth: Number(form.dayOfMonth),
        participantIds: form.participantIds,
        paidByTreasury: !individual && !isContribution && form.paidByTreasury,
        mirrorEnabled: form.mirrorEnabled,
      };
      if (isContribution) {
        if (form.newTreasuryCategory.trim()) payload.treasuryCategoryName = form.newTreasuryCategory.trim();
        else if (form.treasuryCategoryId) payload.treasuryCategoryId = Number(form.treasuryCategoryId);
      } else {
        if (form.newCategory.trim()) payload.categoryName = form.newCategory.trim();
        else if (form.categoryId) payload.categoryId = Number(form.categoryId);
        if (form.newEntity.trim()) payload.entityName = form.newEntity.trim();
        else if (form.entityId) payload.entityId = Number(form.entityId);
        if (form.useInstallments) {
          payload.installmentTotal = form.installmentTotal;
          payload.installmentCurrent = form.installmentCurrent;
        }
      }

      if (editingId) {
        await api.patch(`/projects/${projectId}/recurring/${editingId}`, payload);
      } else {
        await api.post(`/projects/${projectId}/recurring`, payload);
      }
      setShowForm(false);
      setEditingId(null);
      await load();
      if (isContribution && form.newTreasuryCategory.trim()) {
        api
          .get(`/projects/${projectId}/treasury`)
          .then((res) => setTreasuryCategories(res.categories))
          .catch(() => {});
      }
    } catch (err) {
      showError(tError(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (rule) => {
    try {
      await api.patch(`/projects/${projectId}/recurring/${rule.id}`, { active: !rule.active });
      await load();
    } catch (err) {
      showError(tError(err));
    }
  };

  const remove = async (rule) => {
    if (!(await confirmAction(t("respawn.confirmDelete")))) return;
    try {
      await api.delete(`/projects/${projectId}/recurring/${rule.id}`);
      await load();
    } catch (err) {
      showError(tError(err));
    }
  };

  if (!rules) return <p className="text-slate-500 text-sm py-8 text-center">{t("common.loading")}</p>;

  const hideSplit = individual || form.paidByTreasury || isContribution;

  return (
    <div className="space-y-5">
      {showHelp && <p className="text-sm text-slate-400">{t("respawn.subtitle")}</p>}

      {canManage && !showForm && (
        <button className="btn-primary" onClick={startCreate}>
          + {t("respawn.newRule")}
        </button>
      )}

      {showForm && (
        <form onSubmit={submit} className="panel p-5 space-y-4 border-neon-green/30">
          <h3 className="font-display uppercase tracking-widest text-neon-green text-sm">
            {editingId ? t("respawn.editRule") : t("respawn.newRule")}
          </h3>

          {!individual && !editingId && (
            <div className="flex gap-2">
              <button
                type="button"
                className={form.kind === "expense" ? "btn-primary" : "btn-secondary"}
                onClick={() => setForm((f) => ({ ...f, kind: "expense" }))}
              >
                {t("respawn.kindExpense")}
              </button>
              <button
                type="button"
                className={form.kind === "contribution" ? "btn-primary" : "btn-secondary"}
                onClick={() => setForm((f) => ({ ...f, kind: "contribution" }))}
              >
                {t("respawn.kindContribution")}
              </button>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label">{isContribution ? t("treasury.concept") : t("ledger.title")}</label>
              <input
                className="field"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={isContribution ? t("treasury.conceptPlaceholder") : t("ledger.titlePlaceholder")}
                required
              />
            </div>
            <div>
              <label className="label">{t("ledger.amount")}</label>
              <div className="flex gap-2">
                <select
                  className="field w-32"
                  value={form.currency}
                  onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="field"
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  placeholder="0.00"
                  required
                />
              </div>
            </div>
            {isContribution ? (
              <div>
                <label className="label">{t("ledger.category")}</label>
                <select
                  className="field"
                  value={form.newTreasuryCategory ? "" : form.treasuryCategoryId}
                  onChange={(e) => setForm((f) => ({ ...f, treasuryCategoryId: e.target.value, newTreasuryCategory: "" }))}
                  disabled={!!form.newTreasuryCategory}
                >
                  <option value="">{t("ledger.noCategory")}</option>
                  {treasuryCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  className="field mt-2"
                  placeholder={t("ledger.newCategoryPlaceholder")}
                  value={form.newTreasuryCategory}
                  onChange={(e) => setForm((f) => ({ ...f, newTreasuryCategory: e.target.value }))}
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="label">{t("ledger.category")}</label>
                  <select
                    className="field"
                    value={form.newCategory ? "" : form.categoryId}
                    onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value, newCategory: "" }))}
                    disabled={!!form.newCategory}
                  >
                    <option value="">{t("ledger.noCategory")}</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className="field mt-2"
                    placeholder={t("ledger.newCategoryPlaceholder")}
                    value={form.newCategory}
                    onChange={(e) => setForm((f) => ({ ...f, newCategory: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label">{t("ledger.entity")}</label>
                  <select
                    className="field"
                    value={form.newEntity ? "" : form.entityId}
                    onChange={(e) => setForm((f) => ({ ...f, entityId: e.target.value, newEntity: "" }))}
                    disabled={!!form.newEntity}
                  >
                    <option value="">{t("ledger.noEntity")}</option>
                    {entities.map((ent) => (
                      <option key={ent.id} value={ent.id}>
                        {ent.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className="field mt-2"
                    placeholder={t("ledger.newEntityPlaceholder")}
                    value={form.newEntity}
                    onChange={(e) => setForm((f) => ({ ...f, newEntity: e.target.value }))}
                  />
                </div>
              </>
            )}
            {!individual && (
              <div>
                <label className="label">{isContribution ? t("respawn.contributedBy") : t("ledger.paidBy")}</label>
                <select
                  className="field"
                  value={form.paidBy}
                  onChange={(e) => setForm((f) => ({ ...f, paidBy: e.target.value }))}
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.username}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="label">{t("respawn.dayOfMonth")}</label>
              <input
                type="number"
                min="1"
                max="31"
                className="field"
                value={form.dayOfMonth}
                onChange={(e) => setForm((f) => ({ ...f, dayOfMonth: e.target.value }))}
                required
              />
              <p className="text-xs text-slate-500 mt-1">{t("respawn.dayOfMonthHint")}</p>
            </div>
          </div>

          {!individual && !isContribution && (
            <label className="flex items-center gap-2 text-sm text-slate-300 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={form.paidByTreasury}
                onChange={(e) => setForm((f) => ({ ...f, paidByTreasury: e.target.checked }))}
              />
              {t("ledger.paidByTreasury")}
            </label>
          )}

          {!isContribution && (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm text-slate-300 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.useInstallments}
                  onChange={(e) => setForm((f) => ({ ...f, useInstallments: e.target.checked }))}
                />
                {t("respawn.installments")}
              </label>
              {form.useInstallments && (
                <div className="grid grid-cols-2 gap-3 max-w-xs">
                  <div>
                    <label className="label !mb-1">{t("respawn.installmentTotal")}</label>
                    <input
                      type="number"
                      min="2"
                      className="field"
                      value={form.installmentTotal}
                      onChange={(e) => setForm((f) => ({ ...f, installmentTotal: e.target.value }))}
                      required
                    />
                  </div>
                  <div>
                    <label className="label !mb-1">{t("respawn.installmentCurrent")}</label>
                    <input
                      type="number"
                      min="1"
                      max={form.installmentTotal || undefined}
                      className="field"
                      value={form.installmentCurrent}
                      onChange={(e) => setForm((f) => ({ ...f, installmentCurrent: e.target.value }))}
                      required
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {!hideSplit && (
            <div>
              <label className="flex items-center gap-2 text-sm text-slate-300 select-none cursor-pointer mb-3">
                <input
                  type="checkbox"
                  checked={form.mirrorEnabled}
                  onChange={(e) => setForm((f) => ({ ...f, mirrorEnabled: e.target.checked }))}
                />
                {t("ledger.mirrorToggle")}
              </label>
              {showHelp && <p className="text-xs text-slate-500 -mt-2 mb-3">{t("ledger.mirrorHelp")}</p>}
              <label className="label">{t("ledger.forWhom")}</label>
              <div className="flex flex-wrap gap-2">
                {members.map((m) => {
                  const checked = form.participantIds.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`badge cursor-pointer select-none ${
                        checked
                          ? "border-neon-cyan/70 text-neon-cyan bg-neon-cyan/10"
                          : "border-ink-600 text-slate-400 hover:border-slate-400"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="hidden"
                        checked={checked}
                        onChange={() => toggleParticipant(m.id)}
                      />
                      {checked ? "✓ " : ""}
                      {m.username}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? t("common.saving") : t("common.save")}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}

      {rules.length === 0 ? (
        <p className="text-slate-500 text-sm py-8 text-center">{t("respawn.empty")}</p>
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className={`panel p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                rule.active ? "" : "opacity-50"
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-slate-100">{rule.title}</span>
                  {rule.kind === "contribution" ? (
                    <>
                      <span className="badge border-neon-green/60 text-neon-green">
                        💰 {t("respawn.kindContribution")}
                      </span>
                      {rule.treasuryCategoryName && (
                        <span className="badge border-neon-purple/50 text-neon-purple">
                          {rule.treasuryCategoryName}
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      {rule.categoryName && (
                        <span className="badge border-neon-purple/50 text-neon-purple">{rule.categoryName}</span>
                      )}
                      {rule.isTreasury && (
                        <span className="badge border-neon-gold/60 text-neon-gold">🏦 {t("ledger.treasuryBadge")}</span>
                      )}
                      {rule.installmentTotal && (
                        <span className="badge border-neon-cyan/50 text-neon-cyan">
                          🧾 {t("respawn.installmentBadge")} {rule.installmentCurrent}/{rule.installmentTotal}
                        </span>
                      )}
                    </>
                  )}
                  {!rule.active && (
                    <span className="badge border-slate-600 text-slate-500">{t("respawn.paused")}</span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {t("respawn.dayLabel")} {rule.dayOfMonth} ·{" "}
                  {rule.kind === "contribution" ? t("respawn.contributedBy") : t("ledger.paidByLine")}{" "}
                  <span className="text-slate-300">{rule.paidByUsername}</span>
                  {rule.kind !== "contribution" && !rule.isTreasury && !individual && (
                    <>
                      {" "}
                      · {rule.participantIds.length} {t("respawn.people")}
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg text-neon-green">
                  {CURRENCY_SYMBOL[rule.currency] || rule.currency} {rule.amount.toFixed(2)}
                </span>
                {canManage && (
                  <>
                    <button className="btn-secondary !px-2 !py-1 text-[10px]" onClick={() => toggleActive(rule)}>
                      {rule.active ? t("respawn.pause") : t("respawn.resume")}
                    </button>
                    <button className="btn-secondary !px-2 !py-1 text-[10px]" onClick={() => startEdit(rule)}>
                      {t("common.edit")}
                    </button>
                    <button className="btn-danger !px-2 !py-1 text-[10px]" onClick={() => remove(rule)}>
                      {t("common.delete")}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
