"use client";

// Téléphone du technicien (démo) : on dicte ou on écrit le compte rendu, l'agent agit, et pose ses questions.
import { useRef, useState } from "react";
import { TECHNICIENS, type Question, type Resultat } from "@/lib/demo-agent";

const BOUTON = { padding: "12px 16px", borderRadius: 14, border: "none", fontSize: 16, cursor: "pointer", width: "100%" };

export default function Telephone() {
  const [technicien, setTechnicien] = useState<string>("Enzo");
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
      if ((data.resultat as Resultat).question === null) setTexte("");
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
    const flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    morceaux.current = [];
    const r = new MediaRecorder(flux);
    r.ondataavailable = (e) => morceaux.current.push(e.data);
    r.onstop = async () => {
      flux.getTracks().forEach((t) => t.stop());
      const blob = new Blob(morceaux.current, { type: r.mimeType });
      setEnCours(true);
      try {
        const { transcrire } = await import("@/lib/dictee");
        const t = await transcrire(blob);
        setTexte((avant) => (avant ? `${avant} ${t}` : t));
      } catch {
        setErreur("Transcription impossible : écrivez le compte rendu.");
      } finally {
        setEnCours(false);
      }
    };
    recorder.current = r;
    r.start();
    setEnregistrement(true);
  }

  function arreter() {
    recorder.current?.stop();
    setEnregistrement(false);
  }

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif", color: "#13293d" }}>
      <h1 style={{ fontSize: 20, marginBottom: 4 }}>Compte rendu</h1>
      <p style={{ color: "#5b7085", fontSize: 13, marginTop: 0 }}>Données fictives. Dictez ce qui s&apos;est passé, l&apos;agent s&apos;occupe du reste.</p>

      <label style={{ display: "block", fontSize: 14, marginBottom: 12 }}>
        Technicien
        <select value={technicien} onChange={(e) => setTechnicien(e.target.value)} style={{ display: "block", width: "100%", padding: 10, marginTop: 4, borderRadius: 10, border: "1px solid #d6e3ec" }}>
          {TECHNICIENS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>

      {!question && (
        <>
          <button
            type="button"
            onClick={enregistrement ? arreter : demarrer}
            style={{ ...BOUTON, background: enregistrement ? "#b91c1c" : "#2a7fba", color: "#fff", marginBottom: 10 }}
          >
            {enregistrement ? "Arrêter l'enregistrement" : "Dicter le compte rendu"}
          </button>
          <textarea
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            rows={5}
            placeholder="Ou écrivez le compte rendu ici"
            style={{ width: "100%", padding: 10, borderRadius: 10, border: "1px solid #d6e3ec", boxSizing: "border-box", fontSize: 15 }}
          />
          <button
            type="button"
            disabled={enCours || texte.trim() === ""}
            onClick={() => envoyer({ texte, technicien })}
            style={{ ...BOUTON, background: "#2f855a", color: "#fff", marginTop: 10, opacity: enCours || texte.trim() === "" ? 0.5 : 1 }}
          >
            {enCours ? "L'agent travaille…" : "Envoyer le compte rendu"}
          </button>
        </>
      )}

      {question && (
        <section style={{ border: "1px solid #b7791f", background: "#fdf3dc", borderRadius: 14, padding: 14, marginTop: 8 }}>
          <strong>L&apos;agent demande :</strong>
          <p style={{ fontSize: 16, margin: "6px 0 12px" }}>{question.texte}</p>
          {question.choix.map((c) => (
            <button
              key={c.ref}
              type="button"
              disabled={enCours}
              onClick={() => envoyer({ reponse: c.ref })}
              style={{ ...BOUTON, background: "#fff", color: "#13293d", border: "1px solid #d6e3ec", marginBottom: 8 }}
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
          <p style={{ fontSize: 12, color: "#5b7085", marginBottom: 0 }}>Regardez l&apos;agenda sur le PC.</p>
        </section>
      )}

      {erreur && <p role="alert" style={{ color: "crimson", fontSize: 14 }}>{erreur}</p>}
    </main>
  );
}
