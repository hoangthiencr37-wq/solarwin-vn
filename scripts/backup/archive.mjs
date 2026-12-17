import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

const magic = Buffer.from("SOLARWIN-BACKUP-1");

function encryptionKey(passphrase, salt) {
  return scryptSync(passphrase, salt, 32);
}

export function encrypt(payload, passphrase) {
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(passphrase, salt), nonce);
  cipher.setAAD(magic);
  const bytes = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return Buffer.concat([magic, salt, nonce, cipher.getAuthTag(), bytes]);
}

export function decrypt(file, passphrase) {
  const offset = magic.length;
  if (file.length <= offset + 44 || !file.subarray(0, offset).equals(magic))
    throw new Error("Invalid backup format.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(passphrase, file.subarray(offset, offset + 16)),
    file.subarray(offset + 16, offset + 28),
  );
  decipher.setAAD(magic);
  decipher.setAuthTag(file.subarray(offset + 28, offset + 44));
  return JSON.parse(Buffer.concat([decipher.update(file.subarray(offset + 44)), decipher.final()]));
}
