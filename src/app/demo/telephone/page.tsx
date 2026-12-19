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

export default function Telephone() {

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
    } catch (e) {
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
    r.ondataavailable = (e) => morceaux.current.push(e.data);
    r.onstop = async () => {
      flux.getTracks().forEach((t) => t.stop());
      const blob = new Blob(morceaux.current, { type: r.mimeType });
      setEnCours(true);
      try {
        const { transcrireEnLigne } = await import("@/lib/dictee");
        const t = await transcrireEnLigne(blob);
        setTexte((avant) => (avant ? `${avant} ${t}` : t));
      } catch {
        setErreur("Transcription impossible : écrivez le compte rendu.");
      } finally {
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
      <p style={{ color: "#6b7280", fontSize: 13, marginTop: 0 }}>Données fictives. Dictez ce qui s&apos;est passé, l&apos;agent s&apos;occupe du reste.</p>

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
          <button
            type="button"
            onClick={enregistrement ? arreter : demarrer}
            style={{ ...BOUTON, background: enregistrement ? "#e40014" : "#146aff", color: "#fff", marginBottom: 10 }}
          >
            {enregistrement ? "Arrêter l'enregistrement" : question ? "Dicter les précisions" : "Dicter le compte rendu"}
          </button>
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

      {resultat && !question && (
        <section style={{ border: "1px solid #2f855a", background: "#e3f4ea", borderRadius: 14, padding: 14, marginTop: 12 }}>
          <strong>{resultat.message}</strong>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 14 }}>
            {resultat.changements.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p style={{ fontSize: 12, color: "#6b7280", marginBottom: 0 }}>Regardez l&apos;agenda sur le PC.</p>
        </section>
      )}

      {erreur && <p role="alert" style={{ color: "crimson", fontSize: 14 }}>{erreur}</p>}
    </main>
  );
}
