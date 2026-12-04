import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, getMasterKey, hasMasterKey, secretAad } from '@/lib/secrets/crypto';

const originalKey = process.env.SECRETS_ENCRYPTION_KEY;

beforeEach(() => {
    process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
});

afterEach(() => {
    if (originalKey === undefined) delete process.env.SECRETS_ENCRYPTION_KEY;
    else process.env.SECRETS_ENCRYPTION_KEY = originalKey;
});

describe('lib/secrets/crypto', () => {
    const aad = secretAad('user-1', 'adanos');

    it('decrypts what it encrypted', () => {
        const secret = encryptSecret('sk-live-1234567890abcdef', aad);
        expect(decryptSecret(secret, aad)).toBe('sk-live-1234567890abcdef');
    });

    it('gives a different ciphertext and IV each time for the same key', () => {
        const a = encryptSecret('same-key-123456', aad);
        const b = encryptSecret('same-key-123456', aad);
        expect(a.ciphertext).not.toBe(b.ciphertext);
        expect(a.iv).not.toBe(b.iv);
        expect(Buffer.from(a.iv, 'base64')).toHaveLength(12);
    });

    it('refuses a ciphertext moved to another user or provider', () => {
        const secret = encryptSecret('sk-live-1234567890abcdef', aad);
        expect(() => decryptSecret(secret, secretAad('user-2', 'adanos'))).toThrow();
        expect(() => decryptSecret(secret, secretAad('user-1', 'alphai'))).toThrow();
    });

    it('refuses a tampered ciphertext or tag', () => {
        const secret = encryptSecret('sk-live-1234567890abcdef', aad);
        const bytes = Buffer.from(secret.ciphertext, 'base64');
        bytes[0] ^= 0xff;
        expect(() => decryptSecret({ ...secret, ciphertext: bytes.toString('base64') }, aad)).toThrow();
        const tag = Buffer.from(secret.authTag, 'base64');
        tag[0] ^= 0xff;
        expect(() => decryptSecret({ ...secret, authTag: tag.toString('base64') }, aad)).toThrow();
    });

    it('refuses to decrypt after the master key changed', () => {
        const secret = encryptSecret('sk-live-1234567890abcdef', aad);
        process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
        expect(() => decryptSecret(secret, aad)).toThrow();
    });

    it('explains a missing master key', () => {
        delete process.env.SECRETS_ENCRYPTION_KEY;
        expect(() => getMasterKey()).toThrow('SECRETS_ENCRYPTION_KEY is not set');
        expect(hasMasterKey()).toBe(false);
    });

    it('explains a master key of the wrong length without echoing it', () => {
        const wrong = randomBytes(16).toString('base64');
        process.env.SECRETS_ENCRYPTION_KEY = wrong;
        expect(() => getMasterKey()).toThrow(/32 bytes/);
        try {
            getMasterKey();
        } catch (error) {
            expect(String((error as Error).message)).not.toContain(wrong);
        }
        process.env.SECRETS_ENCRYPTION_KEY = 'not base64 at all!';
        expect(() => getMasterKey()).toThrow(/32 bytes/);
        expect(hasMasterKey()).toBe(false);
    });

    it('refuses a truncated authentication tag (GCM would otherwise accept as few as 4 bytes)', () => {
        const secret = encryptSecret('sk-live-1234567890abcdef', aad);
        const short = Buffer.from(secret.authTag, 'base64').subarray(0, 4).toString('base64');
        expect(() => decryptSecret({ ...secret, authTag: short }, aad)).toThrow();
    });
});
