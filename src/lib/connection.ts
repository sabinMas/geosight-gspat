/**
 * What the browser says about the connection, so GeoSight can start lighter
 * on weak signal or when the phone's data saver is on.
 */
export interface ConnectionHint {
  saveData?: boolean;
  effectiveType?: string;
}

/** True when the phone asks to save data or the connection is 2G-slow. */
export function isConstrainedConnection(connection: ConnectionHint | null | undefined): boolean {
  if (!connection) return false;
  if (connection.saveData === true) return true;
  return connection.effectiveType === "slow-2g" || connection.effectiveType === "2g";
}

/** The Network Information API where the browser has it (Chrome, Android), else null. */
export function readConnection(): ConnectionHint | null {
  if (typeof navigator === "undefined") return null;
  const connection = (navigator as Navigator & { connection?: ConnectionHint }).connection;
  return connection ?? null;
}
