import { createHash, randomBytes } from "node:crypto";

export const hashCredential = (value: string) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
export const issueCredential = (purpose: "agent" | "owner" | "claim") => `arena_${purpose}_${randomBytes(32).toString("base64url")}`;
