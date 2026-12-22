export interface EncryptedData {
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: Uint8Array<ArrayBuffer>;
}

const AES_ALGORITHM = "AES-GCM";
const AES_KEY_LENGTH = 256;
const IV_BYTE_LENGTH = 12;

/**
 * Generates a non-extractable AES-256-GCM key held only in browser memory.
 */
export async function generateKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    {
      name: AES_ALGORITHM,
      length: AES_KEY_LENGTH,
    },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Encrypts arbitrary bytes with AES-256-GCM and a fresh 12-byte random IV.
 */
export async function encryptBytes(
  data: Uint8Array<ArrayBuffer>,
  key: CryptoKey
): Promise<EncryptedData> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTE_LENGTH));
  const encryptedBuffer = await crypto.subtle.encrypt(
    {
      name: AES_ALGORITHM,
      iv,
    },
    key,
    data
  );

  return {
    iv,
    ciphertext: new Uint8Array(encryptedBuffer),
  };
}

/**
 * Decrypts AES-256-GCM ciphertext back into raw bytes.
 */
export async function decryptBytes(
  encryptedData: EncryptedData,
  key: CryptoKey
): Promise<Uint8Array<ArrayBuffer>> {
  const decryptedBuffer = await crypto.subtle.decrypt(
    {
      name: AES_ALGORITHM,
      iv: encryptedData.iv,
    },
    key,
    encryptedData.ciphertext
  );

  return new Uint8Array(decryptedBuffer);
}

/**
 * Encrypts a UTF-8 string using AES-256-GCM and returns its IV and ciphertext.
 */
export async function encryptText(
  text: string,
  key: CryptoKey
): Promise<EncryptedData> {
  const encoded = new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
  return encryptBytes(encoded, key);
}

/**
 * Decrypts an AES-256-GCM encrypted payload back into a UTF-8 string.
 */
export async function decryptText(
  encryptedData: EncryptedData,
  key: CryptoKey
): Promise<string> {
  const decrypted = await decryptBytes(encryptedData, key);
  return new TextDecoder().decode(decrypted);
}

/**
 * Encrypts a Blob (such as a translated PDF) for encrypted local storage.
 */
export async function encryptBlob(
  blob: Blob,
  key: CryptoKey
): Promise<EncryptedData> {
  const buffer = await blob.arrayBuffer();
  return encryptBytes(new Uint8Array(buffer), key);
}

/**
 * Decrypts an encrypted payload back into a Blob with the specified MIME type.
 */
export async function decryptBlob(
  encryptedData: EncryptedData,
  key: CryptoKey,
  mimeType = "application/pdf"
): Promise<Blob> {
  const decrypted = await decryptBytes(encryptedData, key);
  return new Blob([decrypted], { type: mimeType });
}
