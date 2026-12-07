import type { PrivateDetails } from "./api";

export type PrivateKey = keyof PrivateDetails;

export const PRIVATE_FIELDS: { key: PrivateKey; label: string; group: string; sensitive?: boolean; kind?: "phone" | "date" }[] = [
  { key: "phone_e164", label: "Mobile (sign-in)", group: "Contact", kind: "phone" },
  { key: "personal_email", label: "Personal email", group: "Contact" },
  { key: "home_address", label: "Home address", group: "Contact" },
  { key: "state_of_origin", label: "State of origin", group: "Contact" },
  { key: "date_of_birth", label: "Date of birth", group: "Contact", kind: "date" },
  { key: "marital_status", label: "Marital status", group: "Contact" },
  { key: "next_of_kin_name", label: "Next of kin", group: "Next of kin" },
  { key: "next_of_kin_relationship", label: "Next of kin relationship", group: "Next of kin" },
  { key: "next_of_kin_phone", label: "Next of kin phone", group: "Next of kin", kind: "phone" },
  { key: "emergency_contact_name", label: "Emergency contact", group: "Emergency" },
  { key: "emergency_contact_phone", label: "Emergency phone", group: "Emergency", kind: "phone" },
  { key: "bank_name", label: "Bank", group: "Bank" },
  { key: "bank_account_name", label: "Account name", group: "Bank" },
  { key: "bank_account_number", label: "Account number", group: "Bank", sensitive: true },
  { key: "pension_pfa", label: "Pension administrator", group: "Pension and tax" },
  { key: "pension_rsa_pin", label: "RSA PIN", group: "Pension and tax", sensitive: true },
  { key: "tax_id", label: "Tax ID (TIN)", group: "Pension and tax", sensitive: true },
  { key: "nhf_number", label: "NHF number", group: "Pension and tax", sensitive: true },
];

export const FIELD = Object.fromEntries(PRIVATE_FIELDS.map((f) => [f.key, f])) as Record<PrivateKey, (typeof PRIVATE_FIELDS)[number]>;
export const fieldLabel = (key: string) => FIELD[key as PrivateKey]?.label ?? key.replace(/_/g, " ");
export const BANK_KEYS = new Set<string>(["bank_name", "bank_account_name", "bank_account_number"]);
