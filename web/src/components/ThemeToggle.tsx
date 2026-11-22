import { useTheme } from "../theme";

const SUN = "M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M12 7a5 5 0 100 10 5 5 0 000-10z";
const MOON = "M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z";

/** Botón para pasar de modo claro a oscuro y al revés. */
export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const toDark = theme !== "dark";
  return (
    <button type="button" className="btn btn-ghost icon-button" onClick={toggleTheme}
            aria-label={toDark ? "Cambiar a modo oscuro" : "Cambiar a modo claro"}
            title={toDark ? "Modo oscuro" : "Modo claro"}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={toDark ? MOON : SUN} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
