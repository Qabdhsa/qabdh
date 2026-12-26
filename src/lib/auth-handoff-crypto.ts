const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type AuthHandoffPayload = {
  accessToken: string;
  refreshToken: string;
  email: string;
  userId: string;
};

export type EncryptedAuthHandoff = {
  iv: string;
  ciphertext: string;
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function deriveKey(token: string, usage: KeyUsage[]): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`qabdh-auth-handoff-v1:${token}`),
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, usage);
}

export async function encryptAuthHandoff(
  token: string,
  payload: AuthHandoffPayload,
): Promise<EncryptedAuthHandoff> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(token, ["encrypt"]);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(JSON.stringify(payload)),
  );

  return {
    iv: toBase64Url(iv),
    ciphertext: toBase64Url(new Uint8Array(ciphertext)),
  };
}

export async function decryptAuthHandoff(
  token: string,
  encrypted: EncryptedAuthHandoff,
): Promise<AuthHandoffPayload> {
  const key = await deriveKey(token, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(encrypted.iv) },
    key,
    fromBase64Url(encrypted.ciphertext),
  );
  const payload: unknown = JSON.parse(decoder.decode(plaintext));

  if (!isAuthHandoffPayload(payload)) throw new Error("Invalid authentication handoff payload");
  return payload;
}

function isAuthHandoffPayload(value: unknown): value is AuthHandoffPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    "accessToken" in value &&
    typeof value.accessToken === "string" &&
    "refreshToken" in value &&
    typeof value.refreshToken === "string" &&
    "email" in value &&
    typeof value.email === "string" &&
    "userId" in value &&
    typeof value.userId === "string"
  );
}
