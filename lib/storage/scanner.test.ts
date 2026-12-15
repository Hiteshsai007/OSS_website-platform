import { describe, expect, it } from "vitest";
import { scanBuffer } from "@/lib/storage/scanner";

const EICAR = new TextEncoder().encode(
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!+H*",
);

describe("scanBuffer", () => {
  it("detects the EICAR test signature", () => {
    const result = scanBuffer(EICAR);
    expect(result.status).toBe("infected");
    expect(result.signature).toBe("EICAR-STANDARD-ANTIVIRUS-TEST-FILE");
    expect(result.scanner).toBe("builtin-signature-v1");
  });

  it("detects provider denylist signatures", () => {
    const result = scanBuffer(new TextEncoder().encode("payload"), {
      denySignatures: ["payload"],
    });
    expect(result.status).toBe("infected");
    expect(result.signature).toBe("payload");
  });

  it("returns clean for ordinary content", () => {
    const result = scanBuffer(new TextEncoder().encode("%PDF-1.7 clean"));
    expect(result).toEqual({
      status: "clean",
      scanner: "builtin-signature-v1",
      signature: null,
    });
  });
});
