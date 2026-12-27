/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: 'var(--background)',
        foreground: 'var(--foreground)',
        muted: 'var(--muted)',
        accent: {
          DEFAULT: '#059669',
          light: '#10B981',
          secondary: '#0D9488',
        },
        'accent-secondary': '#0D9488',
        border: 'transparent',
        'paper-white': 'var(--background)',
        'sticky-yellow': 'var(--background)',
        success: '#10B981',
        warning: '#D97706',
        danger: '#DC2626',
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'sans-serif'],
        heading: ['"Plus Jakarta Sans"', 'sans-serif'],
        body: ['"DM Sans"', 'sans-serif'],
        sans: ['"DM Sans"', 'sans-serif'],
      },
      boxShadow: {
        // Core Neumorphic (Soft UI) Dual Shadows (Theme-aware via CSS vars)
        'neu-flat': 'var(--shadow-neu-flat)',
        'neu-flat-hover': 'var(--shadow-neu-flat-hover)',
        'neu-flat-sm': 'var(--shadow-neu-flat-sm)',
        'neu-pressed': 'var(--shadow-neu-pressed)',
        'neu-pressed-deep': 'var(--shadow-neu-pressed-deep)',
        'neu-pressed-sm': 'var(--shadow-neu-pressed-sm)',
        'neu-accent': 'var(--shadow-neu-accent)',

        // Seamless fallbacks for legacy class compatibility
        'hand': 'var(--shadow-neu-flat)',
        'hand-lg': 'var(--shadow-neu-flat-hover)',
        'hand-sm': 'var(--shadow-neu-flat-sm)',
        'hand-active': 'var(--shadow-neu-pressed-sm)',
      },
      borderRadius: {
        'neu-card': '32px',
        'neu-btn': '16px',
        'neu-inner': '12px',
        'wobbly': '32px',
        'wobbly-md': '16px',
      },
    },
  },
  plugins: [],
}
