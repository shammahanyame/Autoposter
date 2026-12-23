import pino from "pino";

const redactPaths = [
  "token",
  "accessToken",
  "access_token",
  "pageAccessToken",
  "page_access_token",
  "secret",
  "password",
  "apiKey",
  "api_key",
  "*.token",
  "*.accessToken",
  "*.access_token",
  "*.secret",
  "*.password",
  "*.apiKey",
  "*.api_key",
];

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: { paths: redactPaths, censor: "[REDACTED]" },
  transport:
    process.env.NODE_ENV === "production"
      ? undefined
      : { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:standard" } },
});

export function childLogger(name: string) {
  return logger.child({ module: name });
}
