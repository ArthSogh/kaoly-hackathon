// Tests de l'agenda : dates et états. Lancer : npx --yes tsx --test tests/agenda.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ajouterJours, etatIntervention, jourLocal } from "../src/lib/agenda";

test("J+2 : une revisite demandée le 19/12 tombe le 21/12", () => {
  assert.equal(ajouterJours("2026-12-19", 2), "2026-12-21");
});

test("le passage d'année est géré", () => {
  assert.equal(ajouterJours("2026-12-30", 3), "2027-01-02");
});

test("une date locale reste au bon jour", () => {
  assert.equal(jourLocal(new Date(2026, 11, 19, 23, 30)), "2026-12-19");
});

test("états des interventions", () => {
  assert.equal(etatIntervention("terminee_facturable"), "validee");
  assert.equal(etatIntervention("a_revenir"), "a_repasser");
  assert.equal(etatIntervention("client_absent"), "a_repasser");
  assert.equal(etatIntervention("client_ferme"), "annulee");
  assert.equal(etatIntervention("autre"), "a_traiter");
});
