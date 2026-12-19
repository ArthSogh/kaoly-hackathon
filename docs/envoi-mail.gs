// Envoi réel des factures de la démo, depuis votre Gmail et uniquement vers vous-même.
// 1. https://script.google.com/create : remplacer le contenu par ce fichier, puis enregistrer.
// 2. Déployer > Nouveau déploiement > Application Web. Exécuter en tant que : moi. Accès : tout le monde.
// 3. Autoriser, puis copier l'URL qui finit par /exec.
// 4. Dans le back-office : « Configurer l'envoi des mails », coller l'URL.
// L'URL est à garder pour vous. Pour couper l'envoi : Déployer > Gérer les déploiements > Archiver.
function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  var moi = Session.getEffectiveUser().getEmail(); // destinataire imposé : jamais un tiers
  var pdf = Utilities.newBlob(String(d.html), "text/html", "facture.html")
    .getAs("application/pdf")
    .setName("Facture-" + String(d.numero).replace(/[^A-Za-z0-9-]/g, "") + ".pdf");
  GmailApp.sendEmail(moi, "[Démo] " + String(d.objet), "Destinataire prévu : " + d.destinataire + "\n\n" + d.corps, {
    attachments: [pdf],
    name: "Brévane Froid & Cuisine (démo)",
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
