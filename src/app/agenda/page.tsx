// L'agenda est fusionné dans le planning des techniciens (/technicien) : revisites et interventions à repasser.
import { redirect } from "next/navigation";

export default function Agenda() {
  redirect("/technicien");
}
