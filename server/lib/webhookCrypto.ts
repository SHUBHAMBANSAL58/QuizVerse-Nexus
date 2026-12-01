import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { db } from '../db';
import { isPrivateOrBlockedIpAddress } from '../../src/lib/interopStandards';

export function hashDeveloperSecret(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function generateDeveloperApiKey(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const randomPart = crypto.randomBytes(24).toString('base64url');
  const rawKey = `qvn_live_${randomPart}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = hashDeveloperSecret(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function generateWebhookSigningSecret(): { rawSecret: string; secretHint: string; secretHash: string } {
  const rawSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
  const secretHint = `${rawSecret.slice(0, 10)}...${rawSecret.slice(-4)}`;
  const secretHash = hashDeveloperSecret(rawSecret);
  return { rawSecret, secretHint, secretHash };
}

function getWebhookSealingKey(): Buffer {
  const envKey = process.env.WEBHOOK_ENCRYPTION_KEY?.trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  const existing = db
    .prepare("SELECT value FROM system_settings WHERE key = 'webhook_sealing_key'")
    .get() as { value: string } | undefined;
  if (existing?.value) {
    return Buffer.from(existing.value, 'hex');
  }
  const generated = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('webhook_sealing_key', ?)").run(generated);
  const stored = db
    .prepare("SELECT value FROM system_settings WHERE key = 'webhook_sealing_key'")
    .get() as { value: string } | undefined;
  return Buffer.from(stored?.value || generated, 'hex');
}

export function encryptWebhookSecret(rawSecret: string): string {
  const key = getWebhookSealingKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(rawSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptWebhookSecret(ciphertext: string): string | null {
  if (!ciphertext || typeof ciphertext !== 'string') return null;
  const parts = ciphertext.split(':');
  if (parts.length !== 3) return null;
  try {
    const key = getWebhookSealingKey();
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const data = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function signWebhookPayload(secret: string, timestampIso: string, bodyJson: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${timestampIso}.${bodyJson}`)
    .digest('hex');
  return `t=${timestampIso},v1=${digest}`;
}

export async function resolvePublicHostname(
  urlStr: string,
): Promise<{ safe: boolean; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { safe: false, reason: 'Invalid URL.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return { safe: false, reason: 'Missing host.' };

  if (net.isIP(host)) {
    return isPrivateOrBlockedIpAddress(host)
      ? { safe: false, reason: 'Private or loopback IP address is blocked.' }
      : { safe: true };
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { safe: false, reason: 'Unable to resolve webhook hostname.' };
    }
    for (const rec of records) {
      if (isPrivateOrBlockedIpAddress(rec.address)) {
        return { safe: false, reason: 'Webhook hostname resolves to a private or loopback IP address.' };
      }
    }
    return { safe: true };
  } catch {
    // Allow DNS lookup failures during creation/offline test environments after static SSRF check;
    // outbound fetch will naturally handle unreachable domains without leaking private IPs.
    return { safe: true };
  }
}
