// Animation du back-office : une petite fiche apparaît sur le panneau de droite, puis glisse vers sa place
// dans l'agenda, qui clignote à l'arrivée.
const attendre = (ms: number) => new Promise((fini) => setTimeout(fini, ms));

export async function envolerFiche(p: {
  depart: Element;
  cible: HTMLElement;
  surtitre: string;
  titre: string;
  lignes: string[];
  couleur: string;
  masquerCible?: boolean; // nouvelle intervention : elle n'apparaît qu'à l'arrivée de la fiche
}): Promise<void> {
  const calme = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (p.masquerCible) p.cible.style.opacity = "0";

  const fiche = document.createElement("div");
  fiche.setAttribute("role", "status");
  const zone = p.depart.getBoundingClientRect();
  const largeur = Math.min(zone.width - 24, 340);
  Object.assign(fiche.style, {
    position: "fixed",
    left: `${zone.left + 12}px`,
    top: `${Math.max(76, zone.top + 44)}px`,
    width: `${largeur}px`,
    boxSizing: "border-box",
    zIndex: "80",
    padding: "12px 14px",
    background: "#fff",
    color: "#1e2939",
    border: `2px solid ${p.couleur}`,
    borderRadius: "14px",
    boxShadow: "0 24px 48px -16px rgba(30,41,57,0.45)",
    fontSize: "12px",
    lineHeight: "1.45",
    overflow: "hidden",
    transformOrigin: "top left",
    pointerEvents: "none",
  });
  const ajouter = (texte: string, style: Partial<CSSStyleDeclaration>) => {
    const ligne = document.createElement("div");
    ligne.textContent = texte;
    Object.assign(ligne.style, style);
    fiche.appendChild(ligne);
  };
  ajouter(p.surtitre, { color: p.couleur, fontWeight: "700", fontSize: "11px", textTransform: "uppercase" });
  ajouter(p.titre, { fontWeight: "600", fontSize: "14px", margin: "2px 0 6px" });
  p.lignes.slice(0, 6).forEach((l) => ajouter(l, {}));
  document.body.appendChild(fiche);

  try {
    await fiche.animate([{ opacity: 0, transform: "translateX(60px) scale(0.9)" }, { opacity: 1, transform: "none" }], { duration: 400, easing: "cubic-bezier(.2,.9,.3,1.2)" }).finished;
    await attendre(1900);
    if (!calme) {
      const de = fiche.getBoundingClientRect();
      const vers = p.cible.getBoundingClientRect();
      await fiche.animate(
        [
          { transform: "none", opacity: 1 },
          { transform: `translate(${vers.left - de.left}px, ${vers.top - de.top}px) scale(${vers.width / de.width}, ${vers.height / de.height})`, opacity: 0.5 },
        ],
        { duration: 900, easing: "cubic-bezier(.6,0,.3,1)", fill: "forwards" },
      ).finished;
    }
  } finally {
    fiche.remove();
    p.cible.style.opacity = "";
  }
  p.cible.animate([{ boxShadow: `0 0 0 0 ${p.couleur}` }, { boxShadow: "0 0 0 10px rgba(20,106,255,0)" }], { duration: 700, iterations: 3 });
  await attendre(600);
}
