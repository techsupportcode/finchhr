import type { KeyboardTypeOptions } from 'react-native';
import type { PrivateDetails } from './api';

export type FieldKey = keyof PrivateDetails;

type FieldDef = {
  key: FieldKey;
  label: string;
  keyboard?: KeyboardTypeOptions;
  placeholder?: string;
  hint?: string;
  sensitive?: boolean; // shown masked on the details screen
  multiline?: boolean;
};

export const PROFILE_GROUPS: { title: string; fields: FieldDef[] }[] = [
  {
    title: 'Contact',
    fields: [
      { key: 'phone_e164', label: 'Phone (for sign-in codes)', keyboard: 'phone-pad', placeholder: '0803 123 4567', hint: 'Changing this changes where your sign-in codes go.' },
      { key: 'personal_email', label: 'Personal email', keyboard: 'email-address', placeholder: 'you@example.com' },
      { key: 'home_address', label: 'Home address', multiline: true },
      { key: 'state_of_origin', label: 'State of origin' },
      { key: 'date_of_birth', label: 'Date of birth', placeholder: 'YYYY-MM-DD', keyboard: 'numbers-and-punctuation' },
      { key: 'marital_status', label: 'Marital status', placeholder: 'e.g. Single, Married' },
    ],
  },
  {
    title: 'Next of kin',
    fields: [
      { key: 'next_of_kin_name', label: 'Name' },
      { key: 'next_of_kin_relationship', label: 'Relationship', placeholder: 'e.g. Spouse, Parent' },
      { key: 'next_of_kin_phone', label: 'Phone', keyboard: 'phone-pad' },
    ],
  },
  {
    title: 'Emergency contact',
    fields: [
      { key: 'emergency_contact_name', label: 'Name' },
      { key: 'emergency_contact_phone', label: 'Phone', keyboard: 'phone-pad' },
    ],
  },
  {
    title: 'Bank',
    fields: [
      { key: 'bank_name', label: 'Bank' },
      { key: 'bank_account_name', label: 'Account name' },
      { key: 'bank_account_number', label: 'Account number (NUBAN)', keyboard: 'number-pad', placeholder: '10 digits', sensitive: true },
    ],
  },
  {
    title: 'Pension and tax',
    fields: [
      { key: 'pension_pfa', label: 'Pension fund administrator' },
      { key: 'pension_rsa_pin', label: 'RSA PIN', sensitive: true },
      { key: 'tax_id', label: 'Tax ID (TIN)', sensitive: true },
      { key: 'nhf_number', label: 'NHF number', sensitive: true },
    ],
  },
];

// Readable names for summaries, e.g. "Next of kin phone" rather than "Phone".
export const FIELD_LABELS: Record<string, string> = Object.fromEntries(
  PROFILE_GROUPS.flatMap((g) =>
    g.fields.map((f) => [f.key, ['Name', 'Phone', 'Relationship'].includes(f.label) ? `${g.title} ${f.label.toLowerCase()}` : f.label]),
  ),
);

export function mask(value: string): string {
  return value.length <= 4 ? '••••' : `•••• ${value.slice(-4)}`;
}
