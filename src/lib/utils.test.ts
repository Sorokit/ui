import { describe, expect, it } from "vitest";

import {
  cn,
  decodeMuxedAccount,
  formatTokenAmount,
  friendlyError,
  isMuxedAccount,
  safeFormat,
  toXLM,
  truncateAddress,
  truncateAddressResponsive,
  truncateToUtf8ByteLength,
  utf8ByteLength,
  validateStellarAddress,
  xlmToStroops,
} from "./utils";

describe("truncateAddress", () => {
  const STELLAR_ADDRESS_56 =
    "GABCDEF123456789012345678901234567890123456789012345WXYZ";

  it("truncates a 56-char Stellar address with default params (start=6, end=4)", () => {
    // 56 characters total -> start 6 chars ("GABCDE"), end 4 chars ("WXYZ")
    const result = truncateAddress(STELLAR_ADDRESS_56);
    expect(result).toBe("GABCDE...WXYZ");
    expect(result.startsWith("GABCDE")).toBe(true);
    expect(result.endsWith("WXYZ")).toBe(true);
  });

  it("truncates with custom start/end values (14, 6) as used in WalletScreen", () => {
    const result = truncateAddress(STELLAR_ADDRESS_56, 14, 6);
    expect(result).toBe("GABCDEF1234567...45WXYZ");
  });

  it("returns an empty string when given an empty string", () => {
    expect(truncateAddress("")).toBe("");
  });

  it("returns an empty string when given null or undefined", () => {
    expect(truncateAddress(null)).toBe("");
    expect(truncateAddress(undefined)).toBe("");
  });

  it("does not throw and returns full string when input length is shorter than or equal to start + end", () => {
    const shortAddress = "GABC";
    expect(() => truncateAddress(shortAddress, 6, 4)).not.toThrow();
    expect(truncateAddress(shortAddress, 6, 4)).toBe("GABC");

    const exactLength = "1234567890"; // 10 chars, equal to start=6 + end=4
    expect(truncateAddress(exactLength, 6, 4)).toBe("1234567890");
  });

  it("handles strings shorter than start + end + 3 without throwing", () => {
    const elevenCharString = "12345678901"; // 11 chars (start+end=10, start+end+3=13)
    expect(() => truncateAddress(elevenCharString, 6, 4)).not.toThrow();
    expect(truncateAddress(elevenCharString, 6, 4)).toBe("123456...8901");
  });
});

describe("truncateAddressResponsive (#887)", () => {
  const STELLAR_ADDRESS_56 =
    "GABCDEF123456789012345678901234567890123456789012345WXYZ";

  it("truncates with compact bounds (3, 3) for narrow mobile viewports", () => {
    const compactResult = truncateAddressResponsive(STELLAR_ADDRESS_56, { compact: true });
    expect(compactResult).toBe("GAB...XYZ");
    expect(compactResult.length).toBe(9);
  });

  it("defaults to standard bounds (6, 4) when compact is omitted or false", () => {
    const standardResult = truncateAddressResponsive(STELLAR_ADDRESS_56);
    expect(standardResult).toBe("GABCDE...WXYZ");
  });

  it("respects custom start and end bounds in responsive mode", () => {
    const customResult = truncateAddressResponsive(STELLAR_ADDRESS_56, { compact: true, start: 4, end: 4 });
    expect(customResult).toBe("GABC...WXYZ");
  });

  it("handles null, undefined, and empty string safely", () => {
    expect(truncateAddressResponsive(null)).toBe("");
    expect(truncateAddressResponsive(undefined)).toBe("");
    expect(truncateAddressResponsive("")).toBe("");
  });
});

describe("validateStellarAddress (#535)", () => {
  // A well-known, publicly documented Stellar Development Foundation
  // address — a real StrKey-encoded ED25519 public key, not a synthetic
  // fixture, so this exercises the real base32 + CRC16/XMODEM checksum
  // algorithm against ground truth rather than a value this test invented.
  const VALID_ADDRESS =
    "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";

  it.each([
    ["valid address", VALID_ADDRESS, true],
    [
      "invalid checksum",
      "GDEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ",
      false,
    ],
    [
      "truncated address",
      VALID_ADDRESS.slice(0, -1),
      false,
    ],
    ["leading and trailing spaces", `  ${VALID_ADDRESS}  `, false],
    [
      "spaces inside address",
      `${VALID_ADDRESS.slice(0, 20)} ${VALID_ADDRESS.slice(20)}`,
      false,
    ],
  ])("validates %s", (_description, address, expected) => {
    expect(validateStellarAddress(address)).toBe(expected);
  });

  it("rejects strings not starting with G", () => {
    expect(
      validateStellarAddress(
        "SCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ",
      ),
    ).toBe(false);
  });

  it("rejects a Soroban contract address (C-prefixed) as a payment destination", () => {
    // A contract address's StrKey version byte produces a 'C' prefix, so
    // this is already caught by the format regex — kept as an explicit
    // case since it's the specific confusion the issue calls out (an
    // Ethereum-style or wrong-type address slipping through).
    expect(
      validateStellarAddress(
        "CCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ",
      ),
    ).toBe(false);
  });

  it("rejects a different StrKey type that also happens to start with 'G' (e.g. a signed-payload key)", () => {
    // StrKey version bytes 48-55 all base32-encode to a 'G' first
    // character - only 48 (0x30) is ED25519_PUBLIC_KEY. This address is a
    // real, valid StrKey encoding (correct checksum, correct length) for
    // ED25519_SIGNED_PAYLOAD (version 49/0x31) - the format regex alone
    // cannot distinguish it from a payable account address, only decoding
    // the version byte can.
    const signedPayloadTypeAddress =
      "GEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCO3K";
    expect(signedPayloadTypeAddress).toHaveLength(56);
    expect(validateStellarAddress(signedPayloadTypeAddress)).toBe(false);
  });

  it("rejects strings shorter than 56 characters", () => {
    expect(validateStellarAddress("GABC")).toBe(false);
  });

  it("rejects strings longer than 56 characters", () => {
    expect(validateStellarAddress(`${VALID_ADDRESS}X`)).toBe(false);
  });

  it("rejects an empty string", () => {
    expect(validateStellarAddress("")).toBe(false);
  });

  it("rejects non-Stellar-address strings entirely (e.g. an Ethereum address)", () => {
    expect(
      validateStellarAddress("0x71C7656EC7ab88b098defB751B7401B5f6d8976"),
    ).toBe(false);
  });

  it("rejects lowercase input even if it would be valid uppercase", () => {
    // StrKey's base32 alphabet is uppercase-only; lowercase must not be
    // silently case-folded and accepted.
    expect(validateStellarAddress(VALID_ADDRESS.toLowerCase())).toBe(false);
  });

  it("rejects characters outside the base32 alphabet (e.g. '0', '1', '8', '9')", () => {
    // 56 characters total, matching length, but '0'/'1'/'8'/'9' are not in
    // StrKey's base32 alphabet (A-Z, 2-7) — the format regex alone would
    // already reject this too, but this test pins down that the character
    // set is actually enforced, not just the length.
    const withInvalidChars = `G0189A${"A".repeat(50)}`;
    expect(withInvalidChars).toHaveLength(56);
    expect(validateStellarAddress(withInvalidChars)).toBe(false);
  });
});

describe("cn utility", () => {
  it("correctly merges conflicting Tailwind classes", () => {
    const result = cn("bg-red-500", "bg-blue-500");
    expect(result).toContain("bg-blue-500");
    expect(result).not.toContain("bg-red-500");

    const resultShort = cn("bg-red", "bg-blue");
    expect(resultShort).toContain("bg-blue");
    expect(resultShort).not.toContain("bg-red");
  });

  it("handles undefined and null values without throwing", () => {
    expect(() => cn(undefined, "text-sm")).not.toThrow();
    expect(cn(undefined, "text-sm")).toBe("text-sm");
    expect(cn(null, "text-sm", undefined)).toBe("text-sm");
  });

  it("handles false, 0, and empty strings without throwing", () => {
    const isHidden = false;
    const count = 0;
    expect(cn(isHidden && "hidden", "p-4", "", count && "text-lg")).toBe("p-4");
  });

  it("handles arrays and conditional class objects", () => {
    expect(cn(["px-2", "py-1"], { "font-bold": true, italic: false })).toBe(
      "px-2 py-1 font-bold",
    );
  });
});

describe("utf8ByteLength (#686)", () => {
  it("counts plain ASCII characters as 1 byte each", () => {
    expect(utf8ByteLength("hello")).toBe(5);
  });

  it("returns 0 for an empty string", () => {
    expect(utf8ByteLength("")).toBe(0);
  });

  it("counts a multi-byte character as more than 1 byte", () => {
    // "é" (U+00E9) is 2 bytes in UTF-8.
    expect(utf8ByteLength("é")).toBe(2);
  });

  it("counts an emoji (surrogate pair) as 4 bytes", () => {
    // "😀" (U+1F600) is 4 bytes in UTF-8.
    expect(utf8ByteLength("😀")).toBe(4);
  });

  it("matches character length only for pure ASCII text", () => {
    const text = "payment for invoice #42";
    expect(utf8ByteLength(text)).toBe(text.length);
  });
});

describe("truncateToUtf8ByteLength (#686)", () => {
  it("returns the text unchanged when already within the byte limit", () => {
    expect(truncateToUtf8ByteLength("hello", 28)).toBe("hello");
  });

  it("truncates ASCII text to exactly maxBytes characters", () => {
    const text = "a".repeat(40);
    const result = truncateToUtf8ByteLength(text, 28);
    expect(result).toHaveLength(28);
    expect(utf8ByteLength(result)).toBe(28);
  });

  it("never splits a multi-byte character in half", () => {
    // 14 "é" characters = 28 bytes exactly; a 15th would overflow to 30.
    const text = "é".repeat(15);
    const result = truncateToUtf8ByteLength(text, 28);
    expect(utf8ByteLength(result)).toBeLessThanOrEqual(28);
    // Every remaining character must be a complete, valid "é" — not a
    // mangled half-character — so re-encoding round-trips losslessly.
    expect(result).toBe("é".repeat(14));
  });

  it("never splits a 4-byte emoji in half", () => {
    const text = "😀".repeat(10); // 40 bytes
    const result = truncateToUtf8ByteLength(text, 28);
    expect(utf8ByteLength(result)).toBeLessThanOrEqual(28);
    expect(result).toBe("😀".repeat(7)); // 28 bytes exactly
  });

  it("returns an empty string when maxBytes is 0", () => {
    expect(truncateToUtf8ByteLength("hello", 0)).toBe("");
  });
});

describe("validateStellarAddress — muxed accounts (#956)", () => {
  // Test vectors from SEP-23 (Muxed Account Strkeys): the same base account
  // multiplexed with ID 0 and with ID 2^63.
  const BASE_ADDRESS = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
  const MUXED_ID_0 =
    "MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUQ";
  const MUXED_ID_2_63 =
    "MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVAAAAAAAAAAAAAJLK";

  it("accepts 69-character muxed M-addresses", () => {
    expect(MUXED_ID_0).toHaveLength(69);
    expect(validateStellarAddress(MUXED_ID_0)).toBe(true);
    expect(validateStellarAddress(MUXED_ID_2_63)).toBe(true);
    expect(validateStellarAddress(`  ${MUXED_ID_0}  `)).toBe(false);
  });

  it("still accepts standard G-addresses", () => {
    expect(validateStellarAddress(BASE_ADDRESS)).toBe(true);
  });

  it("rejects a muxed address with a corrupted checksum", () => {
    const mutated = `${MUXED_ID_2_63.slice(0, -1)}J`;
    expect(validateStellarAddress(mutated)).toBe(false);
  });

  it("rejects a muxed address with a mutated payload character", () => {
    const mutated = `MB${MUXED_ID_0.slice(2)}`;
    expect(validateStellarAddress(mutated)).toBe(false);
  });

  it("rejects muxed addresses of the wrong length or case", () => {
    expect(validateStellarAddress(MUXED_ID_0.slice(0, 68))).toBe(false);
    expect(validateStellarAddress(`${MUXED_ID_0}A`)).toBe(false);
    expect(validateStellarAddress(MUXED_ID_0.toLowerCase())).toBe(false);
  });

  it("rejects a G-address payload re-labelled with an M prefix", () => {
    expect(validateStellarAddress(`M${BASE_ADDRESS.slice(1)}`)).toBe(false);
  });

  describe("decodeMuxedAccount", () => {
    it("recovers the base G-address and ID 0", () => {
      expect(decodeMuxedAccount(MUXED_ID_0)).toEqual({
        baseAddress: BASE_ADDRESS,
        id: "0",
      });
    });

    it("decodes a 64-bit ID beyond Number.MAX_SAFE_INTEGER exactly", () => {
      expect(decodeMuxedAccount(MUXED_ID_2_63)).toEqual({
        baseAddress: BASE_ADDRESS,
        id: "9223372036854775808",
      });
    });

    it("returns null for G-addresses and malformed input", () => {
      expect(decodeMuxedAccount(BASE_ADDRESS)).toBeNull();
      expect(decodeMuxedAccount("")).toBeNull();
      expect(decodeMuxedAccount(`${MUXED_ID_0.slice(0, -1)}A`)).toBeNull();
    });

    it("the decoded base address round-trips through validation", () => {
      const decoded = decodeMuxedAccount(MUXED_ID_2_63);
      expect(decoded && validateStellarAddress(decoded.baseAddress)).toBe(true);
    });
  });

  it("isMuxedAccount distinguishes M-addresses from G-addresses", () => {
    expect(isMuxedAccount(MUXED_ID_0)).toBe(true);
    expect(isMuxedAccount(BASE_ADDRESS)).toBe(false);
  });
});

describe("formatTokenAmount (#956)", () => {
  it("formats stroops to exactly 7 decimal places", () => {
    expect(formatTokenAmount("10000000")).toBe("1.0000000");
    expect(formatTokenAmount("12345678")).toBe("1.2345678");
    expect(formatTokenAmount("100")).toBe("0.0000100");
  });

  it("handles zero and a single stroop", () => {
    expect(formatTokenAmount("0")).toBe("0.0000000");
    expect(formatTokenAmount("1")).toBe("0.0000001");
  });

  it("formats amounts beyond 2^53 without floating-point loss", () => {
    // Number("9007199254740993") rounds to ...992 — the old Number division
    // path dropped the final stroop.
    expect(formatTokenAmount("9007199254740993")).toBe("900719925.4740993");
    // Max int64 — the largest possible classic balance.
    expect(formatTokenAmount("9223372036854775807")).toBe("922337203685.4775807");
  });

  it("formats i128-sized Soroban token amounts", () => {
    expect(formatTokenAmount("170141183460469231731687303715884105727")).toBe(
      "17014118346046923173168730371588.4105727",
    );
  });

  it("handles negative amounts", () => {
    expect(formatTokenAmount("-1")).toBe("-0.0000001");
    expect(formatTokenAmount("-12345678")).toBe("-1.2345678");
  });

  it("accepts bigint and safe-integer number input", () => {
    expect(formatTokenAmount(25_000_000n)).toBe("2.5000000");
    expect(formatTokenAmount(5)).toBe("0.0000005");
    expect(formatTokenAmount(Number.MAX_SAFE_INTEGER + 2)).toBeNull();
  });

  it("supports other decimal precisions", () => {
    expect(formatTokenAmount("123456", 2)).toBe("1234.56");
    expect(formatTokenAmount("5", 0)).toBe("5");
  });

  it("returns null for non-integer input", () => {
    expect(formatTokenAmount("")).toBeNull();
    expect(formatTokenAmount("1.5")).toBeNull();
    expect(formatTokenAmount("abc")).toBeNull();
    expect(formatTokenAmount("1e7")).toBeNull();
  });

  it("round-trips: formatted output parses back to the original stroops", () => {
    for (const stroops of ["1", "999", "10000001", "9007199254740993", "123456789012345678"]) {
      const formatted = formatTokenAmount(stroops) as string;
      expect(BigInt(formatted.replace(".", ""))).toBe(BigInt(stroops));
    }
  });
});

describe("toXLM", () => {
  it("formats stroops losslessly", () => {
    expect(toXLM("500")).toBe("0.0000500");
    expect(toXLM("9007199254740993")).toBe("900719925.4740993");
  });

  it("keeps parseInt-style leading-digit parsing and the invalid-input fallback", () => {
    expect(toXLM("100abc")).toBe("0.0000100");
    expect(toXLM("abc")).toBe("0.0000000");
    expect(toXLM("")).toBe("0.0000000");
  });
});

describe("safeFormat edge cases (#1068)", () => {
  /** Grouping separators are locale-dependent, so compare the numeric value. */
  const asNumber = (formatted: string) => Number(formatted.replace(/[^0-9.-]/g, ""));

  it.each([
    ["0", 0],
    ["1", 1],
    ["1000000", 1000000],
    ["0.0000001", 0],
    ["-100", -100],
    ["1234.5678", 1234.5678],
  ])("formats %s without throwing and keeps its value", (input, expected) => {
    const formatted = safeFormat(input);

    expect(formatted).toMatch(/[.,]\d{2,4}$/);
    expect(asNumber(formatted)).toBeCloseTo(expected, 5);
  });

  it("keeps at least two and at most four fraction digits for very large values", () => {
    const formatted = safeFormat("1234567890123");

    expect(formatted).toMatch(/[.,]\d{2,4}$/);
    expect(asNumber(formatted)).toBeCloseTo(1234567890123, 0);
  });

  it("still falls back to 0.00 for blank and non-numeric input", () => {
    expect(safeFormat("")).toBe("0.00");
    expect(safeFormat("not-a-number")).toBe("0.00");
  });
});

describe("xlmToStroops", () => {
  it("converts whole and fractional XLM amounts to stroops", () => {
    expect(xlmToStroops("1")).toBe("10000000");
    expect(xlmToStroops("0.0000001")).toBe("1");
    expect(xlmToStroops("100.5")).toBe("1005000000");
  });

  it("keeps amounts beyond Number.MAX_SAFE_INTEGER exact", () => {
    expect(xlmToStroops("9007199254740993")).toBe("90071992547409930000000");
  });

  it("rejects malformed, negative, and over-precise amounts", () => {
    expect(xlmToStroops("-1")).toBeNull();
    expect(xlmToStroops("1.12345678")).toBeNull();
    expect(xlmToStroops("abc")).toBeNull();
    expect(xlmToStroops("")).toBeNull();
  });
});

describe("edge cases: special characters, emoji, RTL text, and very long strings (#1263)", () => {
  const VALID_ADDRESS =
    "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";
  const utf8Encoder = new TextEncoder();
  const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

  /** Verifies a string contains no broken UTF-16 surrogates or invalid UTF-8 sequences. */
  function expectWellFormedUtf8(value: string) {
    expect(utf8Decoder.decode(utf8Encoder.encode(value))).toBe(value);
  }

  describe("truncateAddress & truncateAddressResponsive edge cases", () => {
    const LONG_ASCII = `G${"A".repeat(1498)}Z`; // 1,500 chars
    const LONG_EMOJI = "🚀".repeat(1000); // 1,000 code points (2,000 UTF-16 units)
    const LONG_ARABIC = "م".repeat(1200); // 1,200 RTL Arabic code points
    const LONG_MIXED = "!@مرحبا🚀".repeat(200); // 1,600 code points

    it.each([
      ["ASCII special characters and punctuation", "!@#$%^&*()_+-=[]{}|;':\",./<>?~\\"],
      ["HTML/script-like special characters", "<script>alert(\"xss\")</script>"],
      ["currency and typographic symbols", "€£¥©™•§¶†‡°±×÷€£¥©™"],
      ["control and zero-width characters", "addr\twith\nlines\u200Bzero\u200Dwidth\0tail"],
      ["4-byte emoji sequence", "😀🎉🚀🌟💎🔥🌈🎯🏆👑💰🪙"],
      ["ZWJ family emoji sequence", "👨‍👩‍👧‍👦👨‍👩‍👧‍👦"],
      ["Arabic RTL text", "مرحبا بالعالم في شبكة ستيلار سوروبان"],
      ["Hebrew RTL text", "שלום עולם מרשת סטלאר סורובאן החדשה"],
      ["mixed LTR/RTL text with BiDi markers", "\u200FInvoice #42 - فاتورة رقم ٤٢\u200E"],
      ["very long ASCII string (1500 chars)", LONG_ASCII],
      ["very long emoji string (1000 code points)", LONG_EMOJI],
      ["very long Arabic RTL string (1200 chars)", LONG_ARABIC],
      ["very long mixed special/RTL/emoji string (1600 code points)", LONG_MIXED],
    ])("truncates %s safely without splitting code points", (_label, input) => {
      const chars = Array.from(input);
      expect(chars.length).toBeGreaterThan(10);

      const truncated = truncateAddress(input);
      expect(Array.from(truncated)).toHaveLength(13); // 6 + "..." + 4
      expect(truncated).toBe(
        `${chars.slice(0, 6).join("")}...${chars.slice(-4).join("")}`,
      );
      expectWellFormedUtf8(truncated);

      const compact = truncateAddressResponsive(input, { compact: true });
      expect(Array.from(compact)).toHaveLength(9); // 3 + "..." + 3
      expect(compact).toBe(
        `${chars.slice(0, 3).join("")}...${chars.slice(-3).join("")}`,
      );
      expectWellFormedUtf8(compact);
    });

    it("truncates 1000+ char strings cleanly with custom bounds", () => {
      const longStr = `GSTART${"X".repeat(2000)}END999`;
      expect(truncateAddress(longStr, 6, 6)).toBe("GSTART...END999");
      expect(truncateAddressResponsive(longStr, { start: 10, end: 6 })).toBe(
        "GSTARTXXXX...END999",
      );
    });
  });

  describe("utf8ByteLength & truncateToUtf8ByteLength memo edge cases", () => {
    const MEMO_MAX_BYTES = 28;

    it.each([
      ["ASCII punctuation & special chars", "!@#$%^&*()_+-=[]{}|;':\",.<>/?~\\", 31],
      ["currency and typographic symbols", "€£¥©™•§¶†‡°±×÷€£¥©™", 45],
      ["control & zero-width characters", "memo\twith\nlines\u200Bzero\u200Dwidth\0extra-text", 41],
      ["emoji memo", "🚀🌟💎🔥✨🎯🌈⚡🎉🏆", 38],
      ["ZWJ family emoji", "👨‍👩‍👧‍👦👨‍👩‍👧‍👦", 50],
      ["regional flag emoji", "🇳🇬🇺🇸🇯🇵🇩🇪🇧🇷", 40],
      ["Arabic RTL memo", "مرحبا بالعالم في شبكة ستيلار سوروبان", 67],
      ["Hebrew RTL memo", "שלום עולם מרשת סטלאר סורובאן החדשה", 63],
      ["mixed LTR/RTL memo with BiDi markers", "\u200FInvoice #42 - فاتورة رقم ٤٢\u200E", 44],
      ["1500-char ASCII string", "a".repeat(1500), 1500],
      ["1000-emoji string", "🚀".repeat(1000), 4000],
      ["1200-char Arabic RTL string", "م".repeat(1200), 2400],
      ["1600-code-point mixed special/RTL/emoji string", "!@مرحبا🚀".repeat(200), 3200],
    ])(
      "measures and truncates %s within the 28-byte memo limit",
      (_label, input, expectedBytes) => {
        expect(utf8ByteLength(input)).toBe(expectedBytes);

        const truncated = truncateToUtf8ByteLength(input, MEMO_MAX_BYTES);
        expect(utf8ByteLength(truncated)).toBeLessThanOrEqual(MEMO_MAX_BYTES);
        expect(input.startsWith(truncated)).toBe(true);
        expectWellFormedUtf8(truncated);
      },
    );

    it("preserves exact expected output for long ASCII, emoji, and RTL strings", () => {
      expect(truncateToUtf8ByteLength("a".repeat(1500), 28)).toBe("a".repeat(28));
      expect(truncateToUtf8ByteLength("🚀".repeat(1000), 28)).toBe("🚀".repeat(7));
      expect(truncateToUtf8ByteLength("م".repeat(1200), 28)).toBe("م".repeat(14));
      expect(truncateToUtf8ByteLength("ש".repeat(1200), 28)).toBe("ש".repeat(14));
    });
  });

  describe("validateStellarAddress & decodeMuxedAccount edge cases", () => {
    it.each([
      ["special characters in G-prefixed string", `G!@#$%^&*()_+-=[]{}|;':",./<>?~\\${"A".repeat(24)}`],
      ["HTML injection payload", "<script>alert(1)</script>"],
      ["emoji inside address", `G🚀${"A".repeat(54)}`],
      ["Arabic RTL text", "مرحبا بالعالم في ستيلار"],
      ["Hebrew RTL text", "שלום עולם מסטלאר"],
      ["valid address prefixed with RTL override marker", `\u202E${VALID_ADDRESS}`],
      ["valid address suffixed with zero-width space", `${VALID_ADDRESS}\u200B`],
      ["valid address containing newline", `${VALID_ADDRESS.slice(0, 28)}\n${VALID_ADDRESS.slice(28)}`],
      ["very long G-prefixed string (1500+ chars)", `G${"A".repeat(1500)}`],
      ["very long M-prefixed string (1500+ chars)", `M${"A".repeat(1500)}`],
      ["repeated valid address (1120 chars)", VALID_ADDRESS.repeat(20)],
    ])("safely rejects %s", (_label, input) => {
      expect(validateStellarAddress(input)).toBe(false);
      expect(decodeMuxedAccount(input)).toBeNull();
    });
  });

  describe("friendlyError, safeFormat, and xlmToStroops edge cases", () => {
    it.each([
      ["emoji-only string", "🚀🔥💎"],
      ["Arabic RTL text", "رصيد غير كافٍ"],
      ["Hebrew RTL text", "יתרה לא מספיקה"],
      ["special symbols", "!@#$%^&*()<>?/{}[]"],
      ["very long non-numeric string (1500 chars)", "x".repeat(1500)],
    ])("handles %s gracefully in safeFormat, xlmToStroops, and friendlyError", (_label, input) => {
      expect(safeFormat(input)).toBe("0.00");
      expect(xlmToStroops(input)).toBeNull();
      expect(friendlyError(input)).toBe(
        "Something went wrong while invoking the contract. Please try again.",
      );
    });

    it("still classifies known error codes embedded inside very long strings with emoji and RTL text", () => {
      const longError = `${"🚀مرحبا ".repeat(200)} op_underfunded ${"!@#".repeat(200)}`;
      expect(longError.length).toBeGreaterThan(1000);
      expect(friendlyError(longError)).toBe(
        "Insufficient balance to submit this transaction. Add more XLM and try again.",
      );
    });
  });
});
