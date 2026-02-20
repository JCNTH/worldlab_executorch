import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Notion/Cursor minimal — warm cream palette (mirrors isaacgym)
        omni: {
          bg: "#fffffa",
          surface: "#f6f5ea",
          elevated: "#f0efe4",
          hover: "#eae9de",
          border: "#e0dfd4",
          "border-light": "#e8e7dc",
          text: "#1a1a10",
          "text-secondary": "#4a4a36",
          "text-muted": "#7a7a74",
          accent: "#3e5238",
          "accent-bright": "#4d6646",
        },
      },
    },
  },
  plugins: [],
};

export default config;
