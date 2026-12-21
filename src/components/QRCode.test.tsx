import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import QRCodeLib from "qrcode";
import { describe, expect, it, vi } from "vitest";

import { QRCode } from "./QRCode";

vi.mock("qrcode", () => {
  return {
    default: {
      toCanvas: vi.fn((canvas, value, options, callback) => {
        if (typeof callback === "function") {
          callback(null);
        }
        return Promise.resolve();
      }),
      toString: vi.fn(() => Promise.resolve("<svg><rect /></svg>")),
    },
  };
});

describe("QRCode", () => {
  const value = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA";
  let getContextSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Return a dummy context by default in jsdom tests to avoid triggering the null fallback
    getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    getContextSpy.mockRestore();
    vi.clearAllMocks();
  });

  it("renders a canvas element with correct accessibility attributes", () => {
    render(<QRCode value={value} />);
    const canvas = document.querySelector("canvas");
    expect(canvas).toBeInTheDocument();
    expect(canvas).toHaveAttribute("role", "img");
    expect(canvas).toHaveAttribute("aria-label", `QR code for address ${value}`);
  });

  it("renders the label text below the canvas when label is provided", () => {
    render(<QRCode value={value} label={value} />);
    expect(screen.getByText(value)).toBeInTheDocument();
  });

  it("does not render label text when label prop is omitted", () => {
    const { container } = render(<QRCode value={value} />);
    // There should be no <figcaption> label element
    expect(container.querySelector("figcaption")).not.toBeInTheDocument();
  });

  it("renders a fallback when getContext returns null", () => {
    getContextSpy.mockReturnValue(null);
    const { container } = render(<QRCode value={value} />);
    expect(container.querySelector("canvas")).not.toBeInTheDocument();
    expect(screen.getByText("Unable to generate QR code")).toBeInTheDocument();
    expect(screen.getByText(value)).toBeInTheDocument();
  });

  it("renders a fallback when QRCodeLib.toCanvas calls back with an error", () => {
    vi.mocked(QRCodeLib.toCanvas).mockImplementationOnce((canvas, val, options, callback) => {
      if (typeof callback === "function") {
        callback(new Error("Rendering failed"));
      }
      return Promise.resolve();
    });

    const { container } = render(<QRCode value={value} />);
    expect(container.querySelector("canvas")).not.toBeInTheDocument();
    expect(screen.getByText("Unable to generate QR code")).toBeInTheDocument();
    expect(screen.getByText(value)).toBeInTheDocument();
  });

  it("shows an error for values longer than 2953 characters and skips rendering", () => {
    const longValue = "A".repeat(2954);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = render(<QRCode value={longValue} />);

    expect(screen.getByText("Value too long for QR code")).toBeInTheDocument();
    expect(screen.getByText("Use a shorter value (2953 characters max).")).toBeInTheDocument();
    expect(container.querySelector("canvas")).not.toBeInTheDocument();
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
    expect(QRCodeLib.toCanvas).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /download qr code/i })).not.toBeInTheDocument();

    warn.mockRestore();
  });

  it("renders with a default size of 160 (canvas is present at any size)", () => {
    render(<QRCode value={value} size={160} />);
    expect(document.querySelector("canvas")).toBeInTheDocument();
  });

  describe("size validation", () => {
    it("warns and skips drawing when size is 0", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext");

      render(<QRCode value={value} size={0} />);

      expect(warn).toHaveBeenCalledWith("[QRCode] size must be > 0");
      expect(getContext).not.toHaveBeenCalled();

      warn.mockRestore();
      getContext.mockRestore();
    });

    it("warns and skips drawing when size is negative", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext");

      render(<QRCode value={value} size={-10} />);

      expect(warn).toHaveBeenCalledWith("[QRCode] size must be > 0");
      expect(getContext).not.toHaveBeenCalled();

      warn.mockRestore();
      getContext.mockRestore();
    });

    it("does not leave a loading spinner running for an invalid size", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      const { container } = render(<QRCode value={value} size={0} />);

      expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();

      warn.mockRestore();
    });

    it("does not warn for a valid size", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      render(<QRCode value={value} size={120} />);

      expect(warn).not.toHaveBeenCalledWith("[QRCode] size must be > 0");

      warn.mockRestore();
    });
  });

  it("accepts a className on the outer wrapper", () => {
    const { container } = render(<QRCode value={value} className="my-qr" />);
    const wrapper = container.firstElementChild;
    expect(wrapper?.classList.contains("my-qr")).toBe(true);
  });

  it("exposes the canvas to assistive tech as an image", () => {
    render(<QRCode value={value} />);
    const img = screen.getByRole("img");
    expect(img.tagName).toBe("CANVAS");
  });

  it("uses ariaLabel as the accessible name when provided", () => {
    render(<QRCode value={value} ariaLabel="QR code to receive funds" />);
    expect(
      screen.getByRole("img", { name: "QR code to receive funds" }),
    ).toBeInTheDocument();
  });

  it("falls back to the label for the accessible name", () => {
    render(<QRCode value={value} label={value} />);
    expect(screen.getByRole("img", { name: value })).toBeInTheDocument();
  });

  it("defaults the accessible name to include the address", () => {
    render(<QRCode value={value} />);
    expect(screen.getByRole("img", { name: `QR code for address ${value}` })).toBeInTheDocument();
  });

  it("renders an outer <figure> element", () => {
    const { container } = render(<QRCode value={value} />);
    expect(container.firstElementChild?.tagName).toBe("FIGURE");
  });

  it("renders <figcaption> when label is provided", () => {
    const { container } = render(<QRCode value={value} label={value} />);
    expect(container.querySelector("figcaption")).toBeInTheDocument();
  });

  it("calls clearRect on the canvas context when value changes", () => {
    const clearRectMock = vi.fn();
    getContextSpy.mockReturnValue({
      clearRect: clearRectMock,
    } as unknown as CanvasRenderingContext2D);

    const mockToCanvas = vi.mocked(QRCodeLib.toCanvas);
    mockToCanvas.mockImplementation(((...args: unknown[]) => {
      const canvas = args[0] as HTMLCanvasElement;
      const ctx = canvas.getContext("2d");
      if (ctx && typeof (ctx as { clearRect: (...args: unknown[]) => void }).clearRect === "function") {
        (ctx as { clearRect: (...args: unknown[]) => void }).clearRect(0, 0, 0, 0);
      }
      const callback = args[3] as (err: Error | null) => void;
      if (typeof callback === "function") {
        callback(null);
      }
      return Promise.resolve();
    }) as typeof QRCodeLib.toCanvas);

    const { rerender } = render(<QRCode value="OLD_VALUE" />);
    clearRectMock.mockClear();

    rerender(<QRCode value="NEW_VALUE" />);
    expect(clearRectMock).toHaveBeenCalled();
  });

  it("logs a warning when size is 0 or less", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<QRCode value={value} size={0} />);
    expect(warnSpy).toHaveBeenCalledWith(
      "QRCode size must be greater than 0, got",
      0,
    );
    warnSpy.mockRestore();
  });

  describe("accessible description (#953)", () => {
    it("links a visually-hidden description to the canvas", () => {
      render(<QRCode value={value} description="Scan to receive funds." />);
      const img = screen.getByRole("img");
      const describedBy = img.getAttribute("aria-describedby");

      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)).toHaveTextContent(
        "Scan to receive funds.",
      );
    });

    it("falls back to a generated description when none is provided", () => {
      render(<QRCode value={value} />);
      const img = screen.getByRole("img");
      const describedBy = img.getAttribute("aria-describedby");

      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)).toHaveTextContent(
        new RegExp(`QR code encoding ${value}`),
      );
    });
  });

  describe("download action (#953)", () => {
    it("re-encodes the value as SVG and triggers a download", async () => {
      const createObjectURL = vi.fn(() => "blob:mock-url");
      const revokeObjectURL = vi.fn();
      const originalCreate = URL.createObjectURL;
      const originalRevoke = URL.revokeObjectURL;
      URL.createObjectURL =
        createObjectURL as unknown as typeof URL.createObjectURL;
      URL.revokeObjectURL =
        revokeObjectURL as unknown as typeof URL.revokeObjectURL;

      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});

      render(<QRCode value={value} downloadFileName="my-wallet" />);
      fireEvent.click(
        screen.getByRole("button", { name: /download qr code/i }),
      );

      await waitFor(() => expect(QRCodeLib.toString).toHaveBeenCalled());
      const [, options] = vi.mocked(QRCodeLib.toString).mock.calls[0];
      expect(options).toMatchObject({ type: "svg" });
      expect(createObjectURL).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");

      clickSpy.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    });

    it("does not render the download action when generation failed", () => {
      getContextSpy.mockReturnValue(null);
      render(<QRCode value={value} />);
      expect(
        screen.queryByRole("button", { name: /download qr code/i }),
      ).not.toBeInTheDocument();
    });
  });

  describe("copy action", () => {
    const mockWriteText = vi.fn().mockResolvedValue(undefined);

    beforeEach(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: mockWriteText },
        configurable: true,
        writable: true,
      });
      mockWriteText.mockClear();
    });

    it("shows a copy button next to the QR code", () => {
      render(<QRCode value={value} />);
      expect(
        screen.getByRole("button", { name: /copy value to clipboard/i }),
      ).toBeInTheDocument();
    });

    it("copies the raw value to the clipboard when clicked", async () => {
      render(<QRCode value={value} />);
      fireEvent.click(
        screen.getByRole("button", { name: /copy value to clipboard/i }),
      );
      await waitFor(() => expect(mockWriteText).toHaveBeenCalledWith(value));
      expect(
        screen.getByRole("button", { name: "Address copied" }),
      ).toBeInTheDocument();
    });

    it("uses the label in the copy button's accessible name when provided", () => {
      render(<QRCode value={value} label="Wallet address" />);
      expect(
        screen.getByRole("button", { name: /copy wallet address to clipboard/i }),
      ).toBeInTheDocument();
    });

    it("does not render the copy action when generation failed", () => {
      getContextSpy.mockReturnValue(null);
      render(<QRCode value={value} />);
      expect(
        screen.queryByRole("button", { name: /copy value to clipboard/i }),
      ).not.toBeInTheDocument();
    });
  });
});
