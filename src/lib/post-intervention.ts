// Post-intervention : valide la sortie de l'IA, puis applique les règles en code
// (facturation, stock, garantie, liste de commande). Rien n'est envoyé à l'extérieur.
import { devis, type Formule, type PieceUtilisee, type Region, type Statut, type Devis } from "./pricing";
import { numeroFacture } from "./invoice-template";

export const STATUTS: Statut[] = [
  "terminee_facturable",
  "a_revenir",
  "client_absent",
  "client_ferme",
  "autre",
];

export type Feedback = {
  statut: Statut;
  duree_minutes: number;
  pieces: { ref: string; quantite: number }[];
  pieces_manquantes: string[]; // libellés dictés, sans référence
  notes: string;
};

export type Catalogue = { ref: string; libelle: string; marque: string; prix_vente_ht: number }[];
export type Stock = { ref: string; stock_gennevilliers: number; stock_venissieux: number; seuil_reappro: number }[];
export type Client = {
  client_ref: string;
  raison_sociale: string;
  ville: string;
  adresse: string;
  contrat: { contrat_id: string; formule: Formule; statut: string } | null;
  equipements: { equipement_id: string; type: string; marque: string; date_mise_en_service: string; contrat_id?: string | null }[];
};

// Valide ce que l'IA a renvoyé. Retourne une erreur lisible plutôt que de deviner.
export function valider(entree: unknown): { ok: true; value: Feedback } | { ok: false; erreur: string } {
  if (!entree || typeof entree !== "object") return { ok: false, erreur: "Réponse vide." };
  const e = entree as Record<string, unknown>;
  if (!STATUTS.includes(e.statut as Statut)) return { ok: false, erreur: `Statut inconnu : ${String(e.statut)}` };
  const duree = Number(e.duree_minutes);
  if (!Number.isFinite(duree) || duree < 0 || duree > 24 * 60) return { ok: false, erreur: "Durée invalide." };
  if (!Array.isArray(e.pieces)) return { ok: false, erreur: "Liste de pièces invalide." };
  const pieces = e.pieces.map((p: { ref?: unknown; quantite?: unknown }) => ({
    ref: String(p.ref ?? ""),
    quantite: Math.max(1, Math.floor(Number(p.quantite) || 1)),
  }));
  const manquantes = Array.isArray(e.pieces_manquantes) ? e.pieces_manquantes.map(String) : [];
  return {
    ok: true,
    value: {
      statut: e.statut as Statut,
      duree_minutes: Math.round(duree),
      pieces,
      pieces_manquantes: manquantes,
      notes: String(e.notes ?? "").slice(0, 1000),
    },
  };
}

// Décrémente le stock du site concerné. Retourne les changements, sans modifier l'entrée.
export function consommer(stock: Stock, region: Region, pieces: { ref: string; quantite: number }[]) {
  const cle = region === "Lyon" ? "stock_venissieux" : "stock_gennevilliers";
  const nouveau = stock.map((s) => ({ ...s }));
  const changements: { ref: string; avant: number; apres: number; sous_seuil: boolean }[] = [];
  for (const p of pieces) {
    const s = nouveau.find((x) => x.ref === p.ref);
    if (!s) continue;
    const avant = s[cle];
    s[cle] = Math.max(0, avant - p.quantite);
    changements.push({ ref: p.ref, avant, apres: s[cle], sous_seuil: s[cle] < s.seuil_reappro });
  }
  return { stockApres: nouveau, changements };
}

// Liste de commande proposée à l'acheteur. Jamais passée automatiquement.
export function listeCommande(changements: ReturnType<typeof consommer>["changements"], feedback: Feedback, catalogue: Catalogue) {
  const lignes = changements
    .filter((c) => c.sous_seuil)
    .map((c) => {
      const piece = catalogue.find((x) => x.ref === c.ref);
      return {
        ref: c.ref,
        libelle: piece?.libelle ?? c.ref,
        quantite_suggeree: 1,
        raison: "Stock sous le seuil de réapprovisionnement après cette intervention.",
      };
    });
  for (const libelle of feedback.pieces_manquantes) {
    lignes.push({ ref: "", libelle, quantite_suggeree: 1, raison: "Pièce dictée par le technicien, sans référence : à identifier." });
  }
  return lignes;
}

// Brouillon de réclamation constructeur. Une seule question : la pièce est-elle sous garantie ?
export function reclamationGarantie(feedback: Feedback, client: Client, catalogue: Catalogue, dateIntervention: Date) {
  const GARANTIE_MOIS: Record<string, number> = { Polarys: 24, Glacéo: 24, Vulcane: 24 };
  const candidats: { ref: string; libelle: string; marque: string; equipement_id: string; delai_mois: number }[] = [];
  for (const p of feedback.pieces) {
    const piece = catalogue.find((x) => x.ref === p.ref);
    if (!piece) continue;
    const eq = client.equipements.find((e) => e.marque === piece.marque);
    if (!eq) continue;
    const mois = GARANTIE_MOIS[piece.marque] ?? 12;
    const mise = new Date(eq.date_mise_en_service);
    const age = (dateIntervention.getTime() - mise.getTime()) / (1000 * 60 * 60 * 24 * 30.44);
    if (age >= 0 && age <= mois) {
      candidats.push({ ref: piece.ref, libelle: piece.libelle, marque: piece.marque, equipement_id: eq.equipement_id, delai_mois: mois });
    }
  }
  if (candidats.length === 0) return null;
  return {
    statut: "brouillon, à déposer par l'acheteur",
    echeance: "dans les 60 jours suivant le remplacement",
    pieces: candidats,
    verification: "Date de mise en service vérifiée à partir du parc. À confirmer avant envoi.",
  };
}

export type ControleSurete = { libelle: string; ok: boolean; detail: string };
export type Surete = { score: number; controles: ControleSurete[] };

// Taux de sûreté : part des contrôles déterministes passés. Aide le relecteur, ne remplace pas sa décision.
export function sureteFacture(feedback: Feedback, contratRaison: string, horsDelai: boolean): Surete {
  // Seules les références inconnues du catalogue sont une erreur. Une pièce à commander est un cas normal.
  const inconnues = feedback.pieces_manquantes.filter((x) => x.startsWith("Référence inconnue"));
  // La durée ne sert à facturer qu'un travail effectué ou une reprise : pas de contrôle pour une absence ou un site fermé.
  const dureeFacturable = feedback.statut === "terminee_facturable" || feedback.statut === "a_revenir";
  const controles: ControleSurete[] = [
    {
      libelle: "Toutes les pièces reconnues au catalogue",
      ok: inconnues.length === 0,
      detail: inconnues.length ? `Non reconnues : ${inconnues.join(", ")}` : "Toutes les références trouvées.",
    },
    {
      libelle: "Quantités plausibles",
      ok: feedback.pieces.every((p) => p.quantite >= 1 && p.quantite <= 5),
      detail: "Entre 1 et 5 unités par pièce.",
    },
    ...(dureeFacturable
      ? [
          {
            libelle: "Durée plausible",
            ok: feedback.duree_minutes >= 15 && feedback.duree_minutes <= 480,
            detail: `${feedback.duree_minutes} min sur site (entre 15 min et 8 h).`,
          },
        ]
      : []),
    {
      libelle: "Contrat sans ambiguïté",
      ok: !contratRaison.includes("autre contrat"),
      detail: contratRaison,
    },
    {
      libelle: "Dans le délai de facturation",
      ok: !horsDelai,
      detail: horsDelai ? "Plus de six semaines après l'intervention." : "Moins de six semaines après l'intervention.",
    },
  ];
  const ok = controles.filter((c) => c.ok).length;
  return { score: Math.round((ok / controles.length) * 100), controles };
}

export type ResultatPostIntervention = {
  feedback: Feedback;
  devis: Devis;
  surete: Surete;
  facture: { numero: string; date_facture: string; client: string; lignes: Devis["lignes"]; total_ht: number; total_ttc: number; statut: string } | null;
  stock: { changements: ReturnType<typeof consommer>["changements"]; stockApres: Stock };
  listeCommande: ReturnType<typeof listeCommande>;
  garantie: ReturnType<typeof reclamationGarantie>;
  suite: string;
};

export type OptionsFacturation = {
  visiteDeRetour?: boolean; // revisite déjà planifiée, saisie par le planificateur
  samediOuAstreinte?: boolean;
  equipementId?: string; // équipement intervenu : le contrat ne le couvre pas forcément
  dateIntervention?: Date; // défaut : date de l'envoi du compte rendu
};

// Le contrat ne s'applique que s'il est actif et couvre l'équipement intervenu.
export function contratApplicable(client: Client, equipementId?: string): { formule: Formule | null; raison: string } {
  const c = client.contrat;
  if (!c) return { formule: null, raison: "Pas de contrat : tarif hors contrat." };
  if (c.statut !== "actif") return { formule: null, raison: `Contrat ${c.statut} : tarif hors contrat.` };
  if (equipementId) {
    const eq = client.equipements.find((e) => e.equipement_id === equipementId);
    if (eq && eq.contrat_id && eq.contrat_id !== c.contrat_id) {
      return { formule: null, raison: `Équipement rattaché à un autre contrat (${eq.contrat_id}) : tarif hors contrat.` };
    }
  }
  return { formule: c.formule, raison: `Contrat ${c.formule} actif (${c.contrat_id}).` };
}

const SIX_SEMAINES_MS = 42 * 24 * 60 * 60 * 1000;

export function traiter(
  args: {
    feedback: Feedback;
    client: Client;
    region: Region;
    catalogue: Catalogue;
    stock: Stock;
    date: Date;
  } & OptionsFacturation,
): ResultatPostIntervention & { contrat_applique: string; hors_delai: boolean } {
  const { feedback, client, region, catalogue, stock, date } = args;
  const dateIntervention = args.dateIntervention ?? date;
  const contrat = contratApplicable(client, args.equipementId);
  const horsDelai = date.getTime() - dateIntervention.getTime() > SIX_SEMAINES_MS;

  const piecesFacturees: PieceUtilisee[] = feedback.pieces
    .map((p) => {
      const c = catalogue.find((x) => x.ref === p.ref);
      return c ? { ref: c.ref, libelle: c.libelle, quantite: p.quantite, prix_vente_ht: c.prix_vente_ht } : null;
    })
    .filter((x): x is PieceUtilisee => x !== null);

  const absent = feedback.statut === "client_absent";
  const d = devis({
    region,
    formule: contrat.formule,
    minutesSurSite: feedback.duree_minutes,
    pieces: piecesFacturees,
    visiteDeRetour: args.visiteDeRetour === true,
    clientAbsent: absent,
    samediOuAstreinte: args.samediOuAstreinte === true,
    siteFerme: feedback.statut === "client_ferme",
  });

  // Une intervention non facturée six semaines après l'appel ne se facture plus jamais (règle de Brévane).
  const facturable = (feedback.statut === "terminee_facturable" || absent) && !horsDelai;
  const facture = facturable
    ? {
        // Un seul numéro, celui qui est imprimé sur la facture. Date = jour de l'intervention.
        numero: numeroFacture(dateIntervention, client.client_ref),
        date_facture: dateIntervention.toISOString(),
        client: `${client.raison_sociale}, ${client.adresse}`,
        lignes: d.lignes,
        total_ht: d.total_ht,
        total_ttc: d.total_ttc,
        statut: "brouillon, non envoyé",
      }
    : null;

  const { stockApres, changements } = consommer(stock, region, feedback.pieces);

  let suite = {
    terminee_facturable: "Facture préparée. Aucune revisite.",
    a_revenir: "Revisite à planifier. Pas de facture avant la visite suivante.",
    client_absent: "Déplacement facturé uniquement si le client est hors contrat.",
    client_ferme: "Site fermé : à trancher avec le client avant de facturer.",
    autre: "Cas à traiter par un humain.",
  }[feedback.statut];
  if (horsDelai && (feedback.statut === "terminee_facturable" || absent)) {
    suite = "Plus de six semaines après l'intervention : non facturable selon les règles de Brévane.";
  }

  return {
    feedback,
    devis: d,
    surete: sureteFacture(feedback, contrat.raison, horsDelai),
    facture,
    stock: { changements, stockApres },
    listeCommande: listeCommande(changements, feedback, catalogue),
    garantie: reclamationGarantie(feedback, client, catalogue, date),
    suite,
    contrat_applique: contrat.raison,
    hors_delai: horsDelai,
  };
}
