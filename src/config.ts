/**
 * Shop-wide settings that rarely change. Values left empty are hidden on
 * the site (no dead links).
 */
export const SITE = {
  name: "Noctaris",
  supportEmail: "", // e.g. "support@noctaris.lu"
  social: {
    instagram: "",
    youtube: "",
    tiktok: "",
    discord: "",
  },
};

/**
 * Names (slugs) of the Supabase Edge Functions as shown in Supabase → Edge Functions → URL.
 * Supabase sometimes gives a random slug (e.g. "smooth-responder") – put the real one here.
 */
export const FUNCTIONS = {
  checkout: "smooth-responder",
  restockMail: "send-restock",
};
