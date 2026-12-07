/**
 * BankID:s hintCode → text för användaren (nyckel i namespace "bankidDirect").
 *
 * Texterna följer BankID:s rekommenderade användarmeddelanden (RFA1–RFA23).
 * Två varianter där det spelar roll: QR-kod på annan enhet eller BankID-appen
 * på samma enhet.
 * https://developers.bankid.com/api-references/auth--sign/collect
 */

export type LaunchMode = "qr" | "app";

export type CollectStatus = "pending" | "failed" | "complete";

/** Utfallet som lib/bankid/finish.ts förstår. */
export type FinishStatus = "success" | "abort" | "error";

export function pendingHintKey(hintCode: string | undefined, mode: LaunchMode): string {
  switch (hintCode) {
    case "outstandingTransaction":
    case "noClient":
      return mode === "qr" ? "hintScanQr" : "hintStartingApp";
    case "started":
      return "hintSearching";
    case "userSign":
      return "hintUserSign";
    case "userMrtd":
      return "hintUserMrtd";
    case "userCallConfirm":
      return "hintUserCallConfirm";
    default:
      return "hintInProgress";
  }
}

export function failedHintKey(hintCode: string | undefined, mode: LaunchMode): string {
  switch (hintCode) {
    case "userCancel":
      return "failUserCancel";
    case "cancelled":
      return "failCancelled";
    case "expiredTransaction":
      return "failExpired";
    case "certificateErr":
      return "failCertificate";
    case "startFailed":
      return mode === "qr" ? "failStartQr" : "failStartApp";
    case "userDeclinedCall":
      return "failDeclinedCall";
    case "notSupportedByUserApp":
      return "failUpdateApp";
    case "transactionRiskBlocked":
      return "failRiskBlocked";
    default:
      return "failUnknown";
  }
}

/** Avbrutet av användaren räknas som "aborted", allt annat som misslyckat. */
export function failedFinishStatus(hintCode: string | undefined): FinishStatus {
  return hintCode === "userCancel" || hintCode === "cancelled" || hintCode === "userDeclinedCall" ? "abort" : "error";
}

/** Alla nycklar som texterna måste finnas för, på sv, en och es. */
export const HINT_KEYS = [
  "hintScanQr",
  "hintStartingApp",
  "hintSearching",
  "hintUserSign",
  "hintUserMrtd",
  "hintUserCallConfirm",
  "hintInProgress",
  "failUserCancel",
  "failCancelled",
  "failExpired",
  "failCertificate",
  "failStartQr",
  "failStartApp",
  "failDeclinedCall",
  "failUpdateApp",
  "failRiskBlocked",
  "failUnknown",
  "failInternal",
] as const;
