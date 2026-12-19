"use client";

import { useState } from "react";

export default function Home() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setAnswer("");
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Erreur inconnue");
      setAnswer(data.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1>Kaoly Hackathon</h1>
      <p>Application en ligne, sans installation nécessaire.</p>
      <p>
        <a href="/terrain">Compte rendu après intervention (technicien)</a>
        {" | "}
        <a href="/gestion">Gestion des factures (back office)</a> | <a href="/agenda">Agenda des interventions</a>
      </p>

      <p><a href="/technicien">Calendrier des techniciens (données fictives)</a></p>
      <form onSubmit={ask}>
        <label htmlFor="q">Pose une question à l&apos;agent</label>
        <br />
        <textarea
          id="q"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          rows={4}
          style={{ width: "100%", marginTop: 8 }}
          required
        />
        <br />
        <button type="submit" disabled={loading || !question.trim()} style={{ marginTop: 8 }}>
          {loading ? "Réflexion…" : "Envoyer"}
        </button>
      </form>

      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {answer && <pre style={{ whiteSpace: "pre-wrap", marginTop: 24 }}>{answer}</pre>}
    </main>
  );
}
