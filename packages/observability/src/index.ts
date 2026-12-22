export function createLogger(level: string) {
  return {
    level,
    redact: ["req.headers.authorization", "req.headers.cookie", "password", "token", "secret"],
  };
}
