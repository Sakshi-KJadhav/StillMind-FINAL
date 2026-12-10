import crypto from 'crypto';

/**
 * Single master switch controlling temporary Test / Sandbox Therapist mode.
 * Set ALLOW_TEST_THERAPIST_MODE=false in environment before public launch
 * to completely disable all sandbox test profiles and endpoints.
 */
export function isTestTherapistModeEnabled(): boolean {
  return process.env.ALLOW_TEST_THERAPIST_MODE !== 'false';
}

export const SANDBOX_THERAPIST_EMAIL = 'sandbox-therapist@test.stillmind.local';

export function getSandboxTherapistToken(): string {
  if (!isTestTherapistModeEnabled()) {
    throw new Error('Test Therapist Mode is disabled.');
  }
  const secret =
    process.env.SESSION_SECRET ||
    process.env.DATABASE_URL ||
    'stillmind-local-sandbox-secret';
  const digest = crypto
    .createHmac('sha256', secret)
    .update('stillmind-sandbox-therapist-token-v1')
    .digest('hex')
    .slice(0, 48);
  return `st_sandbox_${digest}`;
}
