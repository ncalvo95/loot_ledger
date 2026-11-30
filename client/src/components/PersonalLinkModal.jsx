import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api.js";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import { useConfirm } from "../context/ConfirmContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

export default function PersonalLinkModal({ projectId, onClose }) {
  const { t, tError } = useLanguage();
  const confirmAction = useConfirm();
  const showError = useToast();
  const [loading, setLoading] = useState(true);
  const [currentLink, setCurrentLink] = useState(null);
  const [individualProjects, setIndividualProjects] = useState([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [linkRes, projectsRes] = await Promise.all([
          api.get(`/projects/${projectId}/personal-link`),
          api.get("/projects"),
        ]);
        const mine = projectsRes.active.filter((p) => p.type === "individual");
        setCurrentLink(linkRes.link);
        setIndividualProjects(mine);
        setSelected(linkRes.link ? String(linkRes.link.individualProjectId) : mine[0] ? String(mine[0].id) : "");
      } catch (err) {
        showError(tError(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId]);

  const save = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/projects/${projectId}/personal-link`, { individualProjectId: Number(selected) });
      onClose();
    } catch (err) {
      showError(tError(err));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    if (!(await confirmAction(t("ledger.personalLinkConfirmUnlink")))) return;
    setBusy(true);
    try {
      await api.delete(`/projects/${projectId}/personal-link`);
      onClose();
    } catch (err) {
      showError(tError(err));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/70 flex items-start justify-center overflow-y-auto px-4 py-8 z-30">
      <div className="panel p-6 w-full max-w-sm space-y-4 shadow-neon">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display uppercase tracking-widest text-neon-cyan text-sm">
            {t("ledger.personalLinkTitle")}
          </h3>
          <button className="btn-secondary !px-2 !py-1 text-[10px]" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>
        <p className="text-sm text-slate-400">{t("ledger.personalLinkSubtitle")}</p>

        {loading ? (
          <p className="text-slate-500 text-sm">{t("common.loading")}</p>
        ) : individualProjects.length === 0 ? (
          <p className="text-slate-500 text-sm">{t("ledger.personalLinkNoProjects")}</p>
        ) : (
          <>
            <select className="field" value={selected} onChange={(e) => setSelected(e.target.value)}>
              {individualProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.emoji ? `${p.emoji} ` : ""}
                  {p.name}
                </option>
              ))}
            </select>
            <div className="flex gap-3 pt-2">
              <button className="btn-primary" disabled={busy} onClick={save}>
                {busy ? t("common.saving") : t("common.save")}
              </button>
              {currentLink && (
                <button className="btn-danger" disabled={busy} onClick={unlink}>
                  {t("ledger.personalLinkUnlink")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
