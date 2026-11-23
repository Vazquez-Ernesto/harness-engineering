/** Marca de QAdvanced: el tilde de una prueba aprobada. Decorativa: el nombre va al lado como texto. */
export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true" focusable="false" className="brand-mark">
      <rect x="1" y="1" width="20" height="20" rx="6" fill="var(--mark)" />
      <path d="M6 11.5l3.2 3.2L16 7.8" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
