// Transactional email via Resend (https://resend.com — free tier ~3,000/month).
// If RESEND_API_KEY is not set, sending is skipped silently so the app works keyless.
const KEY = process.env.RESEND_API_KEY;
const FROM = process.env.EMAIL_FROM || 'RepairHub <onboarding@resend.dev>';

export const emailConfigured = !!KEY;

export async function sendEmail({ to, subject, html }) {
  if (!emailConfigured) return { skipped: true };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: FROM, to: [to], subject, html }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Resend error: ${data.message || res.statusText}`);
  return data;
}
