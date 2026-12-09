import React, { useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

const CURRENCIES = [
  { code: "EUR", label: "EUR - Euro" },
  { code: "USD", label: "USD - Dolar" },
  { code: "ARS", label: "ARS - Peso Argentino" },
];

const PAYMENT_METHODS = ["cash", "card", "transfer", "other"];

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function ExpenseForm({
  projectId,
  members,
  categories,
  entities,
  paymentEntities,
  editingExpense,
  individual,
  onCreated,
  onCancel,
}) {
  const { t, tError, showHelp } = useLanguage();
  const showError = useToast();
  const { user } = useAuth();
  const [categoryId, setCategoryId] = useState(editingExpense?.categoryId || "");
  const [newCategory, setNewCategory] = useState("");
  const [entityId, setEntityId] = useState(editingExpense?.entityId || "");
  const [newEntity, setNewEntity] = useState("");
  const [title, setTitle] = useState(editingExpense?.title || "");
  const [currency, setCurrency] = useState(editingExpense?.currency || user?.defaultCurrency || "EUR");
  const [amount, setAmount] = useState(editingExpense ? String(editingExpense.amount) : "");
  const [paidBy, setPaidBy] = useState(editingExpense?.paidBy || user?.id || members[0]?.id || "");
  const [date, setDate] = useState(editingExpense?.date || today());
  const [participantIds, setParticipantIds] = useState(
    editingExpense ? editingExpense.participants.map((p) => p.userId) : members.map((m) => m.id)
  );
  const [paidByTreasury, setPaidByTreasury] = useState(!!editingExpense?.isTreasury);
  const [mirrorEnabled, setMirrorEnabled] = useState(editingExpense?.mirrorEnabled ?? true);
  const [paymentMethod, setPaymentMethod] = useState(editingExpense?.paymentMethod || "");
  const [paymentEntityId, setPaymentEntityId] = useState(editingExpense?.paymentEntityId || "");
  const [newPaymentEntity, setNewPaymentEntity] = useState("");
  const [secondaryEnabled, setSecondaryEnabled] = useState(editingExpense?.secondaryCurrency != null);
  const [secondaryCurrency, setSecondaryCurrency] = useState(editingExpense?.secondaryCurrency || "");
  const [secondaryAmount, setSecondaryAmount] = useState(
    editingExpense?.secondaryAmount != null ? String(editingExpense.secondaryAmount) : ""
  );
  const [useInstallments, setUseInstallments] = useState(false);
  const [installmentTotal, setInstallmentTotal] = useState("");
  const [installmentCurrent, setInstallmentCurrent] = useState("1");
  const [busy, setBusy] = useState(false);
  const hideSplit = individual || paidByTreasury;
  const usesPaymentEntity = paymentMethod === "card" || paymentMethod === "transfer";
  const exchangeRate =
    secondaryEnabled && Number(amount) > 0 && Number(secondaryAmount) > 0
      ? Number(secondaryAmount) / Number(amount)
      : null;

  const toggleParticipant = (id) => {
    setParticipantIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const reset = () => {
    setTitle("");
    setAmount("");
    setNewCategory("");
    setEntityId("");
    setNewEntity("");
    setParticipantIds(members.map((m) => m.id));
    setDate(today());
    setPaymentMethod("");
    setPaymentEntityId("");
    setNewPaymentEntity("");
    setSecondaryEnabled(false);
    setSecondaryCurrency("");
    setSecondaryAmount("");
    setUseInstallments(false);
    setInstallmentTotal("");
    setInstallmentCurrent("1");
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!hideSplit && participantIds.length === 0) {
      showError(t("ledger.forWhomError"));
      return;
    }
    setBusy(true);
    try {
      const payload = {
        title,
        currency,
        amount,
        paidBy: Number(paidBy),
        date,
        participantIds,
        paidByTreasury,
        mirrorEnabled,
      };
      if (newCategory.trim()) {
        payload.categoryName = newCategory.trim();
      } else if (categoryId) {
        payload.categoryId = Number(categoryId);
      }
      if (newEntity.trim()) {
        payload.entityName = newEntity.trim();
      } else if (entityId) {
        payload.entityId = Number(entityId);
      }
      if (paymentMethod) payload.paymentMethod = paymentMethod;
      if (usesPaymentEntity) {
        if (newPaymentEntity.trim()) payload.paymentEntityName = newPaymentEntity.trim();
        else if (paymentEntityId) payload.paymentEntityId = Number(paymentEntityId);
      }
      if (secondaryEnabled && secondaryCurrency && secondaryAmount) {
        payload.secondaryCurrency = secondaryCurrency;
        payload.secondaryAmount = secondaryAmount;
      }
      if (!editingExpense && useInstallments) {
        payload.installmentTotal = installmentTotal;
        payload.installmentCurrent = installmentCurrent;
      }
      if (editingExpense) {
        await api.put(`/projects/${projectId}/expenses/${editingExpense.id}`, payload);
      } else {
        await api.post(`/projects/${projectId}/expenses`, payload);
        reset();
      }
      onCreated();
    } catch (err) {
      showError(tError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="panel p-5 space-y-4 border-neon-green/30">
      <h3 className="font-display uppercase tracking-widest text-neon-green text-sm">
        {editingExpense ? t("ledger.editExpense") : t("ledger.newExpense")}
      </h3>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label">{t("ledger.category")}</label>
          <select
            className="field"
            value={newCategory ? "" : categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setNewCategory("");
            }}
            disabled={!!newCategory}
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
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
          />
        </div>

        <div>
          <label className="label">{t("ledger.entity")}</label>
          <select
            className="field"
            value={newEntity ? "" : entityId}
            onChange={(e) => {
              setEntityId(e.target.value);
              setNewEntity("");
            }}
            disabled={!!newEntity}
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
            value={newEntity}
            onChange={(e) => setNewEntity(e.target.value)}
          />
        </div>

        <div>
          <label className="label">{t("ledger.title")}</label>
          <input
            className="field"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("ledger.titlePlaceholder")}
            required
          />
        </div>

        <div>
          <label className="label">{t("ledger.amount")}</label>
          <div className="flex gap-2">
            <select className="field w-32" value={currency} onChange={(e) => setCurrency(e.target.value)}>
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
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
        </div>

        {!individual && (
          <div>
            <label className="label">{t("ledger.paidBy")}</label>
            <select className="field" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.username}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="label">{t("ledger.date")}</label>
          <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>

        <div>
          <label className="label">{t("ledger.paymentMethod")}</label>
          <select
            className="field"
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value);
              if (e.target.value !== "card" && e.target.value !== "transfer") {
                setPaymentEntityId("");
                setNewPaymentEntity("");
              }
            }}
          >
            <option value="">{t("ledger.paymentMethodNone")}</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {t(`ledger.paymentMethod_${m}`)}
              </option>
            ))}
          </select>
        </div>

        {usesPaymentEntity && (
          <div>
            <label className="label">{t("ledger.paymentEntity")}</label>
            <select
              className="field"
              value={newPaymentEntity ? "" : paymentEntityId}
              onChange={(e) => {
                setPaymentEntityId(e.target.value);
                setNewPaymentEntity("");
              }}
              disabled={!!newPaymentEntity}
            >
              <option value="">{t("ledger.noPaymentEntity")}</option>
              {paymentEntities.map((pe) => (
                <option key={pe.id} value={pe.id}>
                  {pe.name}
                </option>
              ))}
            </select>
            <input
              className="field mt-2"
              placeholder={t("ledger.newPaymentEntityPlaceholder")}
              value={newPaymentEntity}
              onChange={(e) => setNewPaymentEntity(e.target.value)}
            />
          </div>
        )}
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-300 select-none cursor-pointer">
        <input
          type="checkbox"
          checked={paidByTreasury}
          onChange={(e) => setPaidByTreasury(e.target.checked)}
        />
        {t("ledger.paidByTreasury")}
      </label>

      <div>
        <label className="flex items-center gap-2 text-sm text-slate-300 select-none cursor-pointer">
          <input
            type="checkbox"
            checked={secondaryEnabled}
            onChange={(e) => {
              setSecondaryEnabled(e.target.checked);
              if (!e.target.checked) {
                setSecondaryCurrency("");
                setSecondaryAmount("");
              }
            }}
          />
          {t("ledger.secondaryCurrencyToggle")}
        </label>
        {showHelp && secondaryEnabled && <p className="text-xs text-slate-500 mt-1">{t("ledger.secondaryCurrencyHelp")}</p>}
        {secondaryEnabled && (
          <div className="grid sm:grid-cols-2 gap-4 mt-2 max-w-md">
            <div>
              <label className="label !mb-1">{t("ledger.secondaryCurrency")}</label>
              <select className="field" value={secondaryCurrency} onChange={(e) => setSecondaryCurrency(e.target.value)}>
                <option value="">{t("ledger.secondaryCurrencyPick")}</option>
                {CURRENCIES.filter((c) => c.code !== currency).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label !mb-1">{t("ledger.secondaryAmount")}</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                className="field"
                value={secondaryAmount}
                onChange={(e) => setSecondaryAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
            {exchangeRate && (
              <p className="text-xs text-slate-500 sm:col-span-2">
                {t("ledger.exchangeRateLabel")}: 1 {currency} ≈ {exchangeRate.toFixed(4)} {secondaryCurrency}
              </p>
            )}
          </div>
        )}
      </div>

      {!editingExpense && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-slate-300 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={useInstallments}
              onChange={(e) => setUseInstallments(e.target.checked)}
            />
            {t("respawn.installments")}
          </label>
          {useInstallments && (
            <>
              <p className="text-xs text-slate-500">{t("ledger.installmentAmountHint")}</p>
              <div className="grid grid-cols-2 gap-3 max-w-xs">
              <div>
                <label className="label !mb-1">{t("respawn.installmentTotal")}</label>
                <input
                  type="number"
                  min="2"
                  className="field"
                  value={installmentTotal}
                  onChange={(e) => setInstallmentTotal(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label !mb-1">{t("respawn.installmentCurrent")}</label>
                <input
                  type="number"
                  min="1"
                  max={installmentTotal || undefined}
                  className="field"
                  value={installmentCurrent}
                  onChange={(e) => setInstallmentCurrent(e.target.value)}
                  required
                />
              </div>
              </div>
            </>
          )}
        </div>
      )}

      {!hideSplit && (
        <div>
          <label className="flex items-center gap-2 text-sm text-slate-300 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={mirrorEnabled}
              onChange={(e) => setMirrorEnabled(e.target.checked)}
            />
            {t("ledger.mirrorToggle")}
          </label>
          {showHelp && <p className="text-xs text-slate-500 mt-1">{t("ledger.mirrorHelp")}</p>}
        </div>
      )}

      {!hideSplit && (
        <div>
          <label className="label">{t("ledger.forWhom")}</label>
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const checked = participantIds.includes(m.id);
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
          {busy ? t("common.saving") : editingExpense ? t("common.save") : t("ledger.addExpense")}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            reset();
            onCancel();
          }}
        >
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
