/** An expected, user-facing failure. Its message is shown to the person or the agent. */
export class RoomError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}
