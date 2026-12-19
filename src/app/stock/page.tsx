"use client";

// Gestion des stocks (prototype). Objectif par matériel, évolution sur 7 jours, écart, demande fournisseur
// (une action, simulée : rien n'est envoyé) et réception des commandes par l'acheteur. Données fictives.
import { useEffect, useMemo, useState } from "react";
import catalogueJson from "@/demo-data/catalogue.json";
import stockJson from "@/demo-data/stock.json";
import { jourLocal } from "@/lib/agenda";
import type { Stock } from "@/lib/post-intervention";
import {
  EVENEMENT_STOCK,
  aCommander,
  appliquerReceptions,
  creerCommande,
  ecart,
  ecrireCommandes,
  ecrireMouvements,
  ecrireObjectifs,
  ecrireStock,
  enCommande,
  historique7Jours,
  lireCommandes,
  lireMouvements,
  lireObjectifs,
  lireStock,
  quantiteRestante,
  receptionner,
  stockTotal,
  type Commande,
  type Mouvement,
} from "@/lib/stock-pilotage";

const STOCK_INITIAL = stockJson as Stock;
const LIBELLE = new Map((catalogueJson as { ref: string; libelle: string }[]).map((c) => [c.ref, c.libelle]));

const BOUTON = { padding: "6px 12px", cursor: "pointer", borderRadius: 999, border: "1px solid #2a7fba", background: "#2a7fba", color: "#fff" };
const CARTE = { border: "1px solid #d6e3ec", borderRadius: 14, background: "#fff", padding: 14, marginBottom: 16 };

// Mini graphe des 7 derniers jours (valeur en fin de journée).
function Courbe({ valeurs }: { valeurs: number[] }) {
  const min = Math.min(...valeurs);
  const max = Math.max(...valeurs);
  const L = 120;
  const H = 28;
  const pas = L / (valeurs.length - 1);
  const y = (v: number) => (max === min ? H / 2 : H - 3 - ((v - min) / (max - min)) * (H - 6));
  const points = valeurs.map((v, i) => `${(i * pas).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg width={L} height={H} role="img" aria-label={`Évolution : ${valeurs.join(", ")}`}>
      <polyline points={points} fill="none" stroke="#2a7fba" strokeWidth={2} />
      <circle cx={(valeurs.length - 1) * pas} cy={y(valeurs[valeurs.length - 1])} r={3} fill="#2a7fba" />
    </svg>
  );
}

export default function Stock_() {
  const [aujourdhui, setAujourdhui] = useState<string | null>(null);
  const [stock, setStock] = useState<Stock>(STOCK_INITIAL);
  const [mouvements, setMouvements] = useState<Mouvement[]>([]);
  const [objectifs, setObjectifs] = useState<Record<string, number>>({});
  const [commandes, setCommandes] = useState<Commande[]>([]);
  const [filtre, setFiltre] = useState<"sous" | "mouvement" | "tous">("sous");
  const [recherche, setRecherche] = useState("");
  const [saisies, setSaisies] = useState<Record<string, string>>({}); // clé "numéro|référence"
  const [message, setMessage] = useState<{ texte: string; erreur: boolean }>({ texte: "", erreur: false });

  useEffect(() => {
    const charger = () => {
      setStock(lireStock(STOCK_INITIAL));
      setMouvements(lireMouvements());
      setObjectifs(lireObjectifs());
      setCommandes(lireCommandes());
    };
    setAujourdhui(jourLocal(new Date()));
    charger();
    window.addEventListener(EVENEMENT_STOCK, charger);
    window.addEventListener("storage", charger);
    return () => {
      window.removeEventListener(EVENEMENT_STOCK, charger);
      window.removeEventListener("storage", charger);
    };
  }, []);

  const lignes = useMemo(() => {
    if (!aujourdhui) return [];
    return stock.map((s) => {
      const total = stockTotal(s);
      const objectif = objectifs[s.ref] ?? s.seuil_reappro;
      const hist = historique7Jours(total, mouvements, s.ref, aujourdhui);
      return {
        ref: s.ref,
        libelle: LIBELLE.get(s.ref) ?? s.ref,
        total,
        objectif,
        ecart: ecart(objectif, total),
        enCours: enCommande(commandes, s.ref),
        aCommander: aCommander(objectif, total, commandes, s.ref),
        hist,
        mouvementRecent: mouvements.some((m) => m.ref === s.ref),
      };
    });
  }, [stock, mouvements, objectifs, commandes, aujourdhui]);

  if (aujourdhui === null) return null;

  const visibles = lignes.filter((l) => {
    if (recherche && !`${l.ref} ${l.libelle}`.toLowerCase().includes(recherche.toLowerCase())) return false;
    if (filtre === "sous") return l.ecart > 0;
    if (filtre === "mouvement") return l.mouvementRecent;
    return true;
  });
  const aDemander = lignes.filter((l) => l.aCommander > 0);
  const ouvertes = commandes.filter((c) => c.lignes.some((l) => quantiteRestante(l) > 0));

  function majObjectif(ref: string, valeur: string) {
    const n = Math.max(0, Math.floor(Number(valeur)));
    if (valeur === "" || Number.isNaN(n)) return;
    ecrireObjectifs({ ...objectifs, [ref]: n });
  }

  function demander() {
    if (!aujourdhui || aDemander.length === 0) return;
    const nouvelles = creerCommande(
      commandes,
      aDemander.map((l) => ({ ref: l.ref, libelle: l.libelle, quantite: l.aCommander })),
      aujourdhui,
    );
    ecrireCommandes(nouvelles);
    const numero = nouvelles[nouvelles.length - 1]?.numero;
    setMessage({ texte: `Commande n°${numero} créée avec ${aDemander.length} ligne(s). Demande simulée : rien n'est envoyé au fournisseur.`, erreur: false });
  }

  function valider(c: Commande) {
    if (!aujourdhui) return;
    const recus: Record<string, number> = {};
    for (const l of c.lignes) {
      const brut = saisies[`${c.numero}|${l.ref}`];
      recus[l.ref] = brut === undefined ? quantiteRestante(l) : Number(brut);
    }
    const r = receptionner(commandes, c.numero, recus, aujourdhui, `rec-${Date.now()}`);
    const nouveauxMouvements = [...mouvements, ...r.mouvements];
    const recu = r.mouvements.reduce((s, m) => s + m.delta, 0);
    if (recu === 0) {
      setMessage({ texte: `Rien de reçu sur la commande n°${c.numero}.`, erreur: true });
      return;
    }
    ecrireCommandes(r.commandes);
    ecrireMouvements(nouveauxMouvements);
    ecrireStock(appliquerReceptions(stock, r.mouvements));
    setSaisies((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith(`${c.numero}|`))));
    setMessage({ texte: `Réception enregistrée sur la commande n°${c.numero} : ${recu} pièce(s) ajoutée(s) au stock.`, erreur: false });
  }

  return (
    <main style={{ padding: 16, maxWidth: 1200, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 4 }}>Gestion des stocks</h1>
      <p style={{ color: "#5b7085", marginTop: 0 }}>
        Données fictives. Fixez la quantité à avoir pour chaque matériel. Le stock baisse à chaque pièce consommée en compte rendu, et monte à la réception d&apos;une commande.
      </p>

      {message.texte && (
        <p role="status" style={{ color: message.erreur ? "crimson" : "#256b48", fontSize: 14 }}>
          {message.texte}
        </p>
      )}

      <section style={CARTE}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 10 }}>
          <strong>Demande fournisseur</strong>
          <span style={{ color: "#5b7085", fontSize: 14 }}>
            {aDemander.length === 0 ? "Aucun manque à commander." : `${aDemander.length} matériel(s) sous l'objectif.`}
          </span>
          <button type="button" style={{ ...BOUTON, marginLeft: "auto", opacity: aDemander.length === 0 ? 0.5 : 1 }} disabled={aDemander.length === 0} onClick={demander}>
            Envoyer la demande au fournisseur
          </button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <select value={filtre} onChange={(e) => setFiltre(e.target.value as typeof filtre)} style={{ padding: 6, borderRadius: 10, border: "1px solid #d6e3ec" }}>
            <option value="sous">Sous l&apos;objectif</option>
            <option value="mouvement">Avec mouvement sur 7 jours</option>
            <option value="tous">Tous les matériels</option>
          </select>
          <input
            type="search"
            placeholder="Rechercher une référence ou un libellé"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            style={{ padding: 6, borderRadius: 10, border: "1px solid #d6e3ec", minWidth: 280 }}
          />
          <span style={{ color: "#5b7085", fontSize: 13 }}>{visibles.length} matériel(s) affiché(s)</span>
        </div>
      </section>

      <section style={{ ...CARTE, padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", background: "#f3f8fb" }}>
              <th style={{ padding: 8 }}>Matériel</th>
              <th style={{ padding: 8, textAlign: "right" }}>En stock</th>
              <th style={{ padding: 8, textAlign: "right" }}>Objectif</th>
              <th style={{ padding: 8, textAlign: "right" }}>Écart</th>
              <th style={{ padding: 8, textAlign: "right" }}>En commande</th>
              <th style={{ padding: 8, textAlign: "right" }}>À commander</th>
              <th style={{ padding: 8 }}>7 derniers jours</th>
            </tr>
          </thead>
          <tbody>
            {visibles.slice(0, 200).map((l) => (
              <tr key={l.ref} style={{ borderTop: "1px solid #d6e3ec" }}>
                <td style={{ padding: 8 }}>
                  <div style={{ fontWeight: 600 }}>{l.libelle}</div>
                  <div style={{ color: "#5b7085", fontSize: 12 }}>{l.ref}</div>
                </td>
                <td style={{ padding: 8, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.total}</td>
                <td style={{ padding: 8, textAlign: "right" }}>
                  <input
                    type="number"
                    min={0}
                    defaultValue={l.objectif}
                    key={`${l.ref}-${l.objectif}`}
                    onBlur={(e) => majObjectif(l.ref, e.target.value)}
                    aria-label={`Objectif pour ${l.libelle}`}
                    style={{ width: 70, padding: 4, borderRadius: 8, border: "1px solid #d6e3ec", textAlign: "right" }}
                  />
                </td>
                <td style={{ padding: 8, textAlign: "right", fontWeight: 600, color: l.ecart > 0 ? "#b91c1c" : "#256b48" }}>
                  {l.ecart > 0 ? `-${l.ecart}` : `+${-l.ecart}`}
                </td>
                <td style={{ padding: 8, textAlign: "right", color: "#5b7085" }}>{l.enCours}</td>
                <td style={{ padding: 8, textAlign: "right", fontWeight: 600, color: l.aCommander > 0 ? "#b7791f" : "#5b7085" }}>{l.aCommander}</td>
                <td style={{ padding: 8 }}>
                  <Courbe valeurs={l.hist} />
                  <div style={{ fontSize: 11, color: "#5b7085" }}>
                    min {Math.min(...l.hist)} | max {Math.max(...l.hist)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visibles.length > 200 && (
          <p style={{ padding: 8, color: "#5b7085", fontSize: 12, margin: 0 }}>200 premiers affichés : précisez la recherche.</p>
        )}
      </section>

      <section style={CARTE}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Commandes en attente de réception ({ouvertes.length})</h2>
        {ouvertes.length === 0 && <p style={{ color: "#5b7085" }}>Aucune commande en attente.</p>}
        {ouvertes.map((c) => (
          <div key={c.numero} style={{ border: "1px solid #d6e3ec", borderRadius: 10, padding: 10, marginBottom: 10 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <strong>Commande n°{c.numero}</strong>
              <span style={{ color: "#5b7085", fontSize: 13 }}>envoyée le {c.jour}</span>
              <button type="button" style={{ ...BOUTON, marginLeft: "auto" }} onClick={() => valider(c)}>
                Valider la réception
              </button>
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 8 }}>
              <thead>
                <tr style={{ textAlign: "left", color: "#5b7085" }}>
                  <th style={{ padding: 4 }}>Matériel</th>
                  <th style={{ padding: 4, textAlign: "right" }}>Demandé</th>
                  <th style={{ padding: 4, textAlign: "right" }}>Déjà reçu</th>
                  <th style={{ padding: 4, textAlign: "right" }}>Reçu à l&apos;instant</th>
                </tr>
              </thead>
              <tbody>
                {c.lignes.map((l) => {
                  const cle = `${c.numero}|${l.ref}`;
                  const reste = quantiteRestante(l);
                  return (
                    <tr key={l.ref} style={{ borderTop: "1px solid #eef3f7" }}>
                      <td style={{ padding: 4 }}>{l.libelle}</td>
                      <td style={{ padding: 4, textAlign: "right" }}>{l.quantite_demandee}</td>
                      <td style={{ padding: 4, textAlign: "right" }}>{l.quantite_recue}</td>
                      <td style={{ padding: 4, textAlign: "right" }}>
                        <input
                          type="number"
                          min={0}
                          max={reste}
                          disabled={reste === 0}
                          value={saisies[cle] ?? String(reste)}
                          onChange={(e) => setSaisies({ ...saisies, [cle]: e.target.value })}
                          aria-label={`Quantité reçue pour ${l.libelle}`}
                          style={{ width: 70, padding: 4, borderRadius: 8, border: "1px solid #d6e3ec", textAlign: "right" }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      <section style={CARTE}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Derniers mouvements</h2>
        {mouvements.length === 0 && <p style={{ color: "#5b7085" }}>Aucun mouvement pour l&apos;instant.</p>}
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
          {mouvements.slice(-15).reverse().map((m) => (
            <li key={m.id}>
              {m.jour} | {LIBELLE.get(m.ref) ?? m.ref} | {m.delta > 0 ? `+${m.delta}` : m.delta} | {m.reference}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
