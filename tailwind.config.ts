import type { Config } from "tailwindcss";

const c = (n: string) => `hsl(var(--${n}) / <alpha-value>)`;

export default {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: c("bg"),
        card: c("card"),
        border: c("border"),
        fg: c("fg"),
        muted: c("muted"),
        accent: c("accent"),
        accentFg: c("accent-fg"),
        success: c("success"),
        warning: c("warning"),
        danger: c("danger"),
        ring: c("ring"),
        surface2: c("surface-2"),
      },
      borderRadius: { lg: "var(--radius)", xl: "calc(var(--radius) + 4px)" },
      fontFamily: { sans: ["var(--font-inter)", "Inter", "ui-sans-serif", "system-ui", "sans-serif"] },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "slide-up": { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        "slide-right": { from: { transform: "translateX(-100%)" }, to: { transform: "none" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
      },
      animation: {
        "fade-in": "fade-in 150ms ease-out",
        "slide-up": "slide-up 180ms ease-out",
        "slide-right": "slide-right 200ms ease-out",
      },
    },
  },
  plugins: [],
} satisfies Config;

