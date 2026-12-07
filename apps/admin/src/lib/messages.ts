const MESSAGES: Record<string, string> = {
  bad_request: "Something was missing. Try again.",
  not_found: "We couldn't find that Staff ID.",
  not_active: "This account is no longer active.",
  no_phone: "There's no phone number on file for you yet.",
  console_not_allowed: "The HR console is for People & Culture and admins. Use the FinchHR app instead.",
  too_many_codes: "Too many codes requested. Wait an hour and try again.",
  messaging_not_configured: "Sign-in codes can't be sent yet.",
  send_failed: "We couldn't send your code. Try again in a minute.",
  invalid_challenge: "That code is no longer valid. Request a new one.",
  wrong_device: "Request a new code in this browser.",
  expired: "That code has expired. Request a new one.",
  too_many_attempts: "Too many wrong attempts. Request a new code.",
  wrong_code: "That code isn't right.",
  not_allowed: "You don't have permission to do that.",
  missing_fields: "Staff ID, first name, last name and company are required.",
  invalid_field: "One of those fields can't be saved here.",
  invalid_value: "Check the values you entered.",
  invalid_phone: "Enter a valid phone number, e.g. 0803 123 4567.",
  invalid_email: "Enter a valid email address.",
  invalid_bank_account: "Account numbers are 10 digits (NUBAN).",
  invalid_date: "Check the date.",
  staff_id_taken: "That Staff ID is already in use.",
  phone_in_use: "That phone number belongs to another staff member.",
  department_mismatch: "That department belongs to a different company.",
  invalid_manager: "Pick a current employee as line manager (not themselves).",
  exited_locked: "This person has exited. Reactivate them before editing.",
  invalid_status: "Pick a valid status.",
  reason_required: "Add a reason.",
  no_change: "Nothing changed.",
  note_required: "Add a short note explaining why.",
  already_decided: "This has already been decided.",
  server_error: "Something went wrong on our side. Try again.",
};

export function messageFor(code?: string | null, fallback = "Something went wrong. Try again."): string {
  if (!code) return fallback;
  return MESSAGES[code] ?? fallback;
}
