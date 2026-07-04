import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  verifyMetaWebhookSignature,
  verifyYCloudWebhookSignature,
} from "./webhook-signature";

const SECRET = process.env.META_APP_SECRET!;

function signedHeader(body: string, secret: string = SECRET): string {
  const hex = crypto.createHmac("sha256", secret).update(body).digest("hex");
  return `sha256=${hex}`;
}

describe("verifyMetaWebhookSignature", () => {
  it("accepts a request signed with the correct secret", () => {
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    expect(verifyMetaWebhookSignature(body, signedHeader(body))).toBe(true);
  });

  it("rejects a signature computed with a different secret", () => {
    const body = "{}";
    expect(verifyMetaWebhookSignature(body, signedHeader(body, "wrong"))).toBe(
      false,
    );
  });

  it("rejects when the body has been tampered with after signing", () => {
    const original = '{"entry":[]}';
    const header = signedHeader(original);
    const tampered = '{"entry":[{"id":"injected"}]}';
    expect(verifyMetaWebhookSignature(tampered, header)).toBe(false);
  });

  it("rejects a missing header", () => {
    expect(verifyMetaWebhookSignature("anything", null)).toBe(false);
  });

  it("rejects a header without the sha256= prefix", () => {
    const body = "{}";
    const hex = crypto
      .createHmac("sha256", SECRET)
      .update(body)
      .digest("hex");
    expect(verifyMetaWebhookSignature(body, hex)).toBe(false);
    expect(verifyMetaWebhookSignature(body, `sha512=${hex}`)).toBe(false);
  });

  it("rejects a header of the wrong length without throwing", () => {
    // timingSafeEqual would throw on length mismatch — the guard inside
    // the verifier should catch this and return false instead.
    expect(verifyMetaWebhookSignature("{}", "sha256=tooshort")).toBe(false);
  });

  describe("fail-closed when secret is missing", () => {
    const originalSecret = process.env.META_APP_SECRET;
    beforeEach(() => {
      delete process.env.META_APP_SECRET;
    });
    afterEach(() => {
      process.env.META_APP_SECRET = originalSecret;
    });

    it("rejects even a correctly-formed signature when no secret is configured", () => {
      const body = "{}";
      // Use the original secret to produce the header so we can verify
      // the rejection is solely due to missing config.
      const header = signedHeader(body, originalSecret!);
      expect(verifyMetaWebhookSignature(body, header)).toBe(false);
    });
  });
});

const YCLOUD_SECRET = "whsec_test_secret";

function ycloudHeader(
  body: string,
  opts: { secret?: string; timestamp?: number } = {},
): string {
  const t = opts.timestamp ?? Math.floor(Date.now() / 1000);
  const secret = opts.secret ?? YCLOUD_SECRET;
  const signedPayload = `${t}.${body}.`;
  const s = crypto.createHmac("sha256", secret).update(signedPayload).digest("hex");
  return `t=${t},s=${s}`;
}

describe("verifyYCloudWebhookSignature", () => {
  it("accepts a request signed with the correct secret", () => {
    const body = JSON.stringify({ type: "whatsapp.inbound_message.received" });
    expect(
      verifyYCloudWebhookSignature(body, ycloudHeader(body), YCLOUD_SECRET),
    ).toBe(true);
  });

  it("rejects a signature computed with a different secret", () => {
    const body = "{}";
    expect(
      verifyYCloudWebhookSignature(
        body,
        ycloudHeader(body, { secret: "wrong" }),
        YCLOUD_SECRET,
      ),
    ).toBe(false);
  });

  it("rejects when the body has been tampered with after signing", () => {
    const original = '{"a":1}';
    const header = ycloudHeader(original);
    const tampered = '{"a":2}';
    expect(verifyYCloudWebhookSignature(tampered, header, YCLOUD_SECRET)).toBe(
      false,
    );
  });

  it("rejects a missing header", () => {
    expect(verifyYCloudWebhookSignature("anything", null, YCLOUD_SECRET)).toBe(
      false,
    );
  });

  it("rejects when no secret is configured (fail closed)", () => {
    const body = "{}";
    expect(verifyYCloudWebhookSignature(body, ycloudHeader(body), null)).toBe(
      false,
    );
    expect(
      verifyYCloudWebhookSignature(body, ycloudHeader(body), undefined),
    ).toBe(false);
  });

  it("rejects a header missing the t or s field", () => {
    const body = "{}";
    expect(
      verifyYCloudWebhookSignature(body, "s=deadbeef", YCLOUD_SECRET),
    ).toBe(false);
    expect(verifyYCloudWebhookSignature(body, "t=123", YCLOUD_SECRET)).toBe(
      false,
    );
  });

  it("rejects a non-numeric timestamp", () => {
    const body = "{}";
    expect(
      verifyYCloudWebhookSignature(body, "t=abc,s=deadbeef", YCLOUD_SECRET),
    ).toBe(false);
  });

  it("rejects a signature of the wrong length without throwing", () => {
    expect(
      verifyYCloudWebhookSignature("{}", "t=123,s=short", YCLOUD_SECRET),
    ).toBe(false);
  });

  it("rejects a timestamp outside the tolerance window (replay protection)", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const body = "{}";
      const staleTimestamp = Math.floor(Date.now() / 1000) - 10 * 60; // 10 min old
      const header = ycloudHeader(body, { timestamp: staleTimestamp });
      expect(verifyYCloudWebhookSignature(body, header, YCLOUD_SECRET)).toBe(
        false,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
