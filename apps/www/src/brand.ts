export const BRAND_KIT_PATH = "/brand/";
export const WORDMARK_SVG_PATH = "/brand/kit/alma-wordmark.svg";

export const BRAND_LOGOS = [
  {
    name: "Logo",
    file: "/brand/kit/alma-logo.png",
    preview: "/brand/kit/alma-logo-preview.webp",
    format: "PNG · 1712 × 576",
  },
  {
    name: "Wordmark",
    file: WORDMARK_SVG_PATH,
    preview: WORDMARK_SVG_PATH,
    format: "SVG",
  },
  {
    name: "App icon",
    file: "/brand/kit/alma-icon.png",
    preview: "/brand/kit/alma-icon-preview.webp",
    format: "PNG · 1024 × 1024",
  },
  {
    name: "Star",
    file: "/brand/kit/alma-mascot.png",
    preview: "/brand/kit/alma-mascot-preview.webp",
    format: "PNG · 700 × 700",
  },
] as const;

export const BRAND_COLORS = [
  { name: "Navy", hex: "#021F4D" },
  { name: "Black", hex: "#141414" },
  { name: "White", hex: "#FFFFFF" },
] as const;
