// Errors that mean Coach is set up wrongly (a missing secret, DEV_AUTH on a real host): fail early and visibly.
export class MisconfiguredError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "MisconfiguredError";
  }
}
