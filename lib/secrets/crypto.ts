import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM for small secrets kept per user in MongoDB (API keys now, IBKR tokens later).
// The master key is SECRETS_ENCRYPTION_KEY: 32 random bytes as base64 (openssl rand -base64 32).
// It is read and checked on first use, not at import, so `next build` needs no secrets (like lib/better-auth/auth.ts).

export const KEY_VERSION = 1;
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export type EncryptedSecret = { ciphertext: string; iv: string; authTag: string };

// The message never includes the value: it may be a real key set under the wrong name.
export class SecretsKeyError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SecretsKeyError';
    }
}

export function getMasterKey(): Buffer {
    const raw = process.env.SECRETS_ENCRYPTION_KEY?.trim();
    if (!raw) throw new SecretsKeyError('SECRETS_ENCRYPTION_KEY is not set');
    const key = BASE64.test(raw) ? Buffer.from(raw, 'base64') : null;
    if (!key || key.length !== 32) {
        throw new SecretsKeyError('SECRETS_ENCRYPTION_KEY must be 32 bytes encoded as base64 (openssl rand -base64 32)');
    }
    return key;
}

export function hasMasterKey(): boolean {
    try {
        getMasterKey();
        return true;
    } catch {
        return false;
    }
}

// Binds a ciphertext to its owner and purpose: moved to another user or provider, it no longer decrypts.
export const secretAad = (userId: string, provider: string) => `user_secrets:${userId}:${provider}`;

export function encryptSecret(plaintext: string, aad: string): EncryptedSecret {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, getMasterKey(), iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return {
        ciphertext: ciphertext.toString('base64'),
        iv: iv.toString('base64'),
        authTag: cipher.getAuthTag().toString('base64'),
    };
}

// Throws when the master key changed, the AAD differs or any part was altered.
export function decryptSecret(secret: EncryptedSecret, aad: string): string {
    // A full 16-byte tag only: GCM would otherwise accept a truncated one, which is far easier to forge
    const authTag = Buffer.from(secret.authTag, 'base64');
    if (authTag.length !== TAG_BYTES) throw new Error('Invalid authentication tag');
    const decipher = createDecipheriv(ALGORITHM, getMasterKey(), Buffer.from(secret.iv, 'base64'), { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
