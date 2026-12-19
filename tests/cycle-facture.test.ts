// Tests du statut de facture affiché dans la gestion. Lancer : npx --yes tsx --test tests/cycle-facture.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { libelleCycle, type Intervention } from "../src/lib/boite";

const base = (extra: Partial<Intervention>) => extra as unknown as Intervention;

test("avant envoi : à valider", () => {
  assert.equal(libelleCycle(base({ envoi: null, cycle: null })), "À valider");
});

test("après envoi : envoyée", () => {
  assert.equal(libelleCycle(base({ envoi: { date: "2026-12-19T10:00:00Z" }, cycle: { etat: "envoyee", nb_relances: 0, maj: "2026-12-19T10:00:00Z" } })), "Envoyée");
});

test("relances numérotées", () => {
  assert.equal(libelleCycle(base({ envoi: { date: "x" }, cycle: { etat: "relance", nb_relances: 2, maj: "x" } })), "Relance 2 envoyée");
});

test("payée", () => {
  assert.equal(libelleCycle(base({ envoi: { date: "x" }, cycle: { etat: "payee", nb_relances: 1, maj: "x" } })), "Payée");
});
