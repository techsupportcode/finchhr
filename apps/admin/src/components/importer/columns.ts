/** Template columns, in order. key = what hr_import_employees expects. */
export const COLUMNS: { key: string; title: string; example: string; aliases?: string[] }[] = [
  { key: "staff_id", title: "Staff ID", example: "FGT0123", aliases: ["staffid", "employee id", "employee no", "employee number", "id"] },
  { key: "first_name", title: "First name", example: "Adaeze", aliases: ["firstname", "given name"] },
  { key: "last_name", title: "Last name", example: "Okafor", aliases: ["lastname", "surname", "family name"] },
  { key: "other_names", title: "Other names", example: "", aliases: ["middle name", "middlename", "other name"] },
  { key: "preferred_name", title: "Preferred name", example: "Ada", aliases: ["nickname", "known as"] },
  { key: "gender", title: "Gender", example: "Female", aliases: ["sex"] },
  { key: "job_title", title: "Job title", example: "Ticketing officer", aliases: ["title", "position", "role", "designation"] },
  { key: "company", title: "Company", example: "FGT", aliases: ["company code", "subsidiary", "entity", "business"] },
  { key: "department", title: "Department", example: "Ticketing", aliases: ["dept", "unit"] },
  { key: "grade", title: "Grade", example: "G3", aliases: ["level", "grade level"] },
  { key: "building", title: "Building", example: "AVH", aliases: ["office", "location", "branch", "building code"] },
  { key: "line_manager", title: "Line manager Staff ID", example: "FGT0042", aliases: ["line manager", "manager", "manager staff id", "supervisor", "reports to"] },
  { key: "employment_type", title: "Employment type", example: "Full-time", aliases: ["type", "contract type"] },
  { key: "work_mode", title: "Work mode", example: "In office", aliases: ["mode", "work arrangement"] },
  { key: "date_joined", title: "Date joined", example: "2024-03-01", aliases: ["start date", "join date", "employment date", "date of employment", "resumption date"] },
  { key: "work_email", title: "Work email", example: "ada.okafor@finchglowholdings.com", aliases: ["email", "official email", "company email"] },
  { key: "work_phone", title: "Work phone", example: "", aliases: ["office phone", "extension"] },
  { key: "mobile", title: "Mobile", example: "08031234567", aliases: ["phone", "phone number", "mobile number", "personal phone", "gsm", "phone_e164"] },
  { key: "personal_email", title: "Personal email", example: "", aliases: ["private email"] },
  { key: "date_of_birth", title: "Date of birth", example: "1994-06-21", aliases: ["dob", "birth date", "birthday"] },
  { key: "marital_status", title: "Marital status", example: "Single", aliases: [] },
  { key: "home_address", title: "Home address", example: "", aliases: ["address", "residential address"] },
  { key: "state_of_origin", title: "State of origin", example: "Enugu", aliases: ["state"] },
  { key: "next_of_kin_name", title: "Next of kin", example: "", aliases: ["next of kin name", "nok", "nok name"] },
  { key: "next_of_kin_phone", title: "Next of kin phone", example: "", aliases: ["nok phone"] },
  { key: "next_of_kin_relationship", title: "Next of kin relationship", example: "", aliases: ["nok relationship", "relationship"] },
  { key: "emergency_contact_name", title: "Emergency contact", example: "", aliases: ["emergency contact name"] },
  { key: "emergency_contact_phone", title: "Emergency contact phone", example: "", aliases: ["emergency phone"] },
  { key: "bank_name", title: "Bank", example: "GTBank", aliases: ["bank name"] },
  { key: "bank_account_name", title: "Account name", example: "Adaeze Okafor", aliases: ["bank account name"] },
  { key: "bank_account_number", title: "Account number", example: "0123456789", aliases: ["bank account number", "account no", "nuban", "account"] },
  { key: "pension_pfa", title: "Pension administrator", example: "", aliases: ["pfa", "pension fund administrator", "pension"] },
  { key: "pension_rsa_pin", title: "RSA PIN", example: "", aliases: ["rsa", "pension pin", "rsa number"] },
  { key: "tax_id", title: "Tax ID", example: "", aliases: ["tin", "tax id (tin)", "tax number"] },
  { key: "nhf_number", title: "NHF number", example: "", aliases: ["nhf"] },
];

const norm = (s: string) => s.toLowerCase().replace(/[_\-.()]/g, " ").replace(/\s+/g, " ").trim();

const LOOKUP = new Map<string, string>();
for (const c of COLUMNS) {
  LOOKUP.set(norm(c.key), c.key);
  LOOKUP.set(norm(c.title), c.key);
  for (const a of c.aliases ?? []) LOOKUP.set(norm(a), c.key);
}

export const keyForHeader = (h: string) => LOOKUP.get(norm(h)) ?? null;
export const titleFor = (key: string) => COLUMNS.find((c) => c.key === key)?.title ?? key;

const pad = (n: number) => String(n).padStart(2, "0");

/** Turns a spreadsheet cell into the text FinchHR expects. Fixes what Excel does to numbers and dates. */
export function cleanCell(key: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  let s = String(v).trim();
  if (["mobile", "next_of_kin_phone", "emergency_contact_phone", "work_phone"].includes(key)) {
    // Excel drops the leading zero: 8031234567 -> 08031234567; 2348031234567 -> +2348031234567
    const digits = s.replace(/[^\d+]/g, "");
    if (/^[789]\d{9}$/.test(digits)) s = `0${digits}`;
    else if (/^234\d{10}$/.test(digits)) s = `+${digits}`;
  }
  if (key === "bank_account_number") {
    const digits = s.replace(/\D/g, "");
    if (digits.length > 0 && digits.length < 10) s = digits.padStart(10, "0");
    else s = digits || s;
  }
  if (key === "date_joined" || key === "date_of_birth") {
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // 21/06/1994 (day first, as in Nigeria)
    if (m) s = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  }
  return s;
}
