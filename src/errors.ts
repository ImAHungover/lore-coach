// Errors that mean Coach is set up wrongly (a missing secret, DEV_AUTH on a real host): fail early and visibly.
export class MisconfiguredError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "MisconfiguredError";
  }
}

/** What a log line may say about an error: its name, plus the fixed text of a misconfiguration (it names a setting,
 *  never a value). Other messages can hold personal data and are never logged. */
export function logReason(e: unknown): string[] {
  if (e instanceof MisconfiguredError) return [e.name, e.message];
  return [e instanceof Error ? e.name : "unknown"];
}
