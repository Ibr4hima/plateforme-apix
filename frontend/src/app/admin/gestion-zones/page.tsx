"use client";

import EntreprisePublicModal from "@/components/shared/EntreprisePublicModal";
import GeoCascadeSelect from "@/components/shared/GeoCascadeSelect";
import NaemaSelect from "@/components/shared/NaemaSelect";
import { FModal, FSection, FGrid, FLabel, FInput, FSelect, FButton, FButtonGhost, FError } from "@/components/shared/FormUI";
import RichTextEditor from "@/components/shared/RichTextEditor";
import { AlertTriangle, Building2, Check, ChevronDown, ChevronRight, Eye, FileText, Loader2, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { authHeaders } from "@/lib/authHeaders";
import { confirmer } from "@/components/shared/Confirmation";
import EnteteAdmin, { BoutonPrincipal, IconeModule } from "@/components/admin/EnteteAdmin";
import { ActionCarte, CarteAdmin, Donnee, EtatVide, STYLE_GRILLE, TexteContexte } from "@/components/admin/CarteAdmin";
import { ChampRecherche, Segments } from "@/components/admin/UIAdmin";
import { useLectureSeule } from "@/components/admin/LectureSeule";
import { SkeletonCards } from "@/components/shared/Skeleton";
import ErreurChargement from "@/components/shared/ErreurChargement";
import { badgePole, poleAccent, voile, POLE_COULEURS, normPole } from "@/lib/couleurs";

import { API_BASE } from "@/lib/api";
import { SANS_CACHE, lireFrais } from "@/lib/lireFrais";

import { LienDocument } from "@/components/shared/Visionneuse";
const TYPE_ZONES = [
  { key: "ZES", label: "Zones Économiques Spéciales",           code: "ZES", color: "var(--bleu)", bg: "rgb(var(--bleu-rgb) / 0.06)",  border: "rgb(var(--bleu-rgb) / 0.2)" },
  { key: "ZAI", label: "Zones Aménagées pour l'Investissement", code: "ZAI", color: "var(--orange)", bg: "rgb(var(--orange-rgb) / 0.06)", border: "rgb(var(--orange-rgb) / 0.2)" },
  { key: "ZFI", label: "Zones Franches Industrielles",          code: "ZFI", color: "var(--vert)", bg: "rgb(var(--vert-rgb) / 0.06)",  border: "rgb(var(--vert-rgb) / 0.2)" },
];

// Couleurs des pôles : une seule source, lib/couleurs – la copie locale avait
// divergé de la page publique.
const getPoleColor = (nom: string) => POLE_COULEURS[normPole(nom)] || "var(--bordure-forte)";
// Texte lisible de la même teinte sur un fond voilé : color-mix assombrit sans
// avoir à décomposer la couleur en canaux, ce qu'un jeton ne permettrait pas.
const darken = (couleur: string) => `color-mix(in srgb, ${couleur} 62%, var(--encre))`;

const EMPTY_ZONE_FORM = {
  nom_zone: "", description: "",
  secteur_ids: [] as number[],
  branche_ids: [] as number[],
  activite_ids: [] as number[],
  pole_id: "" as string | number,
  date_creation: "", decret_creation: "", superficie: "",
  region_id: "" as string | number,
  departement_id: "" as string | number,
  arrondissement_id: "" as string | number,
};

// ── Modal ajout/modif zone ────────────────────────────────────────────────────
function ZoneModal({ open, onClose, onSaved, typeZone, editZone }: {
  open: boolean; onClose: () => void; onSaved: () => void;
  typeZone: string; editZone: any | null;
}) {
  const [form,          setForm]          = useState<any>({ ...EMPTY_ZONE_FORM });
  const [pdfQueue,      setPdfQueue]      = useState<{ file: File; titre: string }[]>([]);
  const [fichiers,      setFichiers]      = useState<any[]>([]);
  const [saving,        setSaving]        = useState(false);
  const [saveOk,        setSaveOk]        = useState(false);
  const [error,         setError]         = useState("");
  const [regionId,      setRegionId]      = useState<number | null>(null);
  const [depId,         setDepId]         = useState<number | null>(null);
  const [poles,         setPoles]         = useState<any[]>([]);
  const [poleRegionIds, setPoleRegionIds] = useState<number[]>([]);   // ← NOUVEAU
  // Le type de la zone : celui de la zone modifiée, ou à choisir pour une
  // nouvelle – la page montre toutes les zones, aucun type n'y est retenu.
  const [type,          setType]          = useState(typeZone);

  // Charger les pôles une fois
  useEffect(() => {
    fetch(`${API_BASE}/zones-types/poles`).then(r => r.json()).then(setPoles).catch(() => {});
  }, []);

  // Init form à l'ouverture
  useEffect(() => {
    if (!open) return;
    setSaveOk(false); setError(""); setPdfQueue([]);
    setType(editZone ? editZone.type_zone : typeZone);
    if (editZone) {
      setForm({
        nom_zone:          editZone.nom_zone          || "",
        description:       editZone.description       || "",
        secteur_ids:       editZone.secteur_ids       || [],
        branche_ids:       editZone.branche_ids       || [],
        activite_ids:      editZone.activite_ids      || [],
        pole_id:           editZone.pole_id           ?? "",
        date_creation:     editZone.date_creation     || "",
        decret_creation:   editZone.decret_creation   || "",
        superficie:        editZone.superficie != null
          ? (() => { const [int, dec] = String(editZone.superficie).replace(".", ",").split(",");
                     const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
                     return dec !== undefined ? `${g},${dec}` : g; })()
          : "",
        region_id:         editZone.region_id         || "",
        departement_id:    editZone.departement_id    || "",
        arrondissement_id: editZone.arrondissement_id || "",
      });
      setFichiers(editZone.fichiers || []);
      setRegionId(editZone.region_id || null);
      setDepId(editZone.departement_id || null);
      // Init poleRegionIds depuis le pôle de la zone en édition
      if (editZone.pole_id) {
        const pole = poles.find((p: any) => p.id === editZone.pole_id);
        setPoleRegionIds(pole?.region_ids || []);
      } else {
        setPoleRegionIds([]);
      }
    } else {
      setForm({ ...EMPTY_ZONE_FORM });
      setFichiers([]);
      setRegionId(null);
      setDepId(null);
      setPoleRegionIds([]);
    }
  }, [open, editZone]);   // NE PAS mettre `poles` en dépendance – ça bouclerait

  if (!open) return null;

  const update = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  // ── Changement de pôle → restreindre les régions ─────────────────────────
  const handlePoleChange = (poleIdStr: string) => {
    const poleId = poleIdStr ? parseInt(poleIdStr) : null;
    update("pole_id", poleId || "");
    // Réinitialiser la localisation quand le pôle change
    update("region_id",         "");
    update("departement_id",    "");
    update("arrondissement_id", "");
    setRegionId(null);
    setDepId(null);
    // Restreindre les régions aux régions du pôle
    if (poleId) {
      const pole = poles.find((p: any) => p.id === poleId);
      setPoleRegionIds(pole?.region_ids || []);
    } else {
      setPoleRegionIds([]);
    }
  };

  const handleSave = async () => {
    if (!editZone && !type) { setError("Le type de zone est obligatoire"); return; }
    if (!form.nom_zone.trim()) { setError("La dénomination est obligatoire"); return; }
    setSaving(true); setError("");
    try {
      const secIds: number[] = form.secteur_ids  || [];
      const braIds: number[] = form.branche_ids  || [];
      const actIds: number[] = form.activite_ids || [];

      const url    = editZone ? `${API_BASE}/zones-types/${editZone.id}` : `${API_BASE}/zones-types`;
      const method = editZone ? "PATCH" : "POST";
      let res: Response;

      if (editZone) {
        res = await fetch(url, {
          method, headers: { "Content-Type": "application/json", ...(await authHeaders()) },
          body: JSON.stringify({
            nom_zone:          form.nom_zone,
            pole_id:           form.pole_id           ? String(form.pole_id)           : "0",
            description:       form.description       ?? "",
            date_creation:     form.date_creation      ?? "",
            decret_creation:   form.decret_creation    ?? "",
            superficie:        (form.superficie ?? "").replace(/\s/g, "").replace(",", "."),
            region_id:         form.region_id         ? String(form.region_id)         : "0",
            departement_id:    form.departement_id    ? String(form.departement_id)    : "0",
            arrondissement_id: form.arrondissement_id ? String(form.arrondissement_id) : "0",
            secteur_ids:  JSON.stringify(secIds),
            branche_ids:  JSON.stringify(braIds),
            activite_ids: JSON.stringify(actIds),
          }),
        });
      } else {
        const fd = new FormData();
        fd.append("nom_zone",        form.nom_zone);
        fd.append("type_zone",       type);
        fd.append("pole_id",         form.pole_id        ? String(form.pole_id)        : "0");
        fd.append("description",     form.description    ?? "");
        fd.append("date_creation",   form.date_creation  ?? "");
        fd.append("decret_creation", form.decret_creation ?? "");
        fd.append("superficie",      (form.superficie ?? "").replace(/\s/g, "").replace(",", "."));
        fd.append("secteur_ids",     JSON.stringify(secIds));
        fd.append("branche_ids",     JSON.stringify(braIds));
        fd.append("activite_ids",    JSON.stringify(actIds));
        fd.append("est_publie",      "true");
        if (form.region_id)         fd.append("region_id",         String(form.region_id));
        if (form.departement_id)    fd.append("departement_id",    String(form.departement_id));
        if (form.arrondissement_id) fd.append("arrondissement_id", String(form.arrondissement_id));
        res = await fetch(url, { method, headers: await authHeaders(), body: fd });
      }

      if (!res.ok) throw new Error(`Erreur ${res.status}`);
      const zone = await res.json();

      for (const p of pdfQueue) {
        const fd2 = new FormData();
        fd2.append("titre",   p.titre || p.file.name);
        fd2.append("fichier", p.file);
        await fetch(`${API_BASE}/zones-types/${zone.id}/fichiers`, { method: "POST", headers: await authHeaders(), body: fd2 });
      }

      setSaveOk(true);
      setTimeout(() => { onClose(); onSaved(); }, 700);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const supprimerFichier = async (fichId: string) => {
    if (!editZone) return;
    await fetch(`${API_BASE}/zones-types/${editZone.id}/fichiers/${fichId}`, { method: "DELETE", headers: await authHeaders() });
    setFichiers(prev => prev.filter((f: any) => f.id !== fichId));
  };

  const t = TYPE_ZONES.find(tz => tz.key === type);
  const localisationBloquee = !form.pole_id;

  return (
    <FModal open={open} onClose={onClose} maxWidth={680}
      title={editZone ? "Modifier la zone" : "Nouvelle zone"}
      subtitle={t?.label}
      footer={<>
        <FButtonGhost onClick={onClose}>Annuler</FButtonGhost>
        <FButton onClick={handleSave} disabled={saving || saveOk} loading={saving} success={saveOk}>
          {saveOk ? "Enregistré !" : saving ? "Enregistrement…" : editZone ? "Modifier" : "Créer la zone"}
        </FButton>
      </>}>

      {/* Identification */}
      <FSection title="Identification">
        {!editZone && (
          <div style={{ marginBottom: 14 }}>
            <FLabel>Type de zone *</FLabel>
            <FSelect value={type} onChange={e => setType(e.target.value)}>
              <option value="">– Sélectionner un type –</option>
              {TYPE_ZONES.map(x => <option key={x.key} value={x.key}>{x.code} – {x.label}</option>)}
            </FSelect>
          </div>
        )}
        <FGrid cols="1fr 1fr">
          <div>
            <FLabel>Dénomination *</FLabel>
            <FInput value={form.nom_zone} onChange={e => update("nom_zone", e.target.value)} placeholder={`Ex : ${type || "ZES"} de Diamniadio`} />
          </div>
          <div>
            <FLabel>Pôle territorial *</FLabel>
            <FSelect value={form.pole_id || ""} onChange={e => handlePoleChange(e.target.value)}>
              <option value="">– Sélectionner un pôle d'abord –</option>
              {poles.map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.pole_territoire}{p.localisation ? ` – ${p.localisation}` : ""}
                </option>
              ))}
            </FSelect>
          </div>
        </FGrid>
      </FSection>

      {/* Localisation – grisée si pas de pôle, restreinte aux régions du pôle */}
      <div style={{ opacity: localisationBloquee ? 0.45 : 1, pointerEvents: localisationBloquee ? "none" : "auto", transition: "opacity 0.2s" }}>
        <FSection title="Localisation">
          <GeoCascadeSelect
            regionId={form.region_id || null}
            departementId={form.departement_id || null}
            arrondissementId={form.arrondissement_id || null}
            filterRegionIds={poleRegionIds.length > 0 ? poleRegionIds : undefined}
            onChangeRegion={id => { update("region_id", id || ""); update("departement_id", ""); update("arrondissement_id", ""); setRegionId(id); setDepId(null); }}
            onChangeDepartement={id => { update("departement_id", id || ""); update("arrondissement_id", ""); setDepId(id); }}
            onChangeArrondissement={id => update("arrondissement_id", id || "")}
          />
        </FSection>
      </div>

      {/* Informations officielles */}
      <FSection title="Informations officielles">
        <FGrid cols={2} gap={10} style={{ marginBottom: 10 }}>
          <div>
            <FLabel>Date de création</FLabel>
            <FInput type="date" value={form.date_creation} max={new Date().toISOString().split("T")[0]} onChange={e => update("date_creation", e.target.value)} />
          </div>
          <div>
            <FLabel>Superficie (hectares)</FLabel>
            <FInput type="text" inputMode="decimal" value={form.superficie}
              onChange={e => {
                // Chiffres et virgule uniquement ; le « . » du clavier devient « , »,
                // une seule virgule, et milliers groupés à la saisie (1 000 000).
                let s = e.target.value.replace(/[^\d.,]/g, "").replace(/\./g, ",");
                const i = s.indexOf(",");
                if (i !== -1) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/,/g, "");
                const [int, dec] = s.split(",");
                const g = (int || "").replace(/\B(?=(\d{3})+(?!\d))/g, " ");
                update("superficie", dec !== undefined ? `${g},${dec}` : g);
              }}
              placeholder="Ex : 1 700,50" />
          </div>
        </FGrid>
        <div>
          <FLabel>Décret de création</FLabel>
          {(() => {
            // Préfixe « Décret n° » figé : l'utilisateur ne saisit que le numéro et la date.
            const DECRET_RE = /^\s*d[ée]cret\s*n[°o]?\s*/i;
            const suffixe = (form.decret_creation || "").replace(DECRET_RE, "");
            return (
              <div style={{ display: "flex", alignItems: "stretch" }}>
                <span style={{ display: "flex", alignItems: "center", padding: "0 13px", background: "var(--carte-douce)", border: "1px solid var(--bordure-forte)", borderRight: "none", borderRadius: "6px 0 0 6px", fontSize: 13, fontWeight: 600, color: "var(--texte)", whiteSpace: "nowrap" as const, flexShrink: 0 }}>Décret n°</span>
                <FInput value={suffixe}
                  onChange={e => { const v = e.target.value.replace(DECRET_RE, ""); update("decret_creation", v.trim() ? `Décret n° ${v}` : ""); }}
                  placeholder="2002-1036"
                  style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }} />
              </div>
            );
          })()}
        </div>
      </FSection>

      {/* Classification NAEMA */}
      <FSection title="Activité(s) autorisées">
        <NaemaSelect
          secteurIds={form.secteur_ids || []}
          brancheIds={form.branche_ids || []}
          activiteIds={form.activite_ids || []}
          onChangeSecteurs={ids => update("secteur_ids", ids)}
          onChangeBranches={ids => update("branche_ids", ids)}
          onChangeActivites={ids => update("activite_ids", ids)}
        />
      </FSection>

      {/* Description */}
      <FSection title="Description">
        <RichTextEditor value={form.description} onChange={v => update("description", v)}/>
      </FSection>

      {/* Documents */}
      <FSection title="Documents">
        {fichiers.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 8 }}>
            {fichiers.map((f: any) => (
              <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "rgb(var(--bleu-rgb) / 0.05)", border: "1px solid rgb(var(--bleu-rgb) / 0.15)", borderRadius: 6, padding: "8px 12px" }}>
                <FileText size={13} style={{ color: "var(--bleu)" }} />
                <span style={{ fontSize: 13, flex: 1, color: "var(--encre)", fontWeight: 500 }}>{f.titre || f.fichier_nom}</span>
                <button onClick={() => supprimerFichier(f.id)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}><X size={13} style={{ color: "var(--danger)" }} /></button>
              </div>
            ))}
          </div>
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderRadius: 6, cursor: "pointer", border: "2px dashed var(--bordure-forte)", background: "var(--carte-douce)", transition: "border-color 0.15s" }}
          onMouseEnter={e => e.currentTarget.style.borderColor = "var(--bleu)"}
          onMouseLeave={e => e.currentTarget.style.borderColor = "var(--bordure-forte)"}>
          <Upload size={14} color="var(--gris)" />
          <span style={{ fontSize: 13, color: "var(--gris)" }}>Ajouter un ou plusieurs PDF</span>
          <input type="file" accept=".pdf" multiple style={{ display: "none" }}
            onChange={e => { const files = Array.from(e.target.files || []); setPdfQueue(prev => [...prev, ...files.map(f => ({ file: f, titre: f.name.replace(/\.pdf$/i, "") }))]); e.target.value = ""; }} />
        </label>
        {pdfQueue.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 8 }}>
            {pdfQueue.map((p, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, background: "rgb(var(--violet-rgb) / 0.05)", border: "1px solid rgb(var(--violet-rgb) / 0.2)", borderRadius: 6, padding: "8px 12px" }}>
                <FileText size={13} style={{ color: "var(--violet)" }} />
                <input value={p.titre} onChange={e => setPdfQueue(prev => prev.map((x, j) => j === i ? { ...x, titre: e.target.value } : x))} placeholder="Titre du document"
                  style={{ flex: 1, background: "transparent", border: "none", borderBottom: "1px solid rgb(var(--violet-rgb) / 0.3)", outline: "none", fontSize: 12.5, padding: "2px 0", fontFamily: "var(--font-google-sans)" }} />
                <button onClick={() => setPdfQueue(prev => prev.filter((_, j) => j !== i))} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}><X size={13} style={{ color: "var(--danger)" }} /></button>
              </div>
            ))}
            <p style={{ fontSize: 11, color: "var(--gris)" }}>Les fichiers seront téléversés à l&apos;enregistrement.</p>
          </div>
        )}
      </FSection>

      {error && <FError>{error}</FError>}
    </FModal>
  );
}

// ── Modal ajout entreprises avec statuts ─────────────────────────────────────
const STATUT_CONFIG: Record<string,{label:string;color:string;bg:string;border:string}> = {
  installee:    { label:"Installée",    color:"var(--vert)", bg:"rgb(var(--vert-rgb) / 0.08)",  border:"rgb(var(--vert-rgb) / 0.2)"  },
  eligible:     { label:"Éligible",     color:"var(--orange)", bg:"rgb(var(--orange-rgb) / 0.08)",  border:"rgb(var(--orange-rgb) / 0.2)"  },
  non_eligible: { label:"Non éligible", color:"var(--gris)", bg:"var(--carte-douce)",               border:"var(--bordure-forte)"              },
};

// ── LA GARDE DU RATTACHEMENT, À L'ÉCRAN ──────────────────────────────────────
// Rattacher une entreprise à une zone comme « installée » complète sa fiche de
// ce qui lui manque – région, département, arrondissement, pôle, repris de la
// zone – et signale ce qui contredit la zone sans l'écraser : la fiche peut
// avoir raison contre le rattachement (zones_types._accorder_a_la_zone). Le
// serveur le dit dans sa réponse (`complete`, `avertissement`) ; ces phrases
// se lisent ici, une par ligne, dans la teinte de ce qu'elles disent.
type AvisGarde = { complete?: string; avertissement?: string; echec?: string };
const TEINTES_AVIS = {
  complete:      { teinte: "var(--vert)",   rgb: "var(--vert-rgb)"   },
  avertissement: { teinte: "var(--orange)", rgb: "var(--orange-rgb)" },
  echec:         { teinte: "var(--danger)", rgb: "var(--danger-rgb)" },
} as const;

function LigneAvis({ genre, children }: { genre: keyof typeof TEINTES_AVIS; children: React.ReactNode }) {
  const { teinte, rgb } = TEINTES_AVIS[genre];
  return (
    <p style={{ fontSize: 12.5, color: "var(--texte)", lineHeight: 1.6, padding: "9px 12px",
      borderRadius: 6, background: `rgb(${rgb} / 0.07)`, borderLeft: `3px solid ${teinte}` }}>{children}</p>
  );
}

function EntreprisesModal({ open, onClose, zoneId, onSaved, zoneNom }: {
  open:boolean; onClose:()=>void; zoneId:string; onSaved:()=>void; zoneNom:string;
}) {
  const [search,  setSearch]  = useState("");
  const [all,     setAll]     = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);
  const [saveOk,  setSaveOk]  = useState(false);
  const [filtre,  setFiltre]  = useState<"eligible"|"installee"|"non_eligible"|"tous">("eligible");
  const [choix,   setChoix]   = useState<Record<number,"eligible"|"installee">>({});
  // Le bilan de l'enregistrement, quand la garde a complété ou relevé quelque
  // chose : il prend la place de la liste jusqu'à la fermeture.
  const [bilan,   setBilan]   = useState<{ enregistres: number; complete: string[]; avertissement: string[]; echec: string[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    setChoix({}); setSearch(""); setSaveOk(false); setBilan(null); setLoading(true);
    fetch(`${API_BASE}/zones-types/${zoneId}/entreprises-eligibles`)
      .then(r=>r.json()).then(setAll).catch(()=>{}).finally(()=>setLoading(false));
  }, [open, zoneId]);

  if (!open) return null;

  const filtered = all
    .filter(e=>filtre==="tous"?true:e.statut===filtre)
    .filter(e=>e.nom.toLowerCase().includes(search.toLowerCase())||(e.region_nom||"").toLowerCase().includes(search.toLowerCase()));

  const toggleChoix = (e:any) => {
    if (e.statut==="non_eligible") return;
    setChoix(prev=>{
      const cur=prev[e.id];
      if (cur===undefined) return {...prev,[e.id]:e.statut==="installee"?"installee":"eligible"};
      if (cur==="eligible") return {...prev,[e.id]:"installee"};
      const next={...prev}; delete next[e.id]; return next;
    });
  };

  // Chaque rattachement rapporte ce que la garde a fait ou relevé. Sans rien
  // à en dire, la fenêtre se ferme seule, comme avant ; sinon le bilan reste
  // à l'écran jusqu'à ce qu'on le ferme. Un rattachement qui échoue ne
  // retient pas les suivants, et il est dit.
  const handleSauvegarder = async () => {
    const entries=Object.entries(choix);
    if (!entries.length) return;
    setSaving(true);
    const b = { enregistres: 0, complete: [] as string[], avertissement: [] as string[], echec: [] as string[] };
    try {
      for (const [eid,statut] of entries) {
        try {
          const r = await fetch(`${API_BASE}/zones-types/${zoneId}/entreprises?entreprise_id=${eid}&statut=${statut}`,{method:"POST",headers:await authHeaders()});
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const d: AvisGarde = await r.json();
          b.enregistres++;
          if (d.complete) b.complete.push(d.complete);
          if (d.avertissement) b.avertissement.push(d.avertissement);
        } catch (err) {
          console.error(err);
          const nom = all.find(e => String(e.id) === eid)?.nom;
          b.echec.push(`${nom ? `« ${nom} »` : "Une entreprise"} : le rattachement n'a pas été enregistré.`);
        }
      }
      if (b.enregistres) onSaved();
      if (b.complete.length || b.avertissement.length || b.echec.length) setBilan(b);
      else { setSaveOk(true); setTimeout(onClose, 700); }
    } finally { setSaving(false); }
  };

  const nbI=all.filter(e=>e.statut==="installee").length;
  const nbE=all.filter(e=>e.statut==="eligible").length;
  const nbN=all.filter(e=>e.statut==="non_eligible").length;
  const nbChoix=Object.keys(choix).length;

  return (
    <div onClick={e=>{if(e.target===e.currentTarget)onClose();}}
      style={{position:"fixed",inset:0,background:"rgb(var(--encre-rgb) / 0.45)",backdropFilter:"blur(8px)",zIndex:400,display:"flex",alignItems:"center",justifyContent:"center",padding:24}}>
      <style>{`@keyframes vueIn{from{opacity:0;transform:translateY(10px) scale(0.985);}to{opacity:1;transform:none;}}`}</style>
      <div style={{background:"var(--carte)",borderRadius:6,width:"100%",maxWidth:720,maxHeight:"90vh",display:"flex",flexDirection:"column",border:"1px solid var(--filet-carte)",boxShadow:"var(--ombre-2)",overflow:"hidden",animation:"vueIn 0.22s ease"}}>
        {/* Header */}
        <div style={{padding:"18px 28px 14px",borderBottom:"1px solid var(--bordure)",flexShrink:0}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:16,marginBottom:12}}>
            <div style={{minWidth:0}}>
              <h2 style={{fontWeight:800,fontSize:"1.1rem",color:"var(--encre)",lineHeight:1.3}}>Entreprises – {zoneNom}</h2>
              {/* Les comptes d'avant l'enregistrement : faux une fois le bilan affiché */}
              {!bilan && <div style={{display:"flex",gap:6,flexWrap:"wrap" as const,marginTop:8}}>
                {nbI>0&&<span style={{display:"inline-flex",alignItems:"center",fontSize:10.5,fontWeight:700,color:"var(--vert)",background:"rgb(var(--vert-rgb) / 0.08)",padding:"3px 10px",borderRadius:6}}>{nbI} installée{nbI>1?"s":""}</span>}
                <span style={{display:"inline-flex",alignItems:"center",fontSize:10.5,fontWeight:700,color:"var(--orange)",background:"rgb(var(--orange-rgb) / 0.08)",padding:"3px 10px",borderRadius:6}}>{nbE} éligible{nbE>1?"s":""}</span>
                <span style={{display:"inline-flex",alignItems:"center",fontSize:10.5,fontWeight:700,color:"var(--gris-fort)",background:"var(--carte-douce)",padding:"3px 10px",borderRadius:6}}>{nbN} non éligible{nbN>1?"s":""}</span>
              </div>}
            </div>
            <button onClick={onClose}
              style={{background:"var(--carte-douce)",border:"none",cursor:"pointer",borderRadius:6,width:32,height:32,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,transition:"background 0.15s"}}
              onMouseEnter={ev=>(ev.currentTarget.style.background="var(--fond-creux2)")}
              onMouseLeave={ev=>(ev.currentTarget.style.background="var(--carte-douce)")}>
              <X size={15} color="var(--texte)"/>
            </button>
          </div>
          {/* Filtres – sans objet une fois le bilan affiché : la liste a changé */}
          {!bilan && <>
          <div style={{display:"flex",gap:6,marginBottom:12,flexWrap:"wrap" as const}}>
            {([{v:"eligible",l:`Éligibles (${nbE})`},{v:"installee",l:`Installées (${nbI})`},{v:"non_eligible",l:`Non éligibles (${nbN})`},{v:"tous",l:"Toutes"}] as {v:string;l:string}[]).map(f=>(
              <button key={f.v} onClick={()=>setFiltre(f.v as any)} aria-pressed={filtre===f.v} className="ds-chip">
                {f.l}
              </button>
            ))}
          </div>
          <div style={{position:"relative"}}>
            <Search size={13} style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"var(--gris)"}}/>
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Rechercher…"
              style={{width:"100%",background:"var(--carte)",border:"1px solid var(--bordure-forte)",borderRadius:6,padding:"8px 12px 8px 32px",fontSize:13,color:"var(--encre)",outline:"none",boxSizing:"border-box" as const,fontFamily:"var(--font-google-sans)"}}/>
          </div>
          </>}
        </div>
        {/* Liste – ou le bilan de l'enregistrement */}
        <div style={{flex:1,overflowY:"auto",padding:"12px 28px"}}>
          {bilan ? (
            <div role="status" style={{display:"flex",flexDirection:"column",gap:18,padding:"8px 0 12px"}}>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <span aria-hidden style={{width:28,height:28,borderRadius:6,flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",
                  background:bilan.enregistres?"rgb(var(--vert-rgb) / 0.10)":"rgb(var(--danger-rgb) / 0.08)"}}>
                  {bilan.enregistres?<Check size={15} color="var(--vert)"/>:<X size={15} color="var(--danger)"/>}
                </span>
                <p style={{fontSize:14,fontWeight:800,color:"var(--encre)"}}>
                  {bilan.enregistres
                    ?`${bilan.enregistres} rattachement${bilan.enregistres>1?"s":""} enregistré${bilan.enregistres>1?"s":""}`
                    :"Aucun rattachement n'a été enregistré"}
                </p>
              </div>
              {([["complete","Fiches complétées"],["avertissement","À vérifier"],["echec","Non enregistrés"]] as const).map(([genre,titre])=>
                bilan[genre].length>0&&(
                  <section key={genre}>
                    <p style={{fontSize:10.5,fontWeight:700,color:TEINTES_AVIS[genre].teinte,letterSpacing:"0.14em",textTransform:"uppercase" as const,marginBottom:8}}>{titre}</p>
                    <div style={{display:"flex",flexDirection:"column",gap:6}}>
                      {bilan[genre].map((texte,i)=><LigneAvis key={i} genre={genre}>{texte}</LigneAvis>)}
                    </div>
                  </section>
                ))}
              {bilan.avertissement.length>0&&(
                <p style={{fontSize:12,color:"var(--gris)",lineHeight:1.6}}>
                  Ce qui contredit la zone n&apos;a pas été modifié : la fiche peut avoir raison contre le
                  rattachement. Ces fiches figurent dans l&apos;onglet « À vérifier » de la page Entreprises installées.
                </p>
              )}
            </div>
          ) : loading
            ?<div style={{display:"flex",justifyContent:"center",padding:40}}><Loader2 size={22} style={{color:"var(--gris)",animation:"spin 1s linear infinite"}}/></div>
            :filtered.length===0
              ?<p style={{textAlign:"center",color:"var(--gris)",fontSize:13,padding:"24px 0"}}>Aucun résultat</p>
              :<div style={{display:"flex",flexDirection:"column",gap:5}}>
                {filtered.map((e:any)=>{
                  const curChoix=choix[e.id];
                  const isChoisi=curChoix!==undefined;
                  const statutAff=isChoisi?curChoix:e.statut;
                  const cfg=STATUT_CONFIG[statutAff];
                  const clickable=e.statut!=="non_eligible";
                  // Installée ici, elle resterait comptée dans la région de sa
                  // fiche : on le dit avant l'enregistrement. Éligible, rien
                  // d'anormal – elle peut venir s'installer.
                  const horsRegion=e.hors_region&&statutAff==="installee";
                  return (
                    <div key={e.id} onClick={()=>clickable&&toggleChoix(e)}
                      style={{display:"flex",alignItems:"center",gap:10,padding:"9px 12px",borderRadius:6,cursor:clickable?"pointer":"default",borderTop:`1px solid ${isChoisi?cfg.color:cfg.border}`,borderRight:`1px solid ${isChoisi?cfg.color:cfg.border}`,borderBottom:`1px solid ${isChoisi?cfg.color:cfg.border}`,borderLeft:`3px solid ${cfg.color}`,background:isChoisi?cfg.bg:"var(--carte)",transition:"all 0.12s",opacity:e.statut==="non_eligible"?0.5:1}}>
                      <div style={{width:16,height:16,borderRadius:6,flexShrink:0,border:`2px solid ${isChoisi?cfg.color:"var(--bordure-forte)"}`,background:isChoisi?cfg.color:"transparent",display:"flex",alignItems:"center",justifyContent:"center"}}>
                        {isChoisi&&<svg width="8" height="6" viewBox="0 0 8 6" fill="none"><path d="M1 3L3 5L7 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                      </div>
                      <div style={{width:32,height:32,borderRadius:6,background:cfg.bg,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                        <Building2 size={14} style={{color:cfg.color}}/>
                      </div>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontWeight:600,fontSize:13,color:"var(--encre)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{e.nom}</div>
                        <div style={{fontSize:11,color:"var(--gris)",marginTop:1}}>
                          {[e.forme_juridique,e.region_nom].filter(Boolean).join(" · ")}
                          {e.activites_communes?.length>0&&<span style={{color:"var(--bleu)",marginLeft:6}}>· {e.activites_communes.length} activité{e.activites_communes.length>1?"s":""} commune{e.activites_communes.length>1?"s":""}</span>}
                          {horsRegion&&(
                            <span title="Sa fiche porte une autre région que la zone : installée ici, elle resterait comptée dans sa région actuelle. Corrigez sa région si elle est bien dans la zone."
                              style={{display:"inline-flex",alignItems:"center",gap:4,color:"var(--orange)",fontWeight:650,marginLeft:6}}>
                              · <AlertTriangle size={11} aria-hidden/> Autre région que la zone
                            </span>
                          )}
                        </div>
                      </div>
                      <span style={{fontSize:10,fontWeight:700,color:cfg.color,background:cfg.bg,border:`1px solid ${cfg.border}`,padding:"2px 8px",borderRadius:6,flexShrink:0}}>{cfg.label}</span>
                    </div>
                  );
                })}
              </div>}
        </div>
        {/* Footer */}
        <div style={{padding:"14px 28px",borderTop:"1px solid var(--bordure)",background:"var(--carte-douce)",display:"flex",justifyContent:"space-between",alignItems:"center",flexShrink:0}}>
          {bilan ? <>
            <span />
            <button onClick={onClose} className="ds-bouton ds-bouton--primaire" autoFocus>Fermer</button>
          </> : <>
          <span style={{fontSize:12,color:nbChoix>0?"var(--encre)":"var(--gris)"}}>
            {nbChoix>0?<span style={{fontWeight:600}}>{nbChoix} à enregistrer</span>:`${filtered.length} affiché${filtered.length>1?"s":""}`}
          </span>
          <div style={{display:"flex",gap:10}}>
            <button onClick={onClose} className="ds-bouton ds-bouton--secondaire">Fermer</button>
            <button onClick={handleSauvegarder} disabled={!nbChoix||saving||saveOk} className="ds-bouton ds-bouton--primaire"
              style={saveOk?{background:"var(--vert-action)",opacity:1}:undefined}>
              {saving?<><Loader2 size={13} style={{animation:"spin 1s linear infinite"}}/> Enregistrement…</>:saveOk?<><Check size={13}/> Enregistré</>:`Enregistrer (${nbChoix})`}
            </button>
          </div>
          </>}
        </div>
      </div>
    </div>
  );
}

function OngletPoles() {
  const [poles,    setPoles]    = useState<any[]>([]);
  const [regions,  setRegions]  = useState<any[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [saving,   setSaving]   = useState<number|"new"|null>(null);
  const [forms,    setForms]    = useState<Record<string|number, any>>({});
  const [expanded, setExpanded] = useState<number|"new"|null>(null);
  const [error,    setError]    = useState("");

  const charger = useCallback(async () => {
    setLoading(true);
    try {
      const [p, r] = await Promise.all([
        fetch(`${API_BASE}/zones-types/poles`).then(r => r.json()),
        fetch(`${API_BASE}/entreprises/ref/regions`).then(r => r.json()),
      ]);
      setPoles(p); setRegions(r);
      const init: Record<string|number, any> = {};
      p.forEach((pole: any) => {
        init[pole.id] = { pole_territoire: pole.pole_territoire, localisation: pole.localisation || "", description: pole.description || "", region_ids: pole.region_ids || [] };
      });
      setForms(init);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  const updateForm = (id: number|"new", k: string, v: any) =>
    setForms(prev => ({ ...prev, [id]: { ...(prev[id] || {}), [k]: v } }));

  const toggleRegion = (id: number|"new", regionId: number) => {
    const current = forms[id]?.region_ids || [];
    const next = current.includes(regionId) ? current.filter((r: number) => r !== regionId) : [...current, regionId];
    updateForm(id, "region_ids", next);
    updateForm(id, "localisation", regions.filter(r => next.includes(r.id)).map(r => r.nom).join(", "));
  };

  const handleSave = async (id: number|"new") => {
    const f = forms[id] || {};
    if (!f.pole_territoire?.trim()) { setError("Le nom est obligatoire"); return; }
    setSaving(id); setError("");
    try {
      const url = id === "new" ? `${API_BASE}/zones-types/poles` : `${API_BASE}/zones-types/poles/${id}`;
      const res = await fetch(url, { method: id === "new" ? "POST" : "PATCH", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(f) });
      const saved = await res.json().catch(() => null);
      // Téléverser les PDF en attente
      const poleId = id === "new" ? saved?.id : id;
      if (poleId) {
        for (const p of (f.pdfQueue || [])) {
          const fd = new FormData();
          fd.append("titre", p.titre);
          fd.append("fichier", p.file);
          await fetch(`${API_BASE}/zones-types/poles/${poleId}/fichiers`, { method: "POST", headers: await authHeaders(), body: fd });
        }
      }
      setExpanded(null);
      setForms(prev => { const n = { ...prev }; if (id === "new") delete n["new"]; return n; });
      charger();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(null); }
  };

  const supprimerPoleFichier = async (poleId: number, fichierId: number) => {
    await fetch(`${API_BASE}/zones-types/poles/${poleId}/fichiers/${fichierId}`, { method: "DELETE", headers: await authHeaders() });
    charger();
  };

  const handleDelete = async (id: number) => {
    if (!(await confirmer("Supprimer ce pôle ? Les zones liées perdront leur pôle."))) return;
    await fetch(`${API_BASE}/zones-types/poles/${id}`, { method: "DELETE", headers: await authHeaders() });
    charger();
  };

  if (loading) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Loader2 size={24} style={{ color: "var(--gris)", animation: "spin 1s linear infinite" }} /></div>;
  return (
    <div style={{ maxWidth: 720 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {poles.map((p: any) => (
          <PoleCard key={p.id} pole={p} form={forms[p.id] || {}} isOpen={expanded === p.id}
            onToggleOpen={() => setExpanded(prev => prev === p.id ? null : p.id)}
            updateForm={updateForm} toggleRegion={toggleRegion} regions={regions}
            onSave={() => handleSave(p.id)} onCancel={() => setExpanded(null)}
            onDelete={() => handleDelete(p.id)}
            onDeleteFichier={(fid: number) => supprimerPoleFichier(p.id, fid)}
            saving={saving === p.id} error={error} />
        ))}
      </div>
    </div>
  );
}

// Composant au niveau module : son identité reste stable entre les re-rendus
// d'OngletPoles. Défini à l'intérieur, il était recréé à chaque frappe → React
// remontait tout le sous-arbre (perte de focus, touches mortes « ô » cassées,
// scroll qui saute).
function PoleCard({ pole, isNew = false, form, isOpen, onToggleOpen, updateForm, toggleRegion, regions, onSave, onCancel, onDelete, onDeleteFichier, saving, error }: {
  pole?: any; isNew?: boolean; form: any; isOpen: boolean; onToggleOpen: () => void;
  updateForm: (id: number | "new", k: string, v: any) => void;
  toggleRegion: (id: number | "new", regionId: number) => void;
  regions: any[]; onSave: () => void; onCancel: () => void; onDelete?: () => void;
  onDeleteFichier?: (fid: number) => void; saving: boolean; error: string;
}) {
  const IS: any = { background: "var(--carte)", border: "1px solid var(--bordure-forte)", borderRadius: 6, padding: "9px 12px", fontSize: 13, color: "var(--encre)", outline: "none", width: "100%", boxSizing: "border-box", fontFamily: "var(--font-google-sans)" };
  const LS: any = { fontSize: 12, fontWeight: 600, color: "var(--texte)", marginBottom: 4, display: "block" };
  const id: number | "new" = isNew ? "new" : pole.id;
  const f = form;
  const pc = isNew ? null : getPoleColor(pole.pole_territoire);
  const accentColor = isNew ? "var(--vert)" : pc!;
  const initial = (!isNew && (f.pole_territoire || pole.pole_territoire)?.[0]) || "P";
  // Le pôle à créer n'a rien à lire : il garde son formulaire.
  const lecture = useLectureSeule() && !isNew;
  const regionsDuPole = lecture ? regions.filter(r => (pole.region_ids || []).includes(r.id)) : [];
  return (
    <div style={{ background: "var(--carte)", borderTop: `1px solid ${isOpen ? accentColor : "var(--filet-carte)"}`, borderRight: `1px solid ${isOpen ? accentColor : "var(--filet-carte)"}`, borderBottom: `1px solid ${isOpen ? accentColor : "var(--filet-carte)"}`, borderLeft: `4px solid ${accentColor}`, borderRadius: 6, overflow: "hidden", transition: "border-color 0.15s" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer" }}
        onClick={onToggleOpen}>
        <div style={{ width: 34, height: 34, borderRadius: 6, background: isNew ? "rgb(var(--vert-rgb) / 0.1)" : accentColor, border: isNew ? "none" : "1px solid rgb(var(--ombre-rgb) / 0.07)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          {isNew ? <Plus size={14} style={{ color: "var(--vert)" }} /> : <span style={{ fontSize: 13, fontWeight: 800, color: "var(--encre)" }}>{initial}</span>}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "var(--encre)" }}>{isNew ? "Ajouter un nouveau pôle" : f.pole_territoire || pole.pole_territoire}</div>
          {!isNew && (f.localisation || pole.localisation) && <div style={{ fontSize: 12, color: "var(--gris)", marginTop: 1 }}>{f.localisation || pole.localisation}</div>}
        </div>
        {!isNew && <button className="ro-w" title="Supprimer le pôle" onClick={e => { e.stopPropagation(); onDelete?.(); }} style={{ background: "rgb(var(--danger-rgb) / 0.08)", border: "none", cursor: "pointer", borderRadius: 6, padding: "5px 8px" }}><Trash2 size={13} style={{ color: "var(--danger)" }} /></button>}
        {isOpen ? <ChevronDown size={15} style={{ color: "var(--gris)" }} /> : <ChevronRight size={15} style={{ color: "var(--gris)" }} />}
      </div>
      {/* EN LECTURE SEULE, LE PÔLE SE LIT COMME UNE FICHE. Ouvert, il montre
          d'ordinaire le formulaire qui le modifie ; le profil Admin y voit
          ce que le pôle couvre, ce qu'il est et ses documents, sans champ à
          remplir ni bouton qui ne lui servirait pas. */}
      {isOpen && lecture && (
        <div style={{ borderTop: `1px solid ${voile(accentColor, 19)}`, padding: "16px 18px", background: voile(accentColor, 3), display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <span style={LS}>Régions composant ce pôle</span>
            {regionsDuPole.length > 0 ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {regionsDuPole.map(r => (
                  <span key={r.id} style={{ display: "inline-flex", alignItems: "center", height: 30, padding: "0 12px", border: `1px solid ${accentColor}`, borderRadius: "var(--rayon-controle-sm)", background: accentColor, color: "var(--encre)", font: "600 12px/1 var(--font-body)", whiteSpace: "nowrap" }}>
                    {r.nom}
                  </span>
                ))}
              </div>
            ) : <p style={{ fontSize: 13, color: "var(--gris)", fontStyle: "italic" }}>Aucune région rattachée.</p>}
          </div>
          <div>
            <span style={LS}>Description</span>
            {pole.description ? (
              <div style={{ background: "var(--carte)", border: "1px solid var(--bordure)", borderRadius: 6, padding: "13px 15px" }}>
                <style>{`[data-rte] ul{padding-left:20px;list-style-type:disc}[data-rte] ol{padding-left:20px;list-style-type:decimal}[data-rte] li{margin-bottom:2px}`}</style>
                <div data-rte dangerouslySetInnerHTML={{ __html: pole.description }} style={{ fontSize: 13, color: "var(--texte)", lineHeight: 1.7 }}/>
              </div>
            ) : <p style={{ fontSize: 13, color: "var(--gris)", fontStyle: "italic" }}>Aucune description.</p>}
          </div>
          <div>
            <span style={LS}>Documents PDF</span>
            {(pole.fichiers || []).length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {pole.fichiers.map((fi: { id: number; titre: string }) => (
                  <LienDocument key={fi.id} href={`${API_BASE}/zones-types/poles/${pole.id}/fichiers/${fi.id}/download`}
                    style={{ display: "flex", alignItems: "center", gap: 8, background: "rgb(var(--bleu-rgb) / 0.05)", border: "1px solid rgb(var(--bleu-rgb) / 0.15)", borderRadius: 6, padding: "9px 12px", textDecoration: "none" }}>
                    <FileText size={13} style={{ color: "var(--bleu)", flexShrink: 0 }} />
                    <span style={{ fontSize: 12.5, color: "var(--bleu)", fontWeight: 600 }}>{fi.titre}</span>
                  </LienDocument>
                ))}
              </div>
            ) : <p style={{ fontSize: 13, color: "var(--gris)", fontStyle: "italic" }}>Aucun document.</p>}
          </div>
        </div>
      )}
      {isOpen && !lecture && (
        <div style={{ borderTop: `1px solid ${voile(accentColor, 19)}`, padding: "16px 18px", background: isNew ? "transparent" : voile(accentColor, 3), display: "flex", flexDirection: "column", gap: 12 }}>
          <div><label style={LS}>Nom du pôle *</label><input value={f.pole_territoire || ""} onChange={e => updateForm(id, "pole_territoire", e.target.value)} placeholder="Ex : Pôle Dakar" style={IS} /></div>
          <div>
            <label style={LS}>Régions composant ce pôle</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: 10, background: "var(--carte-douce)", borderRadius: 6, border: "1px solid var(--bordure-forte)" }}>
              {regions.map((r: any) => {
                const sel = (f.region_ids || []).includes(r.id);
                return <button key={r.id} onClick={() => toggleRegion(id, r.id)} aria-pressed={sel} className="ds-chip"
                  style={sel ? { background: accentColor, borderColor: accentColor, color: "var(--encre)" } : undefined}>
                  {r.nom}
                </button>;
              })}
            </div>
            {(f.region_ids || []).length > 0 && <p style={{ fontSize: 11, color: "var(--gris)", marginTop: 6 }}>Localisation : {regions.filter(r => f.region_ids.includes(r.id)).map((r: any) => r.nom).join(", ")}</p>}
          </div>
          <div><label style={LS}>Description</label><RichTextEditor value={f.description || ""} onChange={v => updateForm(id, "description", v)}/></div>

          {/* Documents PDF */}
          <div>
            <label style={LS}>Documents PDF</label>
            {!isNew && (pole.fichiers || []).length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 8 }}>
                {pole.fichiers.map((fi: any) => (
                  <div key={fi.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "rgb(var(--bleu-rgb) / 0.05)", border: "1px solid rgb(var(--bleu-rgb) / 0.15)", borderRadius: 6, padding: "7px 12px" }}>
                    <FileText size={13} style={{ color: "var(--bleu)" }} />
                    <LienDocument href={`${API_BASE}/zones-types/poles/${pole.id}/fichiers/${fi.id}/download`}
                      style={{ fontSize: 13, flex: 1, color: "var(--encre)", fontWeight: 500, textDecoration: "none" }}>{fi.titre}</LienDocument>
                    <button onClick={() => onDeleteFichier?.(fi.id)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}><X size={13} style={{ color: "var(--danger)" }} /></button>
                  </div>
                ))}
              </div>
            )}
            <label style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", borderRadius: 6, cursor: "pointer", border: "2px dashed var(--bordure-forte)", background: "var(--carte-douce)" }}
              onMouseEnter={e => e.currentTarget.style.borderColor = accentColor}
              onMouseLeave={e => e.currentTarget.style.borderColor = "var(--bordure-forte)"}>
              <Upload size={14} color="var(--gris)" />
              <span style={{ fontSize: 13, color: "var(--gris)" }}>Ajouter un ou plusieurs PDF</span>
              <input type="file" accept=".pdf" multiple style={{ display: "none" }}
                onChange={e => { const files = Array.from(e.target.files || []); updateForm(id, "pdfQueue", [...(f.pdfQueue || []), ...files.map(file => ({ file, titre: file.name.replace(/\.pdf$/i, "") }))]); e.target.value = ""; }} />
            </label>
            {(f.pdfQueue || []).length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 8 }}>
                {f.pdfQueue.map((p: any, i: number) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, background: "rgb(var(--violet-rgb) / 0.05)", border: "1px solid rgb(var(--violet-rgb) / 0.2)", borderRadius: 6, padding: "7px 12px" }}>
                    <FileText size={13} style={{ color: "var(--violet)" }} />
                    <input value={p.titre} onChange={e => updateForm(id, "pdfQueue", f.pdfQueue.map((x: any, j: number) => j === i ? { ...x, titre: e.target.value } : x))} placeholder="Titre"
                      style={{ flex: 1, background: "transparent", border: "none", borderBottom: "1px solid rgb(var(--violet-rgb) / 0.3)", outline: "none", fontSize: 12, padding: "2px 0", fontFamily: "var(--font-google-sans)" }} />
                    <button onClick={() => updateForm(id, "pdfQueue", f.pdfQueue.filter((_: any, j: number) => j !== i))} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}><X size={13} style={{ color: "var(--danger)" }} /></button>
                  </div>
                ))}
                <p style={{ fontSize: 11, color: "var(--gris)" }}>Les fichiers seront téléversés à l&apos;enregistrement.</p>
              </div>
            )}
          </div>

          {error && <p style={{ fontSize: 12, color: "var(--danger)" }}>{error}</p>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button onClick={onCancel} className="ds-bouton ds-bouton--secondaire">Annuler</button>
            <button onClick={onSave} disabled={saving} className="ds-bouton ds-bouton--primaire"
              style={isNew ? { background: "var(--vert-action)" } : undefined}>
              {saving ? <><Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> Enregistrement…</> : <><Check size={13} /> {isNew ? "Créer" : "Enregistrer"}</>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Modal détail d'une zone ───────────────────────────────────────────────────
function ZoneVue({ zone: z, onClose, onEdit, onAddEntreprise, onRetirerEntreprise, ouvrirFicheEnt, secteurs, branches, activites, deletingEnt, charger }: {
  zone: any | null; onClose: () => void; onEdit: () => void; onAddEntreprise: () => void;
  onRetirerEntreprise: (zoneId: string, entId: number) => void;
  ouvrirFicheEnt: (id: number) => void;
  secteurs: any[]; branches: any[]; activites: any[];
  deletingEnt: number | null; charger: () => void;
}) {
  // Ce que la garde a fait ou relevé au dernier passage en « Installée » (voir
  // LigneAvis) – ou l'échec du changement de statut.
  const [avis, setAvis] = useState<AvisGarde | null>(null);
  const ro = useLectureSeule();
  if (!z) return null;
  const t = TYPE_ZONES.find(tz => tz.key === z.type_zone)!;
  const locStr = [z.departement_nom, z.region_nom].filter(Boolean).join(", ");

  const SecTitle = ({children}:{children:React.ReactNode}) => (
    <p style={{fontSize:10.5,fontWeight:700,color:"var(--bleu)",letterSpacing:"0.14em",textTransform:"uppercase" as const,marginBottom:10}}>{children}</p>
  );
  const Bloc = ({label,children}:{label:string;children:React.ReactNode}) => (
    <div style={{background:"rgb(var(--bleu-rgb) / 0.04)",border:"1px solid rgb(var(--bleu-rgb) / 0.10)",borderRadius:6,padding:"9px 12px",minWidth:0}}>
      <p style={{fontSize:9,fontWeight:800,letterSpacing:"0.1em",color:"var(--bleu)",textTransform:"uppercase" as const,marginBottom:3}}>{label}</p>
      {children}
    </div>
  );

  return (
    <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgb(var(--encre-rgb) / 0.45)", backdropFilter:"blur(8px)", zIndex:500, display:"flex", alignItems:"center", justifyContent:"center", padding:24 }}>
      <style>{`@keyframes vueIn{from{opacity:0;transform:translateY(10px) scale(0.985);}to{opacity:1;transform:none;}}`}</style>
      <div onClick={ev=>ev.stopPropagation()} style={{ background:"var(--carte)", borderRadius:6, width:"100%", maxWidth:680, maxHeight:"92vh", display:"flex", flexDirection:"column" as const, overflow:"hidden", border: "1px solid var(--filet-carte)", boxShadow:"var(--ombre-2)", animation:"vueIn 0.22s ease" }}>

        {/* En-tête */}
        <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", gap:16, padding:"18px 28px 16px", borderBottom:"1px solid var(--bordure)", flexShrink:0 }}>
          <div style={{ minWidth:0 }}>
            <h2 style={{ fontWeight:800, fontSize:"1.1rem", color:"var(--encre)", lineHeight:1.3 }}>{z.nom_zone}</h2>
            <div style={{ display:"flex", gap:6, flexWrap:"wrap" as const, marginTop:8 }}>
              <span style={{ display:"inline-flex", alignItems:"center", fontSize:10.5, fontWeight:800, letterSpacing:"0.04em", color:t.color, background:`${voile(t.color, 7)}`, padding:"3px 10px", borderRadius:6 }}>{t.code}</span>
              {z.pole_nom && <span style={{ display:"inline-flex", alignItems:"center", fontSize:10.5, fontWeight:700, color:"var(--bleu)", background:"rgb(var(--bleu-rgb) / 0.07)", padding:"3px 10px", borderRadius:6 }}>{z.pole_nom}</span>}
            </div>
          </div>
          <button onClick={onClose}
            style={{ background:"var(--carte-douce)", border:"none", cursor:"pointer", borderRadius:6, width:32, height:32, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, transition:"background 0.15s" }}
            onMouseEnter={ev=>(ev.currentTarget.style.background="var(--fond-creux2)")}
            onMouseLeave={ev=>(ev.currentTarget.style.background="var(--carte-douce)")}>
            <X size={15} color="var(--texte)"/>
          </button>
        </div>

        {/* Corps */}
        <div style={{ padding:"22px 28px", overflowY:"auto" as const, flex:1, display:"flex", flexDirection:"column" as const, gap:22 }}>

          {/* Informations */}
          {(z.date_creation || z.decret_creation || z.superficie || locStr) && (
            <section>
              <SecTitle>Informations</SecTitle>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                {locStr && <Bloc label="Localisation"><p style={{ fontSize:12.5, fontWeight:600, color:"var(--encre)" }}>{locStr}</p></Bloc>}
                {z.superficie && <Bloc label="Superficie"><p style={{ fontSize:12.5, fontWeight:600, color:"var(--encre)" }}>{Number(z.superficie).toLocaleString("fr-FR")} ha</p></Bloc>}
                {z.date_creation && <Bloc label="Création"><p style={{ fontSize:12.5, fontWeight:600, color:"var(--encre)" }}>{new Date(z.date_creation + "T00:00:00").toLocaleDateString("fr-FR", { day:"numeric", month:"long", year:"numeric" })}</p></Bloc>}
                {z.decret_creation && <Bloc label="Décret"><p style={{ fontSize:12.5, fontWeight:600, color:"var(--encre)" }}>{z.decret_creation}</p></Bloc>}
              </div>
            </section>
          )}

          {/* Description */}
          {z.description && (
            <section>
              <SecTitle>Description</SecTitle>
              <div style={{ background:"var(--carte-douce)", border:"1px solid var(--bordure)", borderRadius:6, padding:"13px 15px" }}>
                <style>{`[data-rte] ul{padding-left:20px;list-style-type:disc}[data-rte] ol{padding-left:20px;list-style-type:decimal}[data-rte] li{margin-bottom:2px}`}</style>
                <div data-rte dangerouslySetInnerHTML={{ __html:z.description }} style={{ fontSize:13, color:"var(--texte)", lineHeight:1.7 }}/>
              </div>
            </section>
          )}

          {/* NAEMA */}
          {(() => {
            const secIds: number[] = z.secteur_ids || [];
            const braIds: number[] = z.branche_ids || [];
            const actIds: number[] = z.activite_ids || [];
            if (!secIds.length && !braIds.length && !actIds.length) return null;
            if (!secteurs.length) return null;
            return (
              <section>
                <SecTitle>Activités autorisées</SecTitle>
                <div style={{ display:"flex", flexDirection:"column" as const, gap:8 }}>
                  {secIds.map((secId: number) => {
                    const sec = secteurs.find((s: any) => s.id === secId); if (!sec) return null;
                    const brasDuSec = branches.filter((b: any) => b.secteur_id === secId && braIds.includes(b.id));
                    return (
                      <div key={secId}>
                        <div style={{ display:"inline-flex", alignItems:"center", gap:6, marginBottom:brasDuSec.length ? 5 : 0 }}>
                          <div style={{ width:8, height:8, borderRadius:"6px", background:"var(--bleu-action)", flexShrink:0 }}/>
                          <span style={{ fontSize:12, fontWeight:700, color:"var(--bleu)" }}>{sec.nom}</span>
                        </div>
                        {brasDuSec.length > 0 && (
                          <div style={{ paddingLeft:20, borderLeft:"2px solid rgb(var(--bleu-rgb) / 0.15)", display:"flex", flexDirection:"column" as const, gap:5 }}>
                            {brasDuSec.map((bra: any) => {
                              const actsDeBra = activites.filter((a: any) => a.branche_id === bra.id && actIds.includes(a.id));
                              return (
                                <div key={bra.id}>
                                  <div style={{ display:"inline-flex", alignItems:"center", gap:6, marginBottom:actsDeBra.length ? 4 : 0 }}>
                                    <div style={{ width:6, height:6, borderRadius:"6px", background:"var(--orange-action)", flexShrink:0 }}/>
                                    <span style={{ fontSize:11, fontWeight:600, color:"var(--orange)" }}>{bra.nom}</span>
                                  </div>
                                  {actsDeBra.length > 0 && (
                                    <div style={{ paddingLeft:18, display:"flex", flexDirection:"column" as const, gap:3 }}>
                                      {actsDeBra.map((act: any) => (
                                        <div key={act.id} style={{ display:"flex", alignItems:"center", gap:6 }}>
                                          <div style={{ width:5, height:5, borderRadius:"6px", background:"var(--vert-action)", flexShrink:0 }}/>
                                          <span style={{ fontSize:11, color:"var(--vert)", fontWeight:500 }}>{act.nom}</span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {/* Entreprises */}
          <section>
            <SecTitle>Entreprises ({z.entreprises?.length || 0})</SecTitle>
            {avis && (
              <div style={{ display:"flex", alignItems:"flex-start", gap:8, marginBottom:10 }}>
                <div role="status" style={{ flex:1, minWidth:0, display:"flex", flexDirection:"column" as const, gap:6 }}>
                  {(["complete","avertissement","echec"] as const).map(genre =>
                    avis[genre] ? <LigneAvis key={genre} genre={genre}>{avis[genre]}</LigneAvis> : null)}
                </div>
                <button onClick={() => setAvis(null)} aria-label="Masquer ce message" title="Masquer"
                  style={{ background:"transparent", border:"none", cursor:"pointer", borderRadius:6, padding:6, display:"flex", flexShrink:0 }}>
                  <X size={13} color="var(--gris)"/>
                </button>
              </div>
            )}
            {!z.entreprises?.length
              ? <p style={{ fontSize:13, color:"var(--gris)", fontStyle:"italic" }}>Aucune entreprise installée.</p>
              : <div style={{ display:"flex", flexDirection:"column" as const, gap:6 }}>
                {z.entreprises.map((ze: any) => {
                  const curStatut = ze.statut || "installee";
                  const cfg = STATUT_CONFIG[curStatut as keyof typeof STATUT_CONFIG] || STATUT_CONFIG.installee;
                  const nextStatut = curStatut === "installee" ? "eligible" : "installee";
                  const nextCfg = STATUT_CONFIG[nextStatut];
                  return (
                    <div key={ze.id} onClick={() => ouvrirFicheEnt(ze.entreprise?.id)}
                      style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 14px", background:"var(--carte-douce)", borderRadius:6, border:"1px solid var(--bordure)", cursor:"pointer", transition:"border-color 0.15s, background 0.15s" }}
                      onMouseEnter={ev=>{ev.currentTarget.style.borderColor="rgb(var(--bleu-rgb) / 0.25)";ev.currentTarget.style.background="var(--carte)";}}
                      onMouseLeave={ev=>{ev.currentTarget.style.borderColor="var(--bordure)";ev.currentTarget.style.background="var(--carte-douce)";}}>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ fontWeight:700, fontSize:13, color:"var(--encre)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{ze.entreprise?.nom}</div>
                        <div style={{ fontSize:11, color:"var(--gris)" }}>{ze.entreprise?.forme_juridique || "–"}</div>
                      </div>
                      {ro ? (
                        // En lecture seule, le statut se lit sans se changer.
                        <span style={{ fontSize:10, fontWeight:700, color:cfg.color, background:cfg.bg, border:`1px solid ${cfg.border}`, padding:"3px 10px", borderRadius:6, flexShrink:0 }}>
                          {cfg.label}
                        </span>
                      ) : (
                        <button title={`Passer en "${nextCfg.label}"`}
                          onClick={async (e) => {
                            e.stopPropagation();
                            // Un seul appel : l'enregistrement du statut. Un POST sur
                            // l'adresse de l'entreprise le précédait, sans route
                            // (405) – il ne faisait rien.
                            try {
                              const r = await fetch(`${API_BASE}/zones-types/${z.id}/entreprises?entreprise_id=${ze.entreprise?.id}&statut=${nextStatut}`, { method:"POST", headers:await authHeaders() });
                              if (!r.ok) throw new Error(`HTTP ${r.status}`);
                              const d: AvisGarde = await r.json();
                              setAvis(d.complete || d.avertissement ? { complete: d.complete, avertissement: d.avertissement } : null);
                            } catch (err) {
                              console.error(err);
                              setAvis({ echec: `« ${ze.entreprise?.nom ?? "Entreprise"} » : le statut n'a pas pu être changé. Réessayez.` });
                            }
                            charger();
                          }}
                          style={{ fontSize:10, fontWeight:700, color:cfg.color, background:cfg.bg, border:`1px solid ${cfg.border}`, padding:"3px 10px", borderRadius:6, flexShrink:0, cursor:"pointer", display:"flex", alignItems:"center", gap:4, transition:"all 0.15s" }}
                          onMouseEnter={e => { e.currentTarget.style.background = nextCfg.bg; e.currentTarget.style.color = nextCfg.color; e.currentTarget.style.borderColor = nextCfg.border; }}
                          onMouseLeave={e => { e.currentTarget.style.background = cfg.bg; e.currentTarget.style.color = cfg.color; e.currentTarget.style.borderColor = cfg.border; }}>
                          {cfg.label}
                          <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity:0.6 }}><path d="M17 1l4 4-4 4" /><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></svg>
                        </button>
                      )}
                      <button onClick={(e) => { e.stopPropagation(); ouvrirFicheEnt(ze.entreprise?.id); }}
                        style={{ display:"flex", alignItems:"center", gap:4, background:"rgb(var(--bleu-rgb) / 0.07)", border:"none", cursor:"pointer", borderRadius:6, padding:"5px 10px", fontSize:11, color:"var(--bleu)", fontWeight:600 }}>
                        <Eye size={12}/> Fiche
                      </button>
                      <button className="ro-w" title="Retirer de la zone" onClick={(e) => { e.stopPropagation(); onRetirerEntreprise(z.id, ze.entreprise?.id); }} disabled={deletingEnt === ze.entreprise?.id}
                        style={{ background:"rgb(var(--danger-rgb) / 0.07)", border:"none", cursor:"pointer", borderRadius:6, padding:"5px 7px" }}>
                        {deletingEnt === ze.entreprise?.id ? <Loader2 size={12} style={{ color:"var(--danger)", animation:"spin 1s linear infinite" }}/> : <Trash2 size={12} style={{ color:"var(--danger)" }}/>}
                      </button>
                    </div>
                  );
                })}
              </div>}
          </section>

          {/* Documents */}
          {z.fichiers?.length > 0 && (
            <section>
              <SecTitle>{z.fichiers.length>1?"Documents":"Document"}</SecTitle>
              <div style={{ display:"flex", flexDirection:"column" as const, gap:5 }}>
                {z.fichiers.map((f: any) => (
                  <LienDocument key={f.id} href={`${API_BASE}/zones-types/${z.id}/fichiers/${f.id}/download`}
                    style={{ display:"flex", alignItems:"center", gap:8, background:"rgb(var(--bleu-rgb) / 0.05)", border:"1px solid rgb(var(--bleu-rgb) / 0.15)", borderRadius:6, padding:"9px 12px", textDecoration:"none" }}>
                    <FileText size={13} style={{ color:"var(--bleu)", flexShrink:0 }}/>
                    <span style={{ fontSize:12.5, color:"var(--bleu)", fontWeight:600 }}>{f.titre || f.fichier_nom}</span>
                  </LienDocument>
                ))}
              </div>
            </section>
          )}

        </div>

        {/* Pied */}
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:10, padding:"14px 28px", borderTop:"1px solid var(--bordure)", background:"var(--carte-douce)", flexShrink:0 }}>
          <button className="ro-w" onClick={onAddEntreprise}
            style={{ display:"flex", alignItems:"center", gap:6, padding:"10px 16px", borderRadius:6, border:"none", background:"rgb(var(--vert-rgb) / 0.08)", color:"var(--vert)", fontWeight:700, cursor:"pointer", fontSize:12.5, fontFamily:"var(--font-google-sans)" }}>
            <Plus size={13}/> Entreprise
          </button>
          <div style={{ display:"flex", gap:10 }}>
            <button onClick={onClose} className="ds-bouton ds-bouton--secondaire">
              Fermer
            </button>
            <button className="ro-w ds-bouton ds-bouton--primaire" onClick={onEdit}>
              <Pencil size={13}/> Modifier
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Page principale ───────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// LA PAGE – dessin seulement. Mêmes appels, mêmes modales, mêmes actions.
//
// TOUTES LES ZONES, GROUPÉES PAR TYPE. Il y eut trois grandes cartes de type,
// puis une bascule ZES / ZAI / ZFI dans la barre : l'une et l'autre faisaient
// choisir un type avant de montrer ses zones, et la bascule ajoutait à la
// barre un second groupe d'onglets. Les zones se lisent désormais d'un seul
// tenant, famille après famille, sous l'en-tête de groupe de la page publique
// (pastille, titre, compte) ; la recherche porte sur toutes ; le type d'une
// nouvelle zone se choisit dans son formulaire.
// ═══════════════════════════════════════════════════════════════════════════

export default function GestionZonesPage() {
  const [zones,        setZones]        = useState<any[]>([]);
  const [polesCount,   setPolesCount]   = useState(0);
  const [secteurs,     setSecteurs]     = useState<any[]>([]);
  const [branches,     setBranches]     = useState<any[]>([]);
  const [activites,    setActivites]    = useState<any[]>([]);
  const [onglet,       setOnglet]       = useState<"zones"|"poles">("zones");
  const [loading,      setLoading]      = useState(true);
  const [erreur,       setErreur]       = useState(false);
  const [vueId,        setVueId]        = useState<string | null>(null);
  const [zoneModal,    setZoneModal]    = useState(false);
  const [zoneModalType,setZoneModalType]= useState("ZES");
  const [editZone,     setEditZone]     = useState<any>(null);
  const [entModal,     setEntModal]     = useState(false);
  const [entModalZone, setEntModalZone] = useState<any>(null);
  const [deleting,     setDeleting]     = useState<string | null>(null);
  const [deletingEnt,  setDeletingEnt]  = useState<number | null>(null);
  const [detailEnt,    setDetailEnt]    = useState<any>(null);
  const [q,            setQ]            = useState("");
  // La fiche complète de la zone ouverte (entreprises, documents, activités) :
  // la grille ne reçoit que les cartes et leurs compteurs
  const [vue,          setVue]          = useState<any>(null);

  const ouvrirFicheEnt = async (entrepriseId: number) => {
    try {
      const res = await fetch(`${API_BASE}/entreprises/${entrepriseId}`);
      setDetailEnt(await res.json());
    } catch(e) { console.error(e); }
  };

  // La fiche complète d'une zone, toujours relue en base (l'administration
  // modifie ce qu'elle lit)
  const lireFiche = (id: string) => lireFrais<any>(`${API_BASE}/zones-types/${encodeURIComponent(id)}`);

  // Les cartes des zones, sans la liste des entreprises de chacune (4,7 Mo
  // pour 300 zones et 15 000 entreprises) : leurs compteurs suffisent à la
  // grille. La fiche ouverte se relit avec elles, pour refléter une écriture.
  const charger = useCallback(async () => {
    setLoading(true); setErreur(false);
    try {
      const res = await fetch(`${API_BASE}/zones-types/cartes`, SANS_CACHE);   // l'administration lit toujours la base
      if (!res.ok) throw new Error();
      setZones((await res.json()).zones || []);
    } catch (e) { console.error(e); setErreur(true); }
    finally { setLoading(false); }
  }, []);
  // La fiche se relit à chaque rechargement de la grille (zones) : une
  // entreprise retirée, un statut changé y paraissent aussitôt
  useEffect(() => {
    if (!vueId) return;
    let actif = true;
    lireFrais<any>(`${API_BASE}/zones-types/${encodeURIComponent(vueId)}`)
      .then(z => { if (actif) setVue(z); }).catch(e => console.error(e));
    return () => { actif = false; };
  }, [vueId, zones]);
  const vueOuverte = vueId && vue?.id === vueId ? vue : null;

  useEffect(() => { charger(); }, [charger]);

  useEffect(() => {
    fetch(`${API_BASE}/zones-types/poles`).then(r => r.json()).then(d => setPolesCount(Array.isArray(d) ? d.length : 0)).catch(() => {});
  }, [onglet]);

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE}/entreprises/ref/secteurs`).then(r => r.json()),
      fetch(`${API_BASE}/entreprises/ref/branches`).then(r => r.json()),
      fetch(`${API_BASE}/entreprises/ref/activites`).then(r => r.json()),
    ]).then(([s, b, a]) => { setSecteurs(s || []); setBranches(b || []); setActivites(a || []); }).catch(() => {});
  }, []);

  const openAjouterZone = () => { setZoneModalType(""); setEditZone(null); setZoneModal(true); };
  // Le formulaire se remplit avec la fiche complète (description, activités,
  // documents…), relue au moment de modifier : la carte n'en porte qu'une part
  const openEditZone    = async (z: any) => {
    try {
      const plein = await lireFiche(z.id);
      setZoneModalType(plein.type_zone); setEditZone(plein); setZoneModal(true);
    } catch (err) {
      console.error(err);
      if (await confirmer("La fiche n'a pas pu être chargée. Vérifiez la connexion puis réessayez.",
        { titre: "Fiche indisponible", boutonOk: "Réessayer" })) openEditZone(z);
    }
  };

  const handleDeleteZone = async (id: string) => {
    if (!(await confirmer("Supprimer cette zone et toutes ses associations ?"))) return;
    setDeleting(id);
    try { await fetch(`${API_BASE}/zones-types/${id}`, { method: "DELETE", headers: await authHeaders() }); charger(); }
    finally { setDeleting(null); }
  };

  const handleRetirerEntreprise = async (zoneId: string, entId: number) => {
    setDeletingEnt(entId);
    try { await fetch(`${API_BASE}/zones-types/${zoneId}/entreprises/${entId}`, { method: "DELETE", headers: await authHeaders() }); charger(); }
    finally { setDeletingEnt(null); }
  };

  // La recherche porte sur toutes les zones ; elles se lisent ensuite par
  // type, dans l'ordre des familles (ZES, ZAI, ZFI), sans groupe vide.
  const liste = useMemo(() => {
    const texte = q.trim().toLowerCase();
    if (!texte) return zones;
    return zones.filter(z => [z.nom_zone, z.pole_nom, z.region_nom, z.departement_nom]
      .filter(Boolean).some((v: string) => v.toLowerCase().includes(texte)));
  }, [zones, q]);
  const groupes = useMemo(() => TYPE_ZONES
    .map(t => ({ t, zones: liste.filter(z => z.type_zone === t.key) }))
    .filter(g => g.zones.length > 0), [liste]);

  return (
    <div style={{ fontFamily: "var(--font-google-sans)" }}>
      <style>{STYLE_GRILLE}</style>

      <EnteteAdmin titre="Pôles & Zones d'investissement"
        recherche={onglet === "zones" && !loading && !erreur && zones.length > 0 ? (
          <ChampRecherche value={q} onChange={setQ} arrondi
            placeholder="Rechercher…" style={{ width: 238 }} />
        ) : null}
        action={onglet === "zones" ? (
          // Le type de la zone se choisit dans le formulaire.
          <BoutonPrincipal onClick={openAjouterZone}>Ajouter une zone</BoutonPrincipal>
        ) : null}>
        {/* LA NAVIGATION DE LA PAGE, entre ses deux sous-modules. */}
        <Segments value={onglet} onChange={v => setOnglet(v)} options={[
          { v: "zones", l: "Zones d'investissement", n: zones.length },
          { v: "poles", l: "Pôles territoires",      n: polesCount },
        ] as const} />
      </EnteteAdmin>

      <div style={{ padding: "20px 32px 80px" }}>
        {loading ? (
          <SkeletonCards n={6} cols={3} height={172} />
        ) : erreur ? (
          <ErreurChargement onRetry={() => charger()} />
        ) : onglet === "poles" ? <OngletPoles /> : zones.length === 0 ? (
          <EtatVide icone={<IconeModule taille={26} />} titre="Aucune zone"
            texte="Aucune zone d'investissement n'est enregistrée."
            action={<BoutonPrincipal onClick={openAjouterZone}>Ajouter une zone</BoutonPrincipal>} />
        ) : groupes.length === 0 ? (
          <EtatVide icone={<Search size={26} />} titre="Aucune zone trouvée"
            texte={`Aucune zone ne correspond à « ${q.trim()} ».`}
            action={
              <button onClick={() => setQ("")} className="ds-bouton ds-bouton--secondaire">
                <X size={13} /> Effacer la recherche
              </button>
            } />
        ) : (
          <div className="charge-in">
            {groupes.map((g, i) => (
              <section key={g.t.key} aria-label={g.t.label}>
                {/* L'en-tête de groupe de la page publique : pastille, titre, compte. */}
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
                  margin: i === 0 ? "0 0 16px" : "36px 0 16px" }}>
                  <span aria-hidden style={{ width: 9, height: 9, borderRadius: 6, background: g.t.color, flexShrink: 0 }} />
                  <h2 style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--encre)", lineHeight: 1.15, margin: 0 }}>
                    {g.t.label}
                  </h2>
                  <span className="fiche-puce" style={{ flexShrink: 0, whiteSpace: "nowrap",
                    fontVariantNumeric: "tabular-nums", color: "var(--ardoise)" }}>
                    {g.zones.length.toLocaleString("fr-FR")} zone{g.zones.length > 1 ? "s" : ""}
                  </span>
                </div>
                <div className="adm-grille">
                  {g.zones.map(z => {
                    // Toutes ses entreprises : installées et éligibles (les deux seuls statuts)
                    const n = (z.nb_installees || 0) + (z.nb_eligibles || 0);
                    const lieu = [z.departement_nom, z.region_nom].filter(Boolean).join(", ");
                    return (
                      <CarteAdmin key={z.id} onVoir={() => setVueId(z.id)}
                        aria={`Ouvrir la fiche : ${z.nom_zone}`} titre={z.nom_zone}
                        contexte={z.superficie
                          ? <TexteContexte>{Number(z.superficie).toLocaleString("fr-FR")} ha</TexteContexte>
                          : null}
                        // Le pôle tient le coin droit, comme sur la grille des
                        // entreprises : c'est le même rattachement territorial, il se
                        // lit donc au même endroit et dans la même couleur.
                        badge={z.pole_nom ? (
                          <span title={z.pole_nom}
                            style={{ ...badgePole(z.pole_nom), whiteSpace: "nowrap", overflow: "hidden",
                              textOverflow: "ellipsis", flexShrink: 1, minWidth: 0 }}>{z.pole_nom}</span>
                        ) : null}
                        donnees={[
                          <Donnee key="l" label="Localisation" valeur={lieu || null} />,
                          <Donnee key="e" label={n > 1 ? "Entreprises" : "Entreprise"} valeur={String(n)} />,
                        ]}
                        actions={<>
                          <ActionCarte onClick={() => openEditZone(z)} titre="Modifier"
                            teinte="var(--bleu)" icone={<Pencil size={13} />}>Modifier</ActionCarte>
                          <ActionCarte onClick={() => { setEntModalZone(z); setEntModal(true); }}
                            titre="Rattacher une entreprise à cette zone"
                            teinte="var(--vert)" icone={<Plus size={13} />}>Entreprise</ActionCarte>
                          <span style={{ marginLeft: "auto" }} />
                          <ActionCarte onClick={() => handleDeleteZone(z.id)} enCours={deleting === z.id}
                            titre="Supprimer" teinte="var(--danger)" icone={<Trash2 size={13} />} />
                        </>} />
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {vueOuverte && (
        // Une fiche par zone (key) : le message d'une zone ne suit pas dans la suivante.
        <ZoneVue key={vueOuverte.id}
          zone={vueOuverte}
          onClose={() => setVueId(null)}
          onEdit={() => { setVueId(null); openEditZone(vueOuverte); }}
          onAddEntreprise={() => { setEntModalZone(vueOuverte); setEntModal(true); }}
          onRetirerEntreprise={handleRetirerEntreprise}
          ouvrirFicheEnt={ouvrirFicheEnt}
          secteurs={secteurs} branches={branches} activites={activites}
          deletingEnt={deletingEnt}
          charger={charger}
        />
      )}

      <ZoneModal open={zoneModal} onClose={() => setZoneModal(false)} onSaved={charger} typeZone={zoneModalType} editZone={editZone} />
      {entModalZone && (
        <EntreprisesModal open={entModal} onClose={() => setEntModal(false)}
          zoneId={entModalZone.id} zoneNom={entModalZone.nom_zone} onSaved={charger} />
      )}
      <EntreprisePublicModal entreprise={detailEnt} onClose={() => setDetailEnt(null)} />
    </div>
  );
}
