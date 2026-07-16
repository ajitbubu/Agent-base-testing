import type { Config } from "tailwindcss";

/**
 * DataSafeguard — Tailwind theme extension.
 * Pairs with app/globals.css. Content paths target the Next.js app router.
 */
const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx,js,jsx}",
    "./components/**/*.{ts,tsx,js,jsx}",
    "./lib/**/*.{ts,tsx,js,jsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        brand: {
          50: "hsl(var(--brand-blue-50))",
          100: "hsl(var(--brand-blue-100))",
          200: "hsl(var(--brand-blue-200))",
          300: "hsl(var(--brand-blue-300))",
          400: "hsl(var(--brand-blue-400))",
          500: "hsl(var(--brand-blue-500))",
          600: "hsl(var(--brand-blue-600))",
          700: "hsl(var(--brand-blue-700))",
          800: "hsl(var(--brand-blue-800))",
          900: "hsl(var(--brand-blue-900))",
        },
        navy: {
          500: "hsl(var(--navy-500))",
          600: "hsl(var(--navy-600))",
          700: "hsl(var(--navy-700))",
          800: "hsl(var(--navy-800))",
          900: "hsl(var(--navy-900))",
          950: "hsl(var(--navy-950))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xl: "calc(var(--radius) + 4px)",
      },
      fontFamily: {
        sans: ["Inter", "sans-serif"],
        display: ["Hanken Grotesk", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      fontSize: {
        xs: ["var(--type-size-xs)", { lineHeight: "var(--type-line-height-xs)" }],
        sm: ["var(--type-size-sm)", { lineHeight: "var(--type-line-height-sm)" }],
        base: ["var(--type-size-md)", { lineHeight: "var(--type-line-height-md)" }],
        lg: ["var(--type-size-lg)", { lineHeight: "var(--type-line-height-lg)" }],
        xl: ["var(--type-size-xl)", { lineHeight: "var(--type-line-height-xl)" }],
        "2xl": ["var(--type-size-2xl)", { lineHeight: "var(--type-line-height-2xl)" }],
        "3xl": ["var(--type-size-3xl)", { lineHeight: "var(--type-line-height-2xl)" }],
        "4xl": ["var(--type-size-4xl)", { lineHeight: "var(--type-line-height-2xl)" }],
      },
      fontWeight: {
        regular: "400",
        medium: "500",
        semibold: "600",
        bold: "700",
      },
      boxShadow: {
        xs: "0 1px 2px rgba(9,35,57,0.06)",
        sm: "0 1px 4px rgba(9,35,57,0.08)",
        md: "0 4px 12px rgba(9,35,57,0.10)",
        lg: "0 8px 24px rgba(9,35,57,0.12)",
        xl: "0 16px 40px rgba(9,35,57,0.16)",
        focus: "0 0 0 3px rgba(26,119,242,0.20)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
