/**
 * Profile-setup questions (the Interview). Answers are saved on the user's
 * profile: tiles → moodKeywords, palette → palette (hex), icons → lifestyle,
 * text → favoritesBrand. The stylist reads all four.
 */
export const INTERVIEW_QUESTIONS = [
  {
    id: 1,
    question: "how do you want to feel\nwhen you walk into a room?",
    type: "tiles",
    options: [
      { label: "Powerful", color: "#1C1C1C" },
      { label: "Effortless", color: "#8B8682" },
      { label: "Playful", color: "#6B3A2A" },
      { label: "Mysterious", color: "#1C1540" },
      { label: "Warm", color: "#8B5E3C" },
      { label: "Sharp", color: "#2A2218" },
    ],
  },
  {
    id: 2,
    question: "what colors live\nin your wardrobe?",
    type: "palette",
    options: [
      { label: "Black", color: "#1C1C1C" },
      { label: "Navy", color: "#1C2A3A" },
      { label: "Ivory", color: "#F5EDD6" },
      { label: "Camel", color: "#C9A84C" },
      { label: "Grey", color: "#8B8682" },
      { label: "Walnut", color: "#4A3728" },
      { label: "Sage", color: "#5A6B5A" },
      { label: "Blush", color: "#C4A09A" },
      { label: "Rust", color: "#8B3A22" },
    ],
  },
  {
    id: 3,
    question: "where does\nyour life happen?",
    type: "icons",
    options: [
      { label: "Office", icon: "briefcase" },
      { label: "Coffee Shops", icon: "coffee" },
      { label: "Campus", icon: "book-open" },
      { label: "Home", icon: "home" },
      { label: "Events", icon: "star" },
      { label: "Outdoors", icon: "wind" },
    ],
  },
  {
    id: 4,
    question: "one brand you\nwish you wore more",
    type: "text",
    brands: ["The Row", "Acne Studios", "Toteme", "Lemaire", "Zara", "Arket", "Cos", "Massimo Dutti", "Aesther Ekme"],
  },
];
