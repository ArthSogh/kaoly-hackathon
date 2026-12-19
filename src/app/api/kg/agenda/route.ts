// Real agendas for the back-office demo: the planned visits (1-5 Dec 2026) of a few Brévane technicians,
// read from the knowledge graph. Same block shape as the static agendas of /demo/bo.
import { getNode, plannedVisits } from "@/lib/kg";

// A short list keeps the selector readable: Paris and Lyon, each with a visit that waits for a part.
const TECHNICIANS = ["E098", "E106", "E073", "E048", "E078", "E065", "E050"];
const KIND: Record<string, string> = { revisite: "Revisite", preventive: "Préventive", depannage: "Dépannage" };

export async function GET() {
  try {
    const agendas = TECHNICIANS.flatMap((matricule) => {
      const person = getNode(matricule);
      if (!person) return [];
      const blocs: [number, string, string, number][] = [];
      const notes: Record<string, string> = {};
      const attente: string[] = [];
      for (const { visit, links } of plannedVisits({ employee: matricule }).visits) {
        const [y, m, d] = String(visit.date).split("-").map(Number);
        const jour = (new Date(y, m - 1, d).getDay() + 6) % 7; // 0 = Monday
        const [debut, fin] = String(visit.props.slot ?? "08:00-10:00").split("-");
        const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
        const of = (rel: string) => links.find((l) => l.rel === rel);
        const client = of("for_client");
        const machine = of("on_equipment");
        const piece = of("waits_for");
        blocs.push([jour, debut, `${KIND[String(visit.props.kind)] ?? "Visite"} : ${client?.label ?? "client"}`, minutes(fin) - minutes(debut)]);
        const cle = `${jour}|${debut}`;
        if (visit.props.status === "en_attente_piece") attente.push(cle);
        notes[cle] = [
          `Visite ${visit.id}, priorité ${visit.props.priority ?? "?"}`,
          client && `Client : ${client.label} (${client.id})`,
          machine && `Machine : ${machine.label} (${machine.id})`,
          piece && `Pièce attendue : ${piece.label} (${piece.id})`,
          visit.props.dispatch_note && `Note du dispatch : ${visit.props.dispatch_note}`,
        ]
          .filter(Boolean)
          .join("\n");
      }
      return [{ nom: person.label, matricule, site: person.site, blocs, notes, attente }];
    });
    return Response.json({ semaine: "2026-12-01", agendas });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}
