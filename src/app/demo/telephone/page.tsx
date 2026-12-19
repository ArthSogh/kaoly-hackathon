"use client";

// Téléphone du technicien (démo) : on dicte ou on écrit le compte rendu, l'agent agit, et pose ses questions.
import { useRef, useState } from "react";
import type { Question, Resultat } from "@/lib/demo-agent";
import { ficheParRegles, type Fiche } from "@/lib/fiche";

const BOUTON = { padding: "12px 16px", borderRadius: 14, border: "none", fontSize: 16, cursor: "pointer", width: "100%" };

// Les éléments attendus dans un compte rendu professionnel.
const ATTENDUS: { nom: string; donne: (f: Fiche) => boolean }[] = [
  { nom: "le nom du client", donne: (f) => f.client !== "" },
  { nom: "la localisation (ville ou adresse)", donne: (f) => f.lieu !== "" },
  { nom: "l'intervention réalisée", donne: (f) => f.travaux !== "" },
  { nom: "les pièces posées (ou « aucune pièce »)", donne: (f) => f.pieces !== "" },
  { nom: "la durée passée sur place", donne: (f) => f.duree_minutes > 0 },
  { nom: "s'il faut repasser (oui ou non)", donne: (f) => f.repasser !== "" },
];

function AsTuPrecise({ texte }: { texte: string }) {
  const fiche = ficheParRegles(texte);
  return (
    <section aria-label="Éléments du compte rendu" style={{ border: "1px solid #e5e8ed", background: "#fff", borderRadius: 14, padding: 14, marginTop: 10 }}>
      <strong style={{ fontSize: 15 }}>As-tu précisé ?</strong>
      <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0", fontSize: 14, lineHeight: 1.7 }}>
        {ATTENDUS.map((a) => {
          const ok = a.donne(fiche);
          return (
            <li key={a.nom} style={{ color: ok ? "#2f855a" : "#1e2939" }}>
              <span aria-hidden="true" style={{ display: "inline-block", width: 22, fontWeight: 700, color: ok ? "#2f855a" : "#b7791f" }}>
                {ok ? "✓" : "○"}
              </span>
              {a.nom}
              <span style={{ position: "absolute", left: -9999 }}>{ok ? " : précisé" : " : à préciser"}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Où en est le compte rendu : transcription, puis analyse, puis envoi confirmé.
type Phase = "" | "transcription" | "analyse" | "envoye";
const PHASES: { cle: Phase; nom: string }[] = [
  { cle: "transcription", nom: "Transcription" },
  { cle: "analyse", nom: "Analyse" },
  { cle: "envoye", nom: "Envoyé" },
];

function Etapes({ phase, voix }: { phase: Phase; voix: boolean }) {
  // Un compte rendu écrit au clavier n'a pas d'étape de transcription.
  const phases = voix || phase === "transcription" ? PHASES : PHASES.slice(1);
  const rang = phases.findIndex((p) => p.cle === phase);
  return (
    <ol aria-live="polite" className="etapes">
      {phases.map((p, i) => {
        const fait = i < rang || phase === "envoye";
        return (
          <li key={p.cle} className={fait ? "fait" : i === rang ? "actif" : ""}>
            <span aria-hidden="true">{fait ? "✓" : ""}</span>
            {p.nom}
          </li>
        );
      })}
    </ol>
  );
}

// Fait battre le bouton micro au rythme de la voix (variable CSS --voix, de 0 à 1). Retourne l'arrêt.
function ecouter(flux: MediaStream, bouton: HTMLElement | null): () => void {
  if (!bouton || typeof AudioContext === "undefined") return () => {};
  const contexte = new AudioContext();
  void contexte.resume(); // Safari le crée parfois en pause
  const analyseur = contexte.createAnalyser();
  analyseur.fftSize = 512;
  contexte.createMediaStreamSource(flux).connect(analyseur);
  const onde = new Uint8Array(analyseur.fftSize);
  let image = 0;
  const battre = () => {
    analyseur.getByteTimeDomainData(onde);
    const force = Math.sqrt(onde.reduce((somme, v) => somme + (v - 128) ** 2, 0) / onde.length) / 40;
    bouton.style.setProperty("--voix", String(Math.min(1, force)));
    image = requestAnimationFrame(battre);
  };
  battre();
  return () => {
    cancelAnimationFrame(image);
    bouton.style.removeProperty("--voix");
    void contexte.close();
  };
}

export default function Telephone() {

  const [phase, setPhase] = useState<Phase>("");
  const micro = useRef<HTMLButtonElement>(null);
  const dicte = useRef(false); // le texte en cours vient-il du micro ?
  const [voix, setVoix] = useState(false);
  const [texte, setTexte] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [enregistrement, setEnregistrement] = useState(false);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [erreur, setErreur] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const morceaux = useRef<Blob[]>([]);

  async function envoyer(corps: Record<string, unknown>) {
    setEnCours(true);
    setPhase("analyse");
    setVoix(dicte.current);
    setErreur("");
    try {
      const res = await fetch("/api/demo/evenement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Envoi impossible");
      setResultat(data.resultat as Resultat);
      setQuestion((data.resultat as Resultat).question);
      const suite = (data.resultat as Resultat).question;
      if (suite === null || suite.choix.length === 0) setTexte("");
      setPhase(suite ? "" : "envoye");
      if (suite === null) dicte.current = false;
      // Compte rendu appliqué : on laisse lire le résultat, puis on ouvre l'agenda, qui rejoue l'arrivée du compte rendu.
      if (suite === null && (data.resultat as Resultat).changements.length > 0) {
        setTimeout(() => window.location.assign("/demo/bo?recu=1"), 3500);
      }
    } catch (e) {
      setPhase("");
      setErreur(e instanceof Error ? e.message : "Erreur");
    } finally {
      setEnCours(false);
    }
  }

  async function demarrer() {
    if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") {
      setErreur("Micro indisponible : écrivez le compte rendu.");
      return;
    }
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setErreur("Micro refusé : écrivez le compte rendu.");
      return;
    }
    setErreur("");
    morceaux.current = [];
    const r = new MediaRecorder(flux);
    const taire = ecouter(flux, micro.current);
    setPhase("");
    setResultat(null);
    r.ondataavailable = (e) => morceaux.current.push(e.data);
    r.onstop = async () => {
      taire();
      flux.getTracks().forEach((t) => t.stop());
      const blob = new Blob(morceaux.current, { type: r.mimeType });
      setEnCours(true);
      setPhase("transcription");
      try {
        const { transcrireEnLigne } = await import("@/lib/dictee");
        const t = await transcrireEnLigne(blob);
        dicte.current = true;
        setTexte((avant) => (avant ? `${avant} ${t}` : t));
      } catch {
        setErreur("Transcription impossible : écrivez le compte rendu.");
      } finally {
        setPhase("");
        setEnCours(false);
      }
    };
    recorder.current = r;
    r.start();
    // Deux minutes au plus : au-delà, le fichier dépasse la limite d'envoi.
    setTimeout(() => {
      if (r.state === "recording") {
        r.stop();
        setEnregistrement(false);
      }
    }, 120000);
    setEnregistrement(true);
  }

  function arreter() {
    recorder.current?.stop();
    setEnregistrement(false);
  }

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: 16, color: "#1e2939" }}>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>Bonjour Cédric</h1>

      {question && question.choix.length === 0 && (
        <section style={{ border: "1px solid #b7791f", background: "#fdf3dc", borderRadius: 14, padding: 14, margin: "8px 0 12px" }}>
          <strong>L&apos;agent demande :</strong>
          <p style={{ fontSize: 16, margin: "6px 0 8px" }}>{question.texte}</p>
          <button
            type="button"
            onClick={async () => {
              await fetch("/api/demo/evenement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ abandon: true }) });
              setQuestion(null);
              setResultat(null);
              setTexte("");
            }}
            style={{ background: "none", border: "none", padding: 0, color: "#6b7280", textDecoration: "underline", cursor: "pointer", fontSize: 13 }}
          >
            Abandonner ce compte rendu
          </button>
        </section>
      )}

      {(!question || question.choix.length === 0) && (
        <>
          <div className="micro-zone">
            <button
              ref={micro}
              type="button"
              className={enregistrement ? "micro ecoute" : "micro"}
              disabled={enCours}
              onClick={enregistrement ? arreter : demarrer}
              aria-label={enregistrement ? "Arrêter l'enregistrement" : question ? "Dicter les précisions" : "Dicter le compte rendu"}
            >
              {enregistrement ? (
                <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="6" width="12" height="12" rx="2.5" />
                </svg>
              ) : (
                <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              )}
            </button>
            <span>{enregistrement ? "J'écoute… touchez pour arrêter" : question ? "Dicter les précisions" : "Dicter le compte rendu"}</span>
          </div>
          {phase !== "" && <Etapes phase={phase} voix={voix} />}
          <textarea
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            rows={5}
            placeholder={question ? "Ou écrivez les précisions ici" : "Ou écrivez le compte rendu ici"}
            style={{ width: "100%", padding: 10, borderRadius: 10, border: "1px solid #e5e8ed", boxSizing: "border-box", fontSize: 15 }}
          />
          {!question && texte.trim() !== "" && <AsTuPrecise texte={texte} />}
          <button
            type="button"
            disabled={enCours || texte.trim() === ""}
            onClick={() => envoyer({ texte })}
            style={{ ...BOUTON, background: "#1e2939", color: "#fff", marginTop: 10, opacity: enCours || texte.trim() === "" ? 0.5 : 1 }}
          >
            {enCours ? "L'agent travaille…" : question ? "Envoyer les précisions" : "Envoyer le compte rendu"}
          </button>
        </>
      )}

      {question && question.choix.length > 0 && (
        <section style={{ border: "1px solid #b7791f", background: "#fdf3dc", borderRadius: 14, padding: 14, marginTop: 8 }}>
          <strong>L&apos;agent demande :</strong>
          <p style={{ fontSize: 16, margin: "6px 0 12px" }}>{question.texte}</p>
          {question.choix.map((c) => (
            <button
              key={c.ref}
              type="button"
              disabled={enCours}
              onClick={() => envoyer({ reponse: c.ref })}
              style={{ ...BOUTON, background: "#fff", color: "#1e2939", border: "1px solid #e5e8ed", marginBottom: 8 }}
            >
              {c.libelle} ({c.ref})
            </button>
          ))}
        </section>
      )}

      {question && question.choix.length > 0 && phase !== "" && <Etapes phase={phase} voix={voix} />}

      {resultat && !question && (
        <section style={{ border: "1px solid #2f855a", background: "#e3f4ea", borderRadius: 14, padding: 14, marginTop: 12 }}>
          <strong>{resultat.message}</strong>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 14 }}>
            {resultat.changements.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {resultat.changements.length > 0 && <p style={{ margin: "10px 0 0", fontSize: 13, color: "#256b48" }}>Ouverture de l&apos;agenda…</p>}
        </section>
      )}

      {erreur && <p role="alert" style={{ color: "crimson", fontSize: 14 }}>{erreur}</p>}
    </main>
  );
}
