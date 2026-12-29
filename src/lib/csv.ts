// CSV cells for admin exports (audit S-6, 28 Dec 2026).
// A text cell starting with = + - @ (or tab / carriage return) is run as a formula by Excel ("formula injection") –
// names from outside APIs or typed into forms could do that. Such cells get a leading apostrophe; plain numbers stay numbers.
export function csvCell(v: unknown, sep = ";"): string {
  let t = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+([.,]\d+)?$/.test(t)) t = `'${t}`;
  return t.includes(sep) || /["\n\r]/.test(t) || t.startsWith("'") ? `"${t.replace(/"/g, '""')}"` : t;
}
