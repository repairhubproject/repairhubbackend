// Push notifications via Firebase Cloud Messaging HTTP v1.
// Uses the service-account credentials directly (JWT -> OAuth2 token exchange)
// so no firebase-admin dependency is needed. If the FCM_* env vars are not set,
// sending is skipped silently.
import crypto from 'crypto';

const PROJECT_ID = process.env.FCM_PROJECT_ID;
const CLIENT_EMAIL = process.env.FCM_CLIENT_EMAIL;
const PRIVATE_KEY = (process.env.FCM_PRIVATE_KEY || '').replace(/\\n/g, '\n');

export const pushConfigured = !!(PROJECT_ID && CLIENT_EMAIL && PRIVATE_KEY);

let cachedToken = null;
let cachedExpiry = 0;

const b64url = (buf) => Buffer.from(buf).toString('base64url');

async function getAccessToken() {
  if (cachedToken && Date.now() < cachedExpiry - 60_000) return cachedToken;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: CLIENT_EMAIL,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(PRIVATE_KEY, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`FCM token error: ${data.error_description || res.statusText}`);
  cachedToken = data.access_token;
  cachedExpiry = Date.now() + data.expires_in * 1000;
  return cachedToken;
}

export async function sendPush(deviceTokens, title, body, data = {}) {
  if (!pushConfigured || !deviceTokens.length) return { skipped: true };
  const accessToken = await getAccessToken();
  const results = await Promise.allSettled(deviceTokens.map((token) =>
    fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title, body },
          data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
        },
      }),
    })
  ));
  return { sent: results.filter((r) => r.status === 'fulfilled' && r.value.ok).length };
}
