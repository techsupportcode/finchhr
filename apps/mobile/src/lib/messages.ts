// Plain-English messages for every error code the backend returns.
const MESSAGES: Record<string, string> = {
  // sign-in
  bad_request: 'Something was missing. Please try again.',
  not_found: "We couldn't find that Staff ID. Check it and try again.",
  not_active: 'This account is no longer active. Contact People & Culture.',
  no_phone: "HR doesn't have your phone number yet. Contact People & Culture to add it.",
  device_locked: "Your account is linked to another phone. Ask People & Culture to reset it.",
  device_in_use: 'This phone is already linked to another staff member.',
  too_many_codes: 'Too many codes requested. Wait an hour and try again.',
  messaging_not_configured: "Sign-in codes can't be sent yet. Contact People & Culture.",
  send_failed: "We couldn't send your code. Try again in a minute.",
  invalid_challenge: 'That code is no longer valid. Request a new one.',
  wrong_device: 'Request a new code on this phone.',
  expired: 'That code has expired. Request a new one.',
  too_many_attempts: 'Too many wrong attempts. Request a new code.',
  wrong_code: "That code isn't right.",
  // attendance
  no_employee: "We couldn't find your staff record. Sign in again.",
  device_not_registered: 'This phone is not your registered phone. Ask People & Culture to reset it.',
  mock_location: 'A location-faking app is on. Turn it off to clock in.',
  holiday: "It's a public holiday. No need to clock in.",
  on_leave: "You're on approved leave today.",
  window_closed: 'Clock-in is closed right now.',
  already_in: "You've already clocked in today.",
  location_required: 'Turn on location to clock in.',
  no_buildings: 'No building locations are set up yet. Contact People & Culture.',
  outside_geofence: "You're not at a Finchglow building.",
  reason_required: "You're at a different building. Tell us why.",
  reason_too_long: 'Keep the reason under 300 characters.',
  not_in: "You haven't clocked in today.",
  already_out: "You've already clocked out today.",
  early_reason_required: "You're leaving before closing time. Tell us why.",
  // leave
  invalid_type: 'Pick a leave type.',
  not_eligible: "This leave type isn't available to you.",
  invalid_dates: 'Check your dates.',
  past_date: 'Leave must start today or later.',
  spans_years: 'Split leave that crosses into next year into two requests.',
  no_working_days: 'Those dates are all weekends or public holidays.',
  overlap: 'You already have leave booked on some of those days.',
  insufficient_balance: "You don't have enough days left.",
  note_required: 'Add a short note explaining why.',
  not_allowed: "You can't do that.",
  already_decided: 'This request has already been decided.',
  attachment_required: 'This leave type needs a supporting document. Attach a photo or PDF.',
  invalid_attachment: "The document didn't upload properly. Attach it again.",
  // profile changes
  no_changes: "You haven't changed anything.",
  pending_exists: 'You already have a change waiting for HR. Wait for it, or cancel it first.',
  invalid_field: "One of those details can't be changed here.",
  invalid_value: 'Check the details you entered.',
  invalid_phone: 'Enter a valid phone number, e.g. 0803 123 4567.',
  invalid_email: 'Enter a valid email address.',
  invalid_bank_account: 'Account numbers are 10 digits (NUBAN).',
  invalid_date: 'Check the date of birth.',
  phone_in_use: 'That phone number belongs to another staff member.',
  server_error: 'Something went wrong on our side. Try again.',
};

export function messageFor(code: string | undefined | null, fallback = 'Something went wrong. Try again.'): string {
  if (!code) return fallback;
  return MESSAGES[code] ?? fallback;
}
