// Marque Brévane 2.0 : un flocon (le froid) dont les branches se rejoignent au centre (tout est relié).
export default function Logo({ taille = 32 }: { taille?: number }) {
  return (
    <svg width={taille} height={taille} viewBox="0 0 32 32" role="img" aria-label="Brévane 2.0" style={{ flex: "none" }}>
      <rect width="32" height="32" rx="9" fill="#146aff" />
      <g stroke="#fff" strokeWidth="2.2" strokeLinecap="round">
        <path d="M16 6.5v19M7.8 11.25l16.4 9.5M24.2 11.25l-16.4 9.5" />
      </g>
      <g fill="#fff">
        <circle cx="16" cy="6.5" r="2.1" />
        <circle cx="16" cy="25.5" r="2.1" />
        <circle cx="7.8" cy="11.25" r="2.1" />
        <circle cx="24.2" cy="20.75" r="2.1" />
        <circle cx="24.2" cy="11.25" r="2.1" />
        <circle cx="7.8" cy="20.75" r="2.1" />
      </g>
      <circle cx="16" cy="16" r="3.4" fill="#ffb869" stroke="#146aff" strokeWidth="1.2" />
    </svg>
  );
}
