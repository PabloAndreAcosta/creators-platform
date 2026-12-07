import https from "https";

/**
 * Direktkoppling mot BankID:s Relying Party API v6.0, med Ushas eget
 * certifikat (mTLS). Ersätter Signicat när BANKID_PROVIDER=direct.
 *
 * Bara Node-runtime: certifikatet läses med Nodes https-modul, inte fetch,
 * så routerna som använder den här filen måste ha runtime = "nodejs".
 *
 * Miljövariabler (inga hemligheter i koden):
 *   BANKID_API_URL           t.ex. https://appapi2.bankid.com/rp/v6.0
 *                            (test: https://appapi2.test.bankid.com/rp/v6.0)
 *   BANKID_CERT_P12_BASE64   RP-certifikatet (.p12) som base64
 *   BANKID_CERT_PASSPHRASE   lösenordet till .p12-filen
 *   BANKID_CA_PEM            BankID:s rotcertifikat för API:t (PEM, eller PEM som base64)
 */

export const BANKID_TEST_API_URL = "https://appapi2.test.bankid.com/rp/v6.0";

export interface AuthResponse {
  orderRef: string;
  autoStartToken: string;
  qrStartToken: string;
  qrStartSecret: string;
}

export interface CompletionUser {
  personalNumber: string;
  name: string;
  givenName: string;
  surname: string;
}

export interface CollectResponse {
  orderRef: string;
  status: "pending" | "failed" | "complete";
  hintCode?: string;
  completionData?: {
    user: CompletionUser;
    device?: { ipAddress?: string; uhi?: string };
    bankIdIssueDate?: string;
    signature?: string;
    ocspResponse?: string;
    risk?: string;
  };
}

export interface AuthRequest {
  endUserIp: string;
  returnUrl?: string;
  userVisibleData?: string;
  userVisibleDataFormat?: "simpleMarkdownV1";
  web?: { referringDomain?: string; userAgent?: string; deviceIdentifier?: string };
}

/** Fel från BankID. errorCode enligt API:t (alreadyInProgress, invalidParameters, …). */
export class BankIdApiError extends Error {
  constructor(public readonly httpStatus: number, public readonly errorCode: string) {
    super(`BankID ${httpStatus} ${errorCode}`);
    this.name = "BankIdApiError";
  }
}

function pemFromEnv(value: string): string {
  const v = value.trim();
  if (v.includes("-----BEGIN")) return v.replace(/\\n/g, "\n");
  return Buffer.from(v, "base64").toString("utf-8");
}

export function directConfigured(): boolean {
  return Boolean(process.env.BANKID_CERT_P12_BASE64 && process.env.BANKID_CERT_PASSPHRASE && process.env.BANKID_CA_PEM);
}

let cachedAgent: https.Agent | null = null;

function agent(): https.Agent {
  if (cachedAgent) return cachedAgent;
  const p12 = process.env.BANKID_CERT_P12_BASE64;
  const passphrase = process.env.BANKID_CERT_PASSPHRASE;
  const ca = process.env.BANKID_CA_PEM;
  if (!p12 || !passphrase || !ca) {
    throw new Error("BankID direct: BANKID_CERT_P12_BASE64, BANKID_CERT_PASSPHRASE och BANKID_CA_PEM måste vara satta.");
  }
  cachedAgent = new https.Agent({
    pfx: Buffer.from(p12, "base64"),
    passphrase,
    ca: pemFromEnv(ca),
    keepAlive: true,
    minVersion: "TLSv1.2",
  });
  return cachedAgent;
}

function apiUrl(): string {
  return (process.env.BANKID_API_URL || BANKID_TEST_API_URL).replace(/\/+$/, "");
}

async function call<T>(method: "auth" | "collect" | "cancel", body: object): Promise<T> {
  const url = new URL(`${apiUrl()}/${method}`);
  const payload = JSON.stringify(body);
  return new Promise<T>((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        agent: agent(),
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
        timeout: 10_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf-8");
          let json: Record<string, unknown> = {};
          try {
            json = text ? JSON.parse(text) : {};
          } catch {
            // Lämna json tomt; statuskoden avgör.
          }
          const status = res.statusCode ?? 0;
          if (status >= 200 && status < 300) resolve(json as T);
          else reject(new BankIdApiError(status, typeof json.errorCode === "string" ? json.errorCode : "unknown"));
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`BankID ${method}: timeout`)));
    req.on("error", reject);
    req.end(payload);
  });
}

export function bankIdAuth(request: AuthRequest): Promise<AuthResponse> {
  return call<AuthResponse>("auth", request);
}

export function bankIdCollect(orderRef: string): Promise<CollectResponse> {
  return call<CollectResponse>("collect", { orderRef });
}

export async function bankIdCancel(orderRef: string): Promise<void> {
  await call<object>("cancel", { orderRef });
}
