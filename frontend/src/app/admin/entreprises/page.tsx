"use client";

import GeoCascadeSelect from "@/components/shared/GeoCascadeSelect";
import { FModal, FSection, FGrid, FPanel, FLabel, FInput, FSelect, FButton, FButtonGhost, FError } from "@/components/shared/FormUI";
import NaemaSelect from "@/components/shared/NaemaSelect";
import PaysSelect from "@/components/shared/PaysSelect";
import PhoneInput, { isPhoneComplete, isEmailComplete, isContactComplete, listePreteAjout, doublonsDans, contactsPartages, normPhone, normEmail } from "@/components/shared/PhoneInput";
import { CheckCheck, CheckCircle, Eye, EyeOff, Loader2, Pencil, Plus, Search, Trash, Trash2, User, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { authHeaders } from "@/lib/authHeaders";
import { confirmer } from "@/components/shared/Confirmation";
import EnteteAdmin, { BoutonPrincipal, IconeModule } from "@/components/admin/EnteteAdmin";
import { ActionCarte, CarteAdmin, Donnee, EtatVide, EtiquetteNonPublie, PastilleContexte, STYLE_GRILLE, TexteContexte } from "@/components/admin/CarteAdmin";
import { ChampRecherche, Segments } from "@/components/admin/UIAdmin";
import EntreprisePublicModal from "@/components/shared/EntreprisePublicModal";
import { SkeletonCards } from "@/components/shared/Skeleton";
import ErreurChargement from "@/components/shared/ErreurChargement";
import { SANS_CACHE, lireFrais } from "@/lib/lireFrais";
import { useListePaginee, useTemoinDeFin } from "@/lib/listePaginee";
import { useDebounced } from "@/lib/useDebounced";
import { fmtDate } from "@/lib/format";
import { badgePole } from "@/lib/couleurs";

import { API_BASE } from "@/lib/api";

const FORMES_JURIDIQUES = [
  "Société en nom collectif (SNC)", "Société en commandite simple (SCS)",
  "Société à responsabilité limitée (SARL)", "Société Anonyme (SA)",
  "Société par actions simplifiée (SAS)", "Société par actions simplifiée unipersonnelle (SASU)",
  "Société à responsabilité limitée unipersonnelle (SARLU)", "Société en participation",
  "Groupement d'intérêt économique (GIE)", "Coopérative simplifiée",
  "Coopérative avec conseil d'administration", "Entreprise individuelle",
  "Succursale", "Bureau de liaison",
];

const EMPTY_FORM = {
  nom:"", forme_juridique:"", date_creation:"",
  siege_pays_id: null as number|null, siege_pays_nom: "",
  region_id:null as number|null, departement_id:null as number|null, arrondissement_id:null as number|null,
  adresse:"",
  telephones: [""] as string[],
  mails: [""] as string[],
  siteweb:"",
  secteur_ids:[] as number[], branche_ids:[] as number[], activite_ids:[] as number[],
};
const EMPTY_FOCAL = { civilite:"Monsieur", nom:"", prenom:"", poste:"", telephones:[""] as string[], mails:[""] as string[], est_principal:false };

// Extrait le domaine de base d'une saisie libre (URL complète, avec ou sans schéma,
// avec chemin/paramètres, www., sous-domaines…) → « atlassian.com », « gouv.sn »…
// Retourne null si la saisie ne contient pas un nom de domaine valide.
function extraireDomaine(input: string): string | null {
  const v = (input || "").trim();
  if (!v) return null;
  let host = "";
  try { host = new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(v) ? v : `https://${v}`).hostname.toLowerCase(); }
  catch { return null; }
  host = host.replace(/^www\./, "");
  // Nom de domaine valide : labels alphanumériques (tirets internes), TLD alphabétique ≥ 2
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null;
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  // Suffixes publics à deux niveaux courants (.co.uk, .com.br, .gouv.sn…) : garder 3 labels
  const SLD = new Set(["co","com","org","net","gov","gouv","edu","ac","mil","asso","int"]);
  const keep = labels[labels.length-1].length === 2 && SLD.has(labels[labels.length-2]) ? 3 : 2;
  return labels.slice(-keep).join(".");
}

// ── Modal formulaire ──────────────────────────────────────────────────────────
function EntrepriseModal({ open, onClose, editItem, onSaved }: {
  open:boolean; onClose:()=>void; editItem:any; onSaved:()=>void;
}) {
  const [form,   setForm]   = useState<any>({...EMPTY_FORM});
  const [focaux, setFocaux] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveOk, setSaveOk] = useState(false);
  const [errors, setErrors] = useState<Record<string,string>>({});
  // Pôle territorial : filtre de saisie (non stocké) – restreint les régions à celles du pôle
  const [poles,  setPoles]  = useState<any[]>([]);
  const [poleId, setPoleId] = useState<number|null>(null);

  const update   = (k:string,v:any) => setForm((f:any)=>({...f,[k]:v}));
  const updFocal = (i:number,k:string,v:any) => setFocaux(prev=>prev.map((f,idx)=>idx===i?{...f,[k]:v}:f));

  useEffect(()=>{
    fetch(`${API_BASE}/zones-types/poles`).then(r=>r.json()).then(d=>setPoles(Array.isArray(d)?d:[])).catch(()=>{});
  },[]);

  // En édition : présélectionner le pôle qui contient la région de l'entreprise
  useEffect(()=>{
    if (!open) return;
    if (editItem?.region_id && poles.length) {
      const p = poles.find((px:any)=>(px.region_ids||[]).includes(editItem.region_id));
      setPoleId(p?.id ?? null);
    } else if (!editItem) {
      setPoleId(null);
    }
  },[open, editItem?.id, poles]);

  useEffect(()=>{
    if (!open) return;
    setErrors({}); setSaveOk(false);
    if (editItem) {
      setForm({
        nom: editItem.nom||"",
        forme_juridique: editItem.forme_juridique||"",
        date_creation: editItem.date_creation||"",
        siege_pays_id: editItem.siege_pays_id||null,
        siege_pays_nom: editItem.siege_pays_nom||"",
        region_id: editItem.region_id||null,
        departement_id: editItem.departement_id||null,
        arrondissement_id: editItem.arrondissement_id||null,
        adresse: editItem.adresse||"",
        telephones: editItem.telephone ? editItem.telephone.split(",").map((t:string)=>t.trim()).filter(Boolean) : [""],
        mails: editItem.mail ? editItem.mail.split(",").map((m:string)=>m.trim()).filter(Boolean) : [""],
        siteweb: editItem.siteweb||"",
        secteur_ids: editItem.secteur_ids||[],
        branche_ids: editItem.branche_ids||[],
        activite_ids: editItem.activite_ids||[],
      });
      setFocaux(editItem.points_focaux?.length>0
        ? editItem.points_focaux.map((pf:any)=>({
            id:pf.id, civilite:pf.civilite||"Monsieur", nom:pf.nom||"", prenom:pf.prenom||"",
            poste:pf.poste||"",
            telephones: pf.telephones?.length ? pf.telephones
              : pf.telephone ? pf.telephone.split(",").map((t:string)=>t.trim()).filter(Boolean)
              : [""],
            mails: pf.mails?.length ? pf.mails
              : pf.mail ? pf.mail.split(",").map((m:string)=>m.trim()).filter(Boolean)
              : [""],
            est_principal:pf.est_principal||false
          }))
        : []);
    } else {
      setForm({...EMPTY_FORM});
      setFocaux([]);
    }
  },[open, editItem?.id]);

  const handleSave = async () => {
    const e: Record<string,string> = {};
    if (!form.nom.trim()) e.nom="Obligatoire";
    if (!form.forme_juridique) e.forme_juridique="Obligatoire";
    if (!form.date_creation) e.date_creation="Obligatoire";
    else if (form.date_creation > new Date().toISOString().split("T")[0]) e.date_creation="Ne peut pas être dans le futur";
    if (!form.adresse.trim()) e.adresse="Obligatoire";

    // Validation téléphones entreprise
    const telsValides = form.telephones.filter(Boolean);
    if (!telsValides.length) {
      e.telephone="Au moins un numéro obligatoire";
    } else {
      // Métadonnées /max : validation stricte des préfixes, pas seulement des longueurs
      const { isValidPhoneNumber } = await import("libphonenumber-js/max");
      const invalides = telsValides.filter((t:string) => {
        try { return !isValidPhoneNumber(t); } catch { return true; }
      });
      if (invalides.length > 0) e.telephone=`Numéro(s) invalide(s) : ${invalides.join(", ")}`;
      else {
        const telsDoubles = doublonsDans(telsValides, normPhone);
        if (telsDoubles.length > 0) e.telephone=`Numéro(s) en double : ${telsDoubles.join(", ")}`;
      }
    }

    // Validation emails entreprise (format standard exigé)
    const mailsValides = form.mails.filter(Boolean);
    if (!mailsValides.length) e.mail="Au moins un email obligatoire";
    else {
      const mailsInvalides = mailsValides.filter((m:string)=>!isEmailComplete(m));
      if (mailsInvalides.length > 0) e.mail=`Email(s) invalide(s) : ${mailsInvalides.join(", ")}`;
      else {
        const mailsDoubles = doublonsDans(mailsValides, normEmail);
        if (mailsDoubles.length > 0) e.mail=`Email(s) en double : ${mailsDoubles.join(", ")}`;
      }
    }

    // Validation contacts des points focaux
    const pfMailsInvalides = focaux.flatMap(f=>f.mails.filter(Boolean).filter((m:string)=>!isEmailComplete(m)));
    if (pfMailsInvalides.length > 0) e.global=`Email(s) de point focal invalide(s) : ${pfMailsInvalides.join(", ")}`;
    else {
      const partages = contactsPartages(focaux);
      if (partages.length > 0) e.global=`Téléphone(s) ou email(s) en double entre points focaux : ${partages.join(", ")}`;
    }

    // Validation + normalisation du site web (on ne stocke que le domaine de base)
    let siteweb = form.siteweb?.trim() || "";
    if (siteweb) {
      const dom = extraireDomaine(siteweb);
      if (!dom) e.siteweb="Site web invalide – saisissez une adresse du type exemple.com";
      else siteweb = dom;
    }

    setErrors(e);
    if (Object.keys(e).length > 0) return;

    setSaving(true);
    try {
      const payload:any = {
        nom: form.nom,
        forme_juridique: form.forme_juridique||null,
        date_creation: form.date_creation||null,
        siege_pays_id: form.siege_pays_id||null,
        region_id: form.region_id||null,
        departement_id: form.departement_id||null,
        arrondissement_id: form.arrondissement_id||null,
        adresse: form.adresse||null,
        telephone: form.telephones.filter(Boolean).join(", ")||null,
        mail: form.mails.filter(Boolean).join(", ")||null,
        siteweb: siteweb||null,
        secteur_ids: form.secteur_ids||[],
        branche_ids: form.branche_ids||[],
        activite_ids: form.activite_ids||[],
        est_publie: true,
      };
      // La liste entière, chaque point focal déjà enregistré avec son
      // identifiant : le serveur met à jour, ajoute et retire
      const pf = focaux.filter(f=>f.nom.trim()).map(f=>({
        ...(f.id ? { id:f.id } : {}),
        civilite:f.civilite||"Monsieur", nom:f.nom, prenom:f.prenom,
        poste:f.poste,
        telephone: f.telephones.filter(Boolean).join(", ")||null,
        mail: f.mails.filter(Boolean).join(", ")||null,
        est_principal:f.est_principal
      }));
      payload.points_focaux = pf;

      const url = editItem?`${API_BASE}/entreprises/${editItem.id}`:`${API_BASE}/entreprises`;
      const res = await fetch(url,{method:editItem?"PATCH":"POST",headers:{"Content-Type":"application/json", ...(await authHeaders())},body:JSON.stringify(payload)});
      if (!res.ok) throw new Error(`Erreur ${res.status}`);
      setSaveOk(true); setTimeout(()=>{ onClose(); onSaved(); },700);
    } catch(err:any){ setErrors({global:err.message||"Erreur"}); } finally { setSaving(false); }
  };

  const errStyle = (f: string) => errors[f] ? { borderColor: "var(--danger)" } : undefined;
  const Err = ({ f }: { f: string }) => errors[f] ? <span style={{ fontSize: 11, color: "var(--danger)", marginTop: 3, display: "block" }}>{errors[f]}</span> : null;
  // Bouton « + » rond en pointillés – ajout d'une entrée (grisé tant que la
  // précédente n'est pas complète et valide)
  const BtnPlus = ({ ok, onClick, title }: { ok: boolean; onClick: () => void; title?: string }) => (
    <button onClick={()=>ok&&onClick()} disabled={!ok} title={ok?(title||"Ajouter"):(title||"Complétez d'abord l'entrée précédente")}
      style={{ width:24, height:24, borderRadius:6, border:`1.5px dashed ${ok?"rgb(var(--bleu-rgb) / 0.35)":"var(--bordure-forte)"}`,
        background:"rgb(var(--carte-rgb) / 0.7)", color:ok?"var(--bleu)":"var(--gris)", cursor:ok?"pointer":"not-allowed",
        display:"inline-flex", alignItems:"center", justifyContent:"center", transition:"all 0.15s", flexShrink:0 }}
      onMouseEnter={e=>{ if(ok){ e.currentTarget.style.borderColor="var(--bleu)"; e.currentTarget.style.background="rgb(var(--bleu-rgb) / 0.08)"; } }}
      onMouseLeave={e=>{ e.currentTarget.style.borderColor=ok?"rgb(var(--bleu-rgb) / 0.35)":"var(--bordure-forte)"; e.currentTarget.style.background="rgb(var(--carte-rgb) / 0.7)"; }}>
      <Plus size={13}/>
    </button>
  );

  const nbErreurs = Object.keys(errors).length;

  return (
    <FModal open={open} onClose={onClose} maxWidth={900}
      title={editItem ? "Modifier l'entreprise" : "Nouvelle entreprise"}
      subtitle={editItem ? editItem.nom : "Les champs marqués * sont obligatoires"}
      footer={<>
        {(errors.global || nbErreurs > 0) && (
          <FError style={{ flex:1, minWidth:0 }}>
            {errors.global || "Corrigez les champs signalés en rouge avant d'enregistrer."}
          </FError>
        )}
        <FButtonGhost onClick={onClose}>Annuler</FButtonGhost>
        <FButton onClick={handleSave} disabled={saving || saveOk} loading={saving} success={saveOk}>
          {saveOk ? "Enregistré !" : saving ? "Sauvegarde…" : editItem ? "Modifier" : "Créer l'entreprise"}
        </FButton>
      </>}>

      {/* Identification */}
      <FSection title="Identification">
        <FGrid cols="2fr 1fr 1fr">
          <div><FLabel>Dénomination sociale *</FLabel><FInput value={form.nom} onChange={e=>update("nom",e.target.value)} placeholder="Nom de l'entreprise" style={errStyle("nom")}/><Err f="nom"/></div>
          <div><FLabel>Forme juridique *</FLabel>
            <FSelect value={form.forme_juridique} onChange={e=>update("forme_juridique",e.target.value)} style={errStyle("forme_juridique")}>
              <option value="">– Sélectionner –</option>
              {FORMES_JURIDIQUES.map(f=><option key={f} value={f}>{f}</option>)}
            </FSelect><Err f="forme_juridique"/>
          </div>
          <div><FLabel>Date de création *</FLabel><FInput type="date" value={form.date_creation} max={new Date().toISOString().split("T")[0]} onChange={e=>update("date_creation",e.target.value)} style={errStyle("date_creation")}/><Err f="date_creation"/></div>
        </FGrid>
      </FSection>

      {/* Siège & localisation au Sénégal */}
      <FSection title="Siège & localisation">
        <FGrid cols={2} style={{marginBottom:14}}>
          <div>
            <FLabel>Pays du siège social</FLabel>
            <PaysSelect
              value={form.siege_pays_nom}
              onChange={nom => update("siege_pays_nom", nom)}
              onChangeId={id => update("siege_pays_id", id)}
              placeholder="Sélectionner le pays du siège social"
            />
          </div>
          <div>
            <FLabel>Pôle territorial *</FLabel>
            <FSelect value={poleId||""} onChange={e=>{
              const id = e.target.value ? parseInt(e.target.value) : null;
              setPoleId(id);
              // Le pôle change : la localisation repart de zéro, restreinte à ses régions
              update("region_id",null); update("departement_id",null); update("arrondissement_id",null);
            }}>
              <option value="">– Sélectionner un pôle d&apos;abord –</option>
              {poles.map((p:any)=>(
                <option key={p.id} value={p.id}>{p.pole_territoire}{p.localisation?` – ${p.localisation}`:""}</option>
              ))}
            </FSelect>
          </div>
        </FGrid>
        {(()=>{ const poleRegionIds: number[] = poles.find((p:any)=>p.id===poleId)?.region_ids || []; return (
        <div style={{opacity: poleId?1:0.45, pointerEvents: poleId?"auto":"none", transition:"opacity 0.2s"}}>
          <GeoCascadeSelect
            regionId={form.region_id} departementId={form.departement_id} arrondissementId={form.arrondissement_id}
            filterRegionIds={poleRegionIds.length>0?poleRegionIds:undefined}
            onChangeRegion={id=>{update("region_id",id);update("departement_id",null);update("arrondissement_id",null);}}
            onChangeDepartement={id=>{update("departement_id",id);update("arrondissement_id",null);}}
            onChangeArrondissement={id=>update("arrondissement_id",id)}/>
        </div>
        ); })()}
        <div style={{marginTop:14}}><FLabel>Adresse complète *</FLabel><FInput value={form.adresse} onChange={e=>update("adresse",e.target.value)} placeholder="Adresse physique" style={errStyle("adresse")}/><Err f="adresse"/></div>
      </FSection>

      {/* Contact : téléphones, emails et site web sur la même ligne */}
      <FSection title="Contact">
        <FGrid cols={3} style={{alignItems:"start"}}>
          {/* Téléphones */}
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
              <FLabel>Téléphone(s) *</FLabel>
              <BtnPlus ok={listePreteAjout(form.telephones, isPhoneComplete, normPhone)}
                onClick={()=>update("telephones",[...form.telephones,""])} title="Ajouter un numéro"/>
            </div>
            <div style={{display:"flex",flexDirection:"column" as const,gap:8}}>
              {form.telephones.map((tel:string, i:number) => (
                <div key={i} style={{display:"flex",alignItems:"flex-start",gap:6}}>
                  <div style={{flex:1,minWidth:0}}>
                    <PhoneInput value={tel} onChange={v=>{const arr=[...form.telephones];arr[i]=v;update("telephones",arr);}} placeholder="Numéro" />
                  </div>
                  {form.telephones.length > 1 && (
                    <button onClick={()=>update("telephones",form.telephones.filter((_:any,idx:number)=>idx!==i))}
                      style={{background:"rgb(var(--danger-rgb) / 0.07)",border:"none",cursor:"pointer",borderRadius:6,padding:"9px 8px",flexShrink:0,marginTop:1}}>
                      <X size={12} style={{color:"var(--danger)"}}/>
                    </button>
                  )}
                </div>
              ))}
            </div>
            <Err f="telephone"/>
          </div>

          {/* Emails */}
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
              <FLabel>Email(s) *</FLabel>
              <BtnPlus ok={listePreteAjout(form.mails, isEmailComplete, normEmail)}
                onClick={()=>update("mails",[...form.mails,""])} title="Ajouter un email"/>
            </div>
            <div style={{display:"flex",flexDirection:"column" as const,gap:8}}>
              {form.mails.map((mail:string, i:number) => (
                <div key={i} style={{display:"flex",gap:6}}>
                  <FInput type="email" value={mail} onChange={e=>{const arr=[...form.mails];arr[i]=e.target.value;update("mails",arr);}}
                    placeholder="email@domaine.sn" style={{flex:1, ...(mail&&(!isEmailComplete(mail)||form.mails.slice(0,i).some((m:string)=>normEmail(m)===normEmail(mail)))?{borderColor:"var(--danger)"}:{})}} />
                  {form.mails.length > 1 && (
                    <button onClick={()=>update("mails",form.mails.filter((_:any,idx:number)=>idx!==i))}
                      style={{background:"rgb(var(--danger-rgb) / 0.07)",border:"none",cursor:"pointer",borderRadius:6,padding:"9px 8px",flexShrink:0}}>
                      <X size={12} style={{color:"var(--danger)"}}/>
                    </button>
                  )}
                </div>
              ))}
            </div>
            <Err f="mail"/>
          </div>

          {/* Site web – normalisé au domaine de base dès la sortie du champ */}
          <div>
            {/* même hauteur d'en-tête que les colonnes voisines (bouton +) */}
            <div style={{display:"flex",alignItems:"center",minHeight:24,marginBottom:6}}>
              <FLabel>Site web</FLabel>
            </div>
            <FInput value={form.siteweb} onChange={e=>update("siteweb",e.target.value)}
              onBlur={()=>{ const v=form.siteweb?.trim(); if(v){ const d=extraireDomaine(v); if(d) update("siteweb",d); } }}
              placeholder="www.exemple.com" style={errStyle("siteweb")}/>
            <Err f="siteweb"/>
          </div>
        </FGrid>
      </FSection>

      {/* NAEMA */}
      <FSection title="Activité(s) de l'entreprise">
        <NaemaSelect secteurIds={form.secteur_ids||[]} brancheIds={form.branche_ids||[]} activiteIds={form.activite_ids||[]}
          onChangeSecteurs={ids=>update("secteur_ids",ids)} onChangeBranches={ids=>update("branche_ids",ids)} onChangeActivites={ids=>update("activite_ids",ids)}/>
      </FSection>

      {/* Points focaux */}
      <FSection title="Points focaux">
        {focaux.length > 0 && (
          <div style={{display:"flex",flexDirection:"column" as const,gap:12,marginBottom:10}}>
            {focaux.map((pf,i)=>(
              <FPanel key={i}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                  <div style={{display:"flex",alignItems:"center",gap:6}}><User size={13} style={{color:"var(--bleu)"}}/><span style={{fontSize:12,fontWeight:700,color:"var(--bleu)"}}>Point focal {i+1}</span></div>
                  <div style={{display:"flex",alignItems:"center",gap:12}}>
                    <label style={{display:"flex",alignItems:"center",gap:5,fontSize:12,color:"var(--texte)",cursor:"pointer"}}>
                      <input type="checkbox" checked={pf.est_principal} onChange={e=>updFocal(i,"est_principal",e.target.checked)}/> Principal
                    </label>
                    <button onClick={()=>setFocaux(prev=>prev.filter((_,idx)=>idx!==i))} style={{background:"none",border:"none",cursor:"pointer",padding:4}}><Trash size={13} style={{color:"var(--danger)"}}/></button>
                  </div>
                </div>
                <FGrid cols="auto 1fr 1fr 1fr" gap={10} style={{marginBottom:12}}>
                  <div><FLabel>Civilité</FLabel>
                    <FSelect value={pf.civilite||"Monsieur"} onChange={e=>updFocal(i,"civilite",e.target.value)} style={{minWidth:110}}>
                      <option value="Monsieur">Monsieur</option><option value="Madame">Madame</option>
                    </FSelect>
                  </div>
                  <div><FLabel>Nom *</FLabel><FInput value={pf.nom} onChange={e=>updFocal(i,"nom",e.target.value)} placeholder="Nom"/></div>
                  <div><FLabel>Prénom *</FLabel><FInput value={pf.prenom} onChange={e=>updFocal(i,"prenom",e.target.value)} placeholder="Prénom"/></div>
                  <div><FLabel>Poste</FLabel><FInput value={pf.poste} onChange={e=>updFocal(i,"poste",e.target.value)} /></div>
                </FGrid>

                {/* Contacts du focal : téléphones et emails côte à côte */}
                <FGrid cols={2} style={{alignItems:"start"}}>
                  <div>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                      <FLabel>Téléphone(s)</FLabel>
                      <BtnPlus ok={listePreteAjout(pf.telephones, isPhoneComplete, normPhone)}
                        onClick={()=>updFocal(i,"telephones",[...pf.telephones,""])} title="Ajouter un numéro"/>
                    </div>
                    <div style={{display:"flex",flexDirection:"column" as const,gap:6}}>
                      {pf.telephones.map((tel:string, ti:number)=>(
                        <div key={ti} style={{display:"flex",alignItems:"flex-start",gap:6}}>
                          <div style={{flex:1,minWidth:0}}>
                            <PhoneInput value={tel} onChange={v=>{const arr=[...pf.telephones];arr[ti]=v;updFocal(i,"telephones",arr);}} placeholder="Numéro"/>
                          </div>
                          {pf.telephones.length>1&&<button onClick={()=>updFocal(i,"telephones",pf.telephones.filter((_:any,idx:number)=>idx!==ti))} style={{background:"rgb(var(--danger-rgb) / 0.07)",border:"none",cursor:"pointer",borderRadius:6,padding:"9px 7px",marginTop:1}}><X size={11} style={{color:"var(--danger)"}}/></button>}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                      <FLabel>Email(s)</FLabel>
                      <BtnPlus ok={listePreteAjout(pf.mails, isEmailComplete, normEmail)}
                        onClick={()=>updFocal(i,"mails",[...pf.mails,""])} title="Ajouter un email"/>
                    </div>
                    <div style={{display:"flex",flexDirection:"column" as const,gap:6}}>
                      {pf.mails.map((mail:string, mi:number)=>(
                        <div key={mi} style={{display:"flex",gap:6}}>
                          <FInput type="email" value={mail} onChange={e=>{const arr=[...pf.mails];arr[mi]=e.target.value;updFocal(i,"mails",arr);}}
                            placeholder="email@domaine.sn" style={{flex:1, ...(mail&&(!isEmailComplete(mail)||pf.mails.slice(0,mi).some((m:string)=>normEmail(m)===normEmail(mail)))?{borderColor:"var(--danger)"}:{})}}/>
                          {pf.mails.length>1&&<button onClick={()=>updFocal(i,"mails",pf.mails.filter((_:any,idx:number)=>idx!==mi))} style={{background:"rgb(var(--danger-rgb) / 0.07)",border:"none",cursor:"pointer",borderRadius:6,padding:"9px 7px"}}><X size={11} style={{color:"var(--danger)"}}/></button>}
                        </div>
                      ))}
                    </div>
                  </div>
                </FGrid>
              </FPanel>
            ))}
          </div>
        )}
        {(()=>{ const ok=focaux.every(pf=>isContactComplete({...pf, civilite: pf.civilite||"Monsieur"},["civilite","nom","prenom"])) && contactsPartages(focaux).length===0; return (
        <button onClick={()=>ok&&setFocaux(prev=>[...prev,{...EMPTY_FOCAL, est_principal: prev.length===0}])} disabled={!ok}
          title={ok?undefined:"Complétez d'abord le point focal précédent (civilité, nom, prénom, téléphone et email valides)"}
          style={{display:"flex",alignItems:"center",gap:10,width:"100%",padding:"12px 14px",borderRadius:6,cursor:ok?"pointer":"not-allowed",opacity:ok?1:0.45,border:"2px dashed var(--bordure-forte)",background:"var(--carte-douce)",transition:"border-color 0.15s",fontFamily:"var(--font-google-sans)"}}
          onMouseEnter={e=>{if(ok)e.currentTarget.style.borderColor="var(--bleu)";}}
          onMouseLeave={e=>e.currentTarget.style.borderColor="var(--bordure-forte)"}>
          <Plus size={14} color="var(--gris)"/>
          <span style={{fontSize:13,color:"var(--gris)"}}>Ajouter un point focal</span>
        </button>
        ); })()}
      </FSection>
    </FModal>
  );
}
// ═══════════════════════════════════════════════════════════════════════════
// LA LISTE – dessin seulement. Mêmes appels, même ordre, mêmes actions.
// La carte, ses données, ses actions et l'état vide viennent du gabarit partagé
// des grilles d'administration : c'est là que se décide la forme, ici que se
// décide le CONTENU – quel badge, quelles données, quel contexte.
// ═══════════════════════════════════════════════════════════════════════════

// ── Carte entreprise ─────────────────────────────────────────────────────────
function CarteEntreprise({ e, onVoir, onEditer, onPublier, onSupprimer, publiant, supprimant }: {
  e: any; onVoir: () => void; onEditer: () => void; onPublier: () => void; onSupprimer: () => void;
  publiant: boolean; supprimant: boolean;
}) {
  const nonPublie = e.est_publie === false;

  // LA FORME JURIDIQUE PERD SA PARENTHÈSE – « Société Anonyme (SA) » devient
  // « Société Anonyme ». Le sigle ne tenait pas sur la ligne de contexte, et une
  // forme coupée à « Société par actions simplifi… (SA… » n'apprend rien de plus
  // que la forme entière. La fiche porte le libellé complet.
  const forme = e.forme_juridique ? e.forme_juridique.replace(/\s*\([^)]*\)\s*$/, "") : null;

  return (
    <CarteAdmin onVoir={onVoir} aria={`Ouvrir la fiche : ${e.nom}`}
      pointille={nonPublie} titre={e.nom}
      contexte={forme ? <TexteContexte>{forme}</TexteContexte> : null}
      // LE PÔLE TIENT LE COIN DROIT : c'est le rattachement territorial, la
      // propriété par laquelle on cherche une entreprise sur cette grille, et
      // celle que toutes portent. Sa couleur vient des jetons de pôle du design
      // system – la même que sur la page publique et sur la carte des zones.
      badge={e.pole_territoire_nom ? (
        <span title={e.pole_territoire_nom}
          style={{ ...badgePole(e.pole_territoire_nom), whiteSpace: "nowrap",
            overflow: "hidden", textOverflow: "ellipsis", flexShrink: 1, minWidth: 0 }}>
          {e.pole_territoire_nom}
        </span>
      ) : null}
      // « CRÉATION », NON « DATE DE CRÉATION » : l'intitulé passait à deux
      // lignes dans une colonne de 140 px et décalait la valeur d'un cran par
      // rapport à celle d'à côté. Le mot seul suffit – une date se reconnaît.
      donnees={[
        <Donnee key="c" label="Création" valeur={e.date_creation ? fmtDate(e.date_creation) : null} />,
        <Donnee key="r" label="Région" valeur={e.region_nom || null} />,
      ]}
      actions={<>
        <ActionCarte onClick={onEditer} titre="Modifier" teinte="var(--bleu)" icone={<Pencil size={13} />}>
          Modifier
        </ActionCarte>
        <ActionCarte onClick={onPublier} enCours={publiant}
          titre={e.est_publie ? "Retirer de la page publique" : "Publier"}
          teinte={e.est_publie ? "var(--vert)" : "var(--orange)"}
          icone={e.est_publie ? <EyeOff size={13} /> : <Eye size={13} />}>
          {e.est_publie ? "Retirer" : "Publier"}
        </ActionCarte>
        {nonPublie && <EtiquetteNonPublie />}
        <span style={{ marginLeft: "auto" }} />
        <ActionCarte onClick={onSupprimer} enCours={supprimant} titre="Supprimer"
          teinte="var(--danger)" icone={<Trash2 size={13} />} />
      </>} />
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// LE CONTRÔLE – les fiches qui faussent les comptes du territoire.
//
// Sur la carte publique, une région et son pôle comptent les entreprises dont
// la FICHE porte cette région. Deux écarts faussent ce compte sans bruit : une
// entreprise installée dans une zone d'une autre région que la sienne – ou
// sans région –, et une fiche dont le pôle n'est pas celui de sa région. Le
// serveur les relève (GET /entreprises/admin/controle, voir
// app/services/coherence_entreprises) ; ils se lisent ici en phrases, une
// fiche par ligne, avec le geste qui les corrige.
//
// UNE LISTE ET NON DES CARTES : on y lit des phrases entières, qu'une carte
// de 340 px couperait, et on la parcourt de haut en bas jusqu'à la vider.
// ═══════════════════════════════════════════════════════════════════════════

type Ecart = { type: "zone" | "pole"; texte: string };
type FicheAVerifier = {
  id: number; nom: string; est_publie: boolean;
  region_nom: string | null; pole_nom: string | null; problemes: Ecart[];
};
type Controle = { total: number; fiches: FicheAVerifier[] };

/** Une lecture réservée à l'administration : toujours fraîche, avec le jeton. */
async function lireAdmin<T>(url: string): Promise<T> {
  const r = await fetch(url, { ...SANS_CACHE, headers: { "Cache-Control": "no-cache", ...(await authHeaders()) } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function LigneAVerifier({ f, premiere, onModifier }: {
  f: FicheAVerifier; premiere: boolean; onModifier: () => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 20, padding: "15px 20px",
      borderTop: premiere ? "none" : "1px solid var(--bordure)" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <p title={f.nom} style={{ fontSize: 14, fontWeight: 800, color: "var(--encre)",
            letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.nom}</p>
          {!f.est_publie && <EtiquetteNonPublie />}
        </div>
        {/* Ce que porte la fiche aujourd'hui : ce que les phrases contredisent. */}
        <p style={{ fontSize: 12, color: "var(--gris)", marginTop: 2 }}>
          {f.region_nom || "Région non renseignée"} · {f.pole_nom || "Pôle non renseigné"}
        </p>
        <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "flex",
          flexDirection: "column", gap: 7 }}>
          {f.problemes.map((p, i) => (
            <li key={i} style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
              <span style={{ width: 46, flexShrink: 0, display: "inline-flex" }}>
                <PastilleContexte teinte="var(--orange)" rgb="var(--orange-rgb)">
                  {p.type === "zone" ? "Zone" : "Pôle"}
                </PastilleContexte>
              </span>
              <span style={{ fontSize: 12.5, color: "var(--texte)", lineHeight: 1.55 }}>{p.texte}</span>
            </li>
          ))}
        </ul>
      </div>
      <button type="button" onClick={onModifier} className="ro-w ds-bouton ds-bouton--secondaire"
        style={{ flexShrink: 0 }}>
        <Pencil size={13} /> Modifier
      </button>
    </div>
  );
}

/** L'onglet « À vérifier ». La recherche de la barre y filtre sur place : la
 *  liste est courte et déjà là. */
function ControleFiches({ controle, erreur, onRelire, q, onEffacer, onModifier, onAccorderPoles, accordant }: {
  controle: Controle | undefined; erreur: boolean; onRelire: () => void;
  q: string; onEffacer: () => void;
  onModifier: (id: number) => void;
  onAccorderPoles: (n: number) => void; accordant: boolean;
}) {
  if (!controle) return erreur ? <ErreurChargement onRetry={onRelire} />
    : <SkeletonCards n={4} cols={1} height={96} />;
  if (controle.total === 0) return (
    <EtatVide icone={<CheckCircle size={26} />} titre="Aucune fiche à vérifier"
      texte="Les régions, les pôles et les zones des entreprises concordent : chacune est comptée là où elle se trouve." />
  );

  const texte = q.trim().toLowerCase();
  const fiches = !texte ? controle.fiches : controle.fiches.filter(f =>
    [f.nom, f.region_nom, f.pole_nom, ...f.problemes.map(p => p.texte)]
      .some(v => v && v.toLowerCase().includes(texte)));
  // Les écarts de pôle se corrigent d'un geste : le pôle se déduit de la
  // région. Ceux de zone, fiche par fiche – la fiche peut avoir raison contre
  // le rattachement.
  const nbPoles = controle.fiches.filter(f => f.problemes.some(p => p.type === "pole")).length;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24,
        flexWrap: "wrap", marginBottom: 16 }}>
        <p style={{ fontSize: 13, color: "var(--gris-fort)", lineHeight: 1.6, maxWidth: 720 }}>
          Sur la carte du territoire, une entreprise est comptée dans la région et le pôle que porte
          sa fiche. Ces fiches contredisent une zone où l&apos;entreprise est installée, ou le pôle de sa région.
        </p>
        {nbPoles > 0 && (
          <button type="button" onClick={() => onAccorderPoles(nbPoles)} disabled={accordant}
            className="ro-w ds-bouton ds-bouton--secondaire" style={{ flexShrink: 0 }}>
            {accordant ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <CheckCheck size={14} />}
            Accorder les pôles aux régions ({nbPoles})
          </button>
        )}
      </div>
      {fiches.length === 0 ? (
        <EtatVide icone={<Search size={26} />} titre="Aucune fiche trouvée"
          texte={`Aucune fiche à vérifier ne correspond à « ${q.trim()} ».`}
          action={
            <button onClick={onEffacer} className="ds-bouton ds-bouton--secondaire">
              <X size={13} /> Effacer la recherche
            </button>
          } />
      ) : (
        <div className="charge-in" style={{ background: "var(--carte)", border: "1px solid var(--filet-carte)",
          borderRadius: 6, boxShadow: "var(--ombre-1)", overflow: "hidden" }}>
          {fiches.map((f, i) => (
            <LigneAVerifier key={f.id} f={f} premiere={i === 0} onModifier={() => onModifier(f.id)} />
          ))}
        </div>
      )}
    </>
  );
}

// ── Page principale ───────────────────────────────────────────────────────────
export default function AdminEntreprises() {
  const [modal,       setModal]       = useState(false);
  const [editItem,    setEditItem]    = useState<any>(null);
  const [vue,         setVue]         = useState<any>(null);
  const [deleting,    setDeleting]    = useState<string|null>(null);
  const [togglingId,  setTogglingId]  = useState<string|null>(null);
  const [q,           setQ]           = useState("");
  const [onglet,      setOnglet]      = useState<"toutes" | "a_verifier">("toutes");
  const [accordant,   setAccordant]   = useState(false);

  // Les cartes, soixante à la fois, par nom, la recherche appliquée par le
  // serveur : la page aspirait l'annuaire entier, 125 requêtes et 12 Mo sur
  // la base de banc. Toujours relues à l'ouverture de la page (frais) : on
  // y modifie.
  const qEnvoyee = useDebounced(q.trim(), 250);
  const url = `${API_BASE}/entreprises/cartes?${new URLSearchParams({ admin: "true", tri: "nom", par_page: "60", ...(qEnvoyee ? { q: qEnvoyee } : {}) })}`;
  const listeQ = useListePaginee<any>(url, { frais: true, authentifie: true });
  const entreprises = listeQ.elements;
  const loading = listeQ.isPending, erreur = listeQ.isError && entreprises.length === 0;

  // LE CONTRÔLE, lu dès l'ouverture : son compte paraît sur l'onglet avant
  // qu'on l'ouvre. Il se relit avec la liste – un enregistrement peut
  // corriger une fiche, ou en dérégler une.
  const controleQ = useQuery({
    queryKey: ["entreprises-controle"],
    queryFn: () => lireAdmin<Controle>(`${API_BASE}/entreprises/admin/controle`),
    staleTime: 0, refetchOnMount: "always",
  });
  const charger = () => { listeQ.refetch(); controleQ.refetch(); };
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = listeQ;
  const temoin = useTemoinDeFin(() => { if (!isFetchingNextPage) fetchNextPage(); }, !!hasNextPage, null);

  // La fiche complète, relue au moment de l'ouvrir ou de la modifier
  const lireFiche = (id: number) => lireFrais<{ id: number }>(`${API_BASE}/entreprises/${id}`);
  const openCreate = () => { setEditItem(null); setModal(true); };
  const openEdit = async (e: { id: number }) => {
    try { setEditItem(await lireFiche(e.id)); setModal(true); }
    catch (err) {
      console.error(err);
      if (await confirmer("La fiche n'a pas pu être chargée. Vérifiez la connexion puis réessayez.",
        { titre: "Fiche indisponible", boutonOk: "Réessayer" })) openEdit(e);
    }
  };
  // La vue s'ouvre sur la fiche complète : attendue 0,4 s au plus, sans quoi
  // elle s'ouvre sur la carte et se complète à l'arrivée (lib/ouvertureFiche,
  // côté page publique). Seule la dernière demande compte : deux clics
  // rapprochés n'ouvrent pas la première fiche si sa réponse arrive après
  // celle de la seconde.
  const vueDemandee = useRef(0);
  const voir = async (e: { id: number }) => {
    const n = ++vueDemandee.current;
    let ouverte = false;
    const delai = setTimeout(() => { if (n === vueDemandee.current) { ouverte = true; setVue(e); } }, 400);
    try {
      const plein = await lireFiche(e.id);
      clearTimeout(delai);
      if (n !== vueDemandee.current) return;
      setVue((v: { id: number } | null) => (!ouverte || v?.id === e.id) ? plein : v);
    } catch (err) {
      clearTimeout(delai);
      console.error(err);
      if (!ouverte && n === vueDemandee.current) setVue(e);
    }
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmer("Supprimer cette entreprise ?"))) return;
    setDeleting(id);
    try { await fetch(`${API_BASE}/entreprises/${id}`, { method: "DELETE", headers: await authHeaders() }); charger(); }
    finally { setDeleting(null); }
  };

  const handleTogglePublie = async (e: any) => {
    setTogglingId(e.id);
    try {
      await fetch(`${API_BASE}/entreprises/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify({ est_publie: !e.est_publie }) });
      charger();
    } finally { setTogglingId(null); }
  };

  // Le pôle d'une entreprise se déduit de sa région : la mise en accord n'a
  // rien à arbitrer (POST /entreprises/admin/controle/poles).
  const accorderPoles = async (n: number) => {
    const ok = await confirmer(
      `${n > 1 ? `${n} fiches recevront le pôle de leur région` : "Une fiche recevra le pôle de sa région"}. La carte du territoire ` +
      "compte déjà chaque entreprise dans le pôle de sa région ; la liste publique l'affichera sous le même.",
      { titre: "Accorder les pôles aux régions", boutonOk: "Accorder" });
    if (!ok) return;
    for (;;) {
      setAccordant(true);
      try {
        const r = await fetch(`${API_BASE}/entreprises/admin/controle/poles`, { method: "POST", headers: await authHeaders() });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        charger();
        return;
      } catch (err) {
        console.error(err);
      } finally { setAccordant(false); }
      if (!(await confirmer("La mise en accord n'a pas abouti. Vérifiez la connexion puis réessayez.",
        { titre: "Pôles non accordés", boutonOk: "Réessayer" }))) return;
    }
  };

  // LA RECHERCHE PORTE SUR CE QUE LA CARTE MONTRE, plus le pôle et la forme :
  // ce sont les quatre entrées par lesquelles on cherche une entreprise dans un
  // registre – son nom, son territoire, sa région, son statut juridique. Elle
  // s'applique sur le serveur (/entreprises/cartes?admin=true).
  const liste = entreprises;
  const enRecherche = qEnvoyee !== "";

  return (
    <div style={{ fontFamily: "var(--font-google-sans)" }}>
      <style>{STYLE_GRILLE}</style>

      {/* Pas de compte contre le titre : il répéterait celui de l'onglet. */}
      <EnteteAdmin titre="Entreprises installées"
        recherche={!loading && !erreur && (entreprises.length > 0 || q !== "") ? (
          <ChampRecherche value={q} onChange={setQ} arrondi
            placeholder="Rechercher…" style={{ width: 238 }} />
        ) : null}
        action={<BoutonPrincipal onClick={openCreate}>
          Ajouter une entreprise
        </BoutonPrincipal>}>
        {/* Le registre, et ce qu'il faut y reprendre. Le second onglet porte
            son compte d'emblée : on sait s'il y a du travail sans l'ouvrir. */}
        <Segments value={onglet} onChange={setOnglet} options={[
          { v: "toutes", l: "Toutes", n: loading ? null : listeQ.total },
          { v: "a_verifier", l: "À vérifier", n: controleQ.isError ? undefined : (controleQ.data?.total ?? null) },
        ] as const} />
      </EnteteAdmin>

      <div style={{ padding: "20px 32px 80px" }}>
        {onglet === "a_verifier" ? (
          <ControleFiches controle={controleQ.data} erreur={controleQ.isError}
            onRelire={() => controleQ.refetch()} q={q} onEffacer={() => setQ("")}
            onModifier={id => openEdit({ id })} onAccorderPoles={accorderPoles} accordant={accordant} />
        ) : loading ? (
          <SkeletonCards n={6} cols={3} height={172} />
        ) : erreur ? (
          <ErreurChargement onRetry={() => charger()} />
        ) : entreprises.length === 0 && !enRecherche ? (
          <EtatVide icone={<IconeModule taille={26} />} titre="Aucune entreprise enregistrée"
            texte="Les entreprises publiées alimentent l'annuaire des sociétés installées."
            action={<BoutonPrincipal onClick={openCreate}>
              Ajouter une entreprise
            </BoutonPrincipal>} />
        ) : liste.length === 0 ? (
          <EtatVide icone={<Search size={26} />} titre="Aucune entreprise trouvée"
            texte={`Aucune entreprise ne correspond à « ${q.trim()} ».`}
            action={
              <button onClick={() => setQ("")} className="ds-bouton ds-bouton--secondaire">
                <X size={13} /> Effacer la recherche
              </button>
            } />
        ) : (
          <>
          <div className="charge-in adm-grille" style={{ opacity: listeQ.isPlaceholderData ? 0.55 : 1, transition: "opacity 0.15s" }}>
            {liste.map(e => (
              <CarteEntreprise key={e.id} e={e}
                onVoir={() => voir(e)} onEditer={() => openEdit(e)}
                onPublier={() => handleTogglePublie(e)} onSupprimer={() => handleDelete(e.id)}
                publiant={togglingId === e.id} supprimant={deleting === e.id} />
            ))}
          </div>
          {/* La suite arrive au fil du défilement */}
          {hasNextPage && <div ref={temoin} style={{ height: 1 }} />}
          {isFetchingNextPage && <div style={{ marginTop: 14 }}><SkeletonCards n={3} cols={3} height={172} /></div>}
          {listeQ.isError && !isFetchingNextPage && <div style={{ marginTop: 14 }}><ErreurChargement onRetry={() => fetchNextPage()} /></div>}
          </>
        )}
      </div>

      {/* Fiche (même modal que la page publique) + raccourci de modification */}
      <EntreprisePublicModal entreprise={vue} onClose={() => setVue(null)} actions={vue ? (
        <button className="ro-w ds-bouton ds-bouton--primaire" onClick={() => { const v = vue; setVue(null); openEdit(v); }}
          style={{ height: 36, padding: "0 16px", fontSize: 13 }}>
          <Pencil size={13} /> Modifier
        </button>
      ) : null} />

      <EntrepriseModal open={modal} onClose={() => setModal(false)} editItem={editItem} onSaved={charger} />
    </div>
  );
}
