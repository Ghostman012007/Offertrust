import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OfferTrust",
    short_name: "OfferTrust",
    description: "A Transparent and Verified Recruitment Offer Portal with AI Fraud Detection and Blacklist Mechanism.",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#6366f1",
    orientation: "portrait-primary",
    icons: [
      {
        src: "https://i.postimg.cc/nLrDYrHW/icon.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "https://i.postimg.cc/nLrDYrHW/icon.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
