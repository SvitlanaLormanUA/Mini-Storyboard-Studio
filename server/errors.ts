/** An expected failure whose message is safe and useful to show to Anya. */
export class UserError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
