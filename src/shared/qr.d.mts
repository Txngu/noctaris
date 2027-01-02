export type QR = { version: number; size: number; ecl: "L" | "M" | "Q" | "H"; mask: number; modules: boolean[][] };
export function encodeQR(text: string, ecl?: "L" | "M" | "Q" | "H", opts?: { minVersion?: number; mask?: number }): QR;
export function qrSvgPath(qr: QR, quiet?: number): string;
export function qrSvg(qr: QR, quiet?: number, px?: number): string;
