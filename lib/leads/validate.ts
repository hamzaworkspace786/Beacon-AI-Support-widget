import { z } from "zod";
import { LEAD_EMAIL_MAX, LEAD_NAME_MAX, LEAD_QUESTION_MAX } from "../constants";

// What a visitor sends when they leave their email, and how a list of leads
// becomes a spreadsheet file. Pure code, safe to test on its own.

// A simple, forgiving check: something@something.something, no spaces. A mailbox
// can only be proven real by sending to it, so this just catches typos.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value: string): boolean {
  return value.length <= LEAD_EMAIL_MAX && EMAIL.test(value);
}

export const leadSchema = z.strictObject({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Enter your email address.")
    .max(LEAD_EMAIL_MAX, "That email address is too long.")
    .refine(isValidEmail, "That doesn't look like an email address."),
  name: z
    .string()
    .trim()
    .max(LEAD_NAME_MAX, `Use ${LEAD_NAME_MAX} characters or fewer for your name.`)
    .optional(),
  // What the visitor had asked, so the owner knows what to reply about.
  question: z
    .string()
    .trim()
    .max(LEAD_QUESTION_MAX, "That question is too long.")
    .optional(),
  // A field real people never see. Programs that fill in every field give themselves
  // away by filling this one too.
  website: z.string().optional(),
});

export type LeadInput = z.infer<typeof leadSchema>;

/**
 * One cell of a CSV file. Quotes are doubled and the cell is wrapped in quotes.
 * A cell that starts with = + - or @ is made harmless by a leading apostrophe,
 * because spreadsheet programs run those as formulas, and a visitor chooses what
 * goes in these cells.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** A CSV file (with a header row) for a list of leads. */
export function leadsToCsv(
  leads: { createdAt: string; email: string; name: string; question: string }[],
): string {
  const rows = [
    ["Date", "Email", "Name", "Question"].map(csvCell).join(","),
    ...leads.map((lead) =>
      [lead.createdAt, lead.email, lead.name, lead.question].map(csvCell).join(","),
    ),
  ];
  // The byte-order mark makes Excel read the file as UTF-8, so names stay readable.
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}
