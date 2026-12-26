// Interrupteur général : le projet est terminé, plus aucun appel ne part vers un service payant ou à quota
// (Gemini, Mistral, Anthropic, Redis Upstash, script Google d'envoi). Mettre false pour tout rallumer,
// après avoir recréé les clés. Tant qu'il vaut true, aucune clé n'est lue, même si elle existe encore.
export const SERVICES_EXTERNES_COUPES = true;

export const MESSAGE_COUPE = "Projet terminé : les services d'IA et d'envoi sont désactivés.";
