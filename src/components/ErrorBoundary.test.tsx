import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ErrorBoundary } from "./ErrorBoundary";

interface ThrowingComponentProps {
  shouldThrow?: boolean;
  errorMessage?: string;
}

const ThrowingComponent = ({
  shouldThrow = true,
  errorMessage = "Test error!",
}: ThrowingComponentProps) => {
  if (shouldThrow) {
    throw new Error(errorMessage);
  }
  return <div data-testid="child-content">Children rendered successfully</div>;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("ErrorBoundary", () => {
  it("renders children normally when there is no error", () => {
    render(
      <ErrorBoundary>
        <ThrowingComponent shouldThrow={false} />
      </ErrorBoundary>
    );

    expect(screen.getByTestId("child-content")).toBeInTheDocument();
    expect(screen.getByText("Children rendered successfully")).toBeInTheDocument();
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
  });

  it("renders fallback UI when a child component throws during render", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(
      screen.getByText(
        "An unexpected error occurred. You can try reloading the page or resetting the component."
      )
    ).toBeInTheDocument();
    expect(screen.queryByTestId("child-content")).not.toBeInTheDocument();
  });

  it("displays the error message text in the fallback UI", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowingComponent
          shouldThrow={true}
          errorMessage="Custom failed render error"
        />
      </ErrorBoundary>
    );

    expect(screen.getByText("Custom failed render error")).toBeInTheDocument();
  });

  it("clicking Try again resets the boundary and re-renders children", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const TestWrapper = () => {
      const [shouldThrow, setShouldThrow] = useState(true);
      return (
        <div>
          <button onClick={() => setShouldThrow(false)}>Fix Error</button>
          <ErrorBoundary>
            <ThrowingComponent
              shouldThrow={shouldThrow}
              errorMessage="Temporary crash"
            />
          </ErrorBoundary>
        </div>
      );
    };

    render(<TestWrapper />);

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByText("Temporary crash")).toBeInTheDocument();
    expect(screen.queryByTestId("child-content")).not.toBeInTheDocument();

    // Fix the error condition in child component
    fireEvent.click(screen.getByText("Fix Error"));

    // Click 'Try again' to trigger boundary reset()
    const tryAgainBtn = screen.getByRole("button", { name: /try again/i });
    fireEvent.click(tryAgainBtn);

    // Verify children re-rendered
    expect(screen.getByTestId("child-content")).toBeInTheDocument();
    expect(screen.getByText("Children rendered successfully")).toBeInTheDocument();
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
  });

  it("renders 'Reload page' button in the fallback UI", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const originalLocation = window.location;
    const reloadMock = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, reload: reloadMock },
    });

    render(
      <ErrorBoundary>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>,
    );

    const reloadBtn = screen.getByRole("button", { name: /reload page/i });
    expect(reloadBtn).toBeInTheDocument();

    fireEvent.click(reloadBtn);
    expect(reloadMock).toHaveBeenCalledTimes(1);

    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("renders custom fallback prop and passes error and reset function", () => {
    const fallbackSpy = vi.fn().mockImplementation((error, reset) => (
      <div>
        <p>Custom Fallback</p>
        <p>{error.message}</p>
        <button onClick={reset}>Reset Custom</button>
      </div>
    ));

    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary fallback={fallbackSpy}>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(fallbackSpy).toHaveBeenCalled();
    expect(screen.getByText("Custom Fallback")).toBeInTheDocument();
    expect(screen.getByText("Test error!")).toBeInTheDocument();

    const resetBtn = screen.getByText("Reset Custom");
    expect(resetBtn).toBeInTheDocument();

    fireEvent.click(resetBtn);
  });

  it("calls onError callback with error and info when child throws", () => {
    const onErrorSpy = vi.fn();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary onError={onErrorSpy}>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(onErrorSpy).toHaveBeenCalled();
    expect(consoleSpy).not.toHaveBeenCalledWith(
      "[sorokit-ui] Uncaught error:",
      expect.anything(),
      expect.anything()
    );
    const errorArg = onErrorSpy.mock.calls[0][0];
    const infoArg = onErrorSpy.mock.calls[0][1];

    expect(errorArg).toBeInstanceOf(Error);
    expect(errorArg.message).toBe("Test error!");
    expect(infoArg).toHaveProperty("componentStack");
  });

  it("does not call console.error in production mode", () => {
    vi.stubEnv("DEV", false);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(consoleSpy).not.toHaveBeenCalledWith(
      "[sorokit-ui] Uncaught error:",
      expect.anything(),
      expect.anything()
    );
  });

  it("calls onError instead of console.error in production mode when provided", () => {
    vi.stubEnv("DEV", false);
    const onErrorSpy = vi.fn();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary onError={onErrorSpy}>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(consoleSpy).not.toHaveBeenCalledWith(
      "[sorokit-ui] Uncaught error:",
      expect.anything(),
      expect.anything()
    );
    expect(onErrorSpy).toHaveBeenCalled();
  });

  it("logs the original error, its cause, and the failing component in development", () => {
    vi.stubEnv("DEV", true);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = new Error("Original failure");
    let originalError: Error | undefined;

    function NestedFailure(): never {
      originalError = new Error("Nested failure", { cause });
      throw originalError;
    }

    render(
      <ErrorBoundary>
        <div>
          <NestedFailure />
        </div>
      </ErrorBoundary>
    );

    const log = consoleSpy.mock.calls.find(
      ([message]) => message === "[sorokit-ui] Uncaught error:",
    );
    expect(log).toBeDefined();
    expect(log?.[1]).toBe(originalError);
    expect(log?.[1]).toHaveProperty("cause", cause);
    expect(log?.[1]).toHaveProperty(
      "stack",
      expect.stringContaining("NestedFailure"),
    );
    expect(log?.[2]).toHaveProperty(
      "componentStack",
      expect.stringContaining("NestedFailure"),
    );
  });

  it("shows an error id in production without logging the stack (#1064)", () => {
    vi.stubEnv("DEV", false);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(screen.getByTestId("error-id").textContent).toMatch(/^Error #[0-9a-f]{6}$/);
    expect(screen.getByText("Details are hidden in production.")).toBeInTheDocument();
    expect(consoleSpy).not.toHaveBeenCalledWith(
      "[sorokit-ui] Uncaught error:",
      expect.anything(),
      expect.anything(),
      expect.anything()
    );
  });

  it("logs the full stack with the same error id shown in the UI in development (#1064)", () => {
    vi.stubEnv("DEV", true);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    const shownId = screen.getByTestId("error-id").textContent;
    const log = consoleSpy.mock.calls.find(
      ([message]) => message === "[sorokit-ui] Uncaught error:",
    );
    expect(log?.[1]).toHaveProperty("stack");
    expect(log?.[3]).toBe(shownId);
  });

  it("reset key remounts children with fresh state to avoid an error loop", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    let shouldRecoverAfterReset = false;

    const TestComponent = () => {
      if (!shouldRecoverAfterReset) {
        throw new Error("Corrupted child state");
      }

      return <div data-testid="test-content">Mounted successfully</div>;
    };

    render(
      <ErrorBoundary>
        <TestComponent />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();

    const resetBtn = screen.getByRole("button", { name: /try again/i });
    shouldRecoverAfterReset = true;
    fireEvent.click(resetBtn);

    expect(screen.getByTestId("test-content")).toBeInTheDocument();
    expect(screen.getByText("Mounted successfully")).toBeInTheDocument();
  });

  it("calls onRetry when the user clicks try again", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onRetry = vi.fn();

    render(
      <ErrorBoundary onRetry={onRetry}>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(onRetry).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("calls onRetry from a custom fallback's reset callback", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onRetry = vi.fn();

    render(
      <ErrorBoundary
        onRetry={onRetry}
        fallback={(_error, reset) => (
          <button onClick={reset}>Reset Custom</button>
        )}
      >
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByText("Reset Custom"));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("runs onRetry before children re-mount so the retry uses fresh state", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    let clientReady = false;
    const reinitialise = vi.fn(() => {
      clientReady = true;
    });

    const NeedsClient = () => {
      if (!clientReady) throw new Error("Client not initialized");
      return <div data-testid="ready">Client ready</div>;
    };

    render(
      <ErrorBoundary onRetry={reinitialise}>
        <NeedsClient />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(reinitialise).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("ready")).toBeInTheDocument();
  });

  it("clears all error state atomically on retry, no stale error visible", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const TestWrapper = () => {
      const [shouldThrow, setShouldThrow] = useState(true);
      return (
        <div>
          <button onClick={() => setShouldThrow(false)}>Fix Error</button>
          <ErrorBoundary>
            <ThrowingComponent
              shouldThrow={shouldThrow}
              errorMessage="Temporary crash"
            />
          </ErrorBoundary>
        </div>
      );
    };

    render(<TestWrapper />);

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByText("Temporary crash")).toBeInTheDocument();

    // Fix the error and click retry
    fireEvent.click(screen.getByText("Fix Error"));
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    // Error message should be cleared immediately when attempting retry
    expect(screen.queryByText("Temporary crash")).not.toBeInTheDocument();
    expect(screen.getByTestId("child-content")).toBeInTheDocument();
  });

  it("applies scoped container styling when isolate is true", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(
      <ErrorBoundary isolate>
        <ThrowingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    const scopedFallback = container.firstElementChild;

    expect(scopedFallback).toHaveClass("overflow-hidden");
    expect(scopedFallback).toHaveClass("rounded-xl");
    expect(scopedFallback).toHaveClass("border");
    expect(scopedFallback).toHaveClass("min-h-[260px]");
  });

  describe("supportUrl link (#332)", () => {
    it("renders a 'Report this issue' link when supportUrl is provided", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      render(
        <ErrorBoundary supportUrl="https://github.com/Sorokit/ui/issues">
          <ThrowingComponent shouldThrow={true} />
        </ErrorBoundary>
      );

      const link = screen.getByRole("link", { name: /report this issue/i });
      expect(link).toBeInTheDocument();
      expect(link).toHaveAttribute("href", "https://github.com/Sorokit/ui/issues");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });

    it("does not render a 'Report this issue' link when supportUrl is not provided", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      render(
        <ErrorBoundary>
          <ThrowingComponent shouldThrow={true} />
        </ErrorBoundary>
      );

      expect(
        screen.queryByRole("link", { name: /report this issue/i })
      ).not.toBeInTheDocument();
    });
  });

  describe("dev-mode component stack (#332)", () => {
    it("shows the component stack in a <details> element in dev mode", () => {
      vi.stubEnv("DEV", true);
      vi.spyOn(console, "error").mockImplementation(() => {});

      render(
        <ErrorBoundary>
          <ThrowingComponent shouldThrow={true} />
        </ErrorBoundary>
      );

      const details = screen.getByText("Show component stack").closest("details");
      expect(details).toBeInTheDocument();
      const pre = details!.querySelector("pre");
      expect(pre).toBeInTheDocument();
      expect(pre!.textContent).toContain("ThrowingComponent");
    });

    it("does not show the component stack in production mode", () => {
      vi.stubEnv("DEV", false);
      vi.spyOn(console, "error").mockImplementation(() => {});

      render(
        <ErrorBoundary>
          <ThrowingComponent shouldThrow={true} />
        </ErrorBoundary>
      );

      expect(screen.queryByText("Show component stack")).not.toBeInTheDocument();
    });
  });

  describe("copy error details (#953)", () => {
    it("renders a 'Copy error details' button in the fallback UI", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      render(
        <ErrorBoundary>
          <ThrowingComponent shouldThrow={true} />
        </ErrorBoundary>
      );

      expect(
        screen.getByRole("button", { name: /copy error details/i })
      ).toBeInTheDocument();
    });

    it("copies a diagnostics report and confirms with 'Copied!'", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const writeText = vi.fn().mockResolvedValue(undefined);
      const originalClipboard = navigator.clipboard;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText },
      });

      render(
        <ErrorBoundary>
          <ThrowingComponent
            shouldThrow={true}
            errorMessage="Diagnostics boom"
          />
        </ErrorBoundary>
      );

      fireEvent.click(
        screen.getByRole("button", { name: /copy error details/i })
      );

      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      const report = writeText.mock.calls[0][0] as string;
      expect(report).toContain("sorokit-ui error report");
      expect(report).toContain("Diagnostics boom");

      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: /copied!/i })
        ).toBeInTheDocument()
      );

      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: originalClipboard,
      });
    });

    it("keeps the details copyable even when production hides the message", () => {
      vi.stubEnv("DEV", false);
      vi.spyOn(console, "error").mockImplementation(() => {});

      render(
        <ErrorBoundary>
          <ThrowingComponent shouldThrow={true} />
        </ErrorBoundary>
      );

      expect(
        screen.getByRole("button", { name: /copy error details/i })
      ).toBeInTheDocument();
    });
  });

  // Issue #1304: async error catching, state recovery, child error propagation & fallback UI.
  describe("error scenario coverage (issue #1304)", () => {
    it("catches an async error surfaced into render state and invokes onError", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const onError = vi.fn();

      const AsyncFailingChild = () => {
        const [asyncError, setAsyncError] = useState<Error | null>(null);

        useEffect(() => {
          let active = true;
          Promise.reject(new Error("Async network failure")).catch((err: unknown) => {
            if (active) {
              setAsyncError(err instanceof Error ? err : new Error(String(err)));
            }
          });
          return () => {
            active = false;
          };
        }, []);

        if (asyncError) {
          throw asyncError;
        }

        return <div data-testid="async-loading">Loading async data...</div>;
      };

      render(
        <ErrorBoundary onError={onError}>
          <AsyncFailingChild />
        </ErrorBoundary>
      );

      await waitFor(() => {
        expect(screen.getByText("Something went wrong")).toBeInTheDocument();
      });
      expect(screen.getByText("Async network failure")).toBeInTheDocument();
      expect(screen.queryByTestId("async-loading")).not.toBeInTheDocument();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
      expect(onError.mock.calls[0][0].message).toBe("Async network failure");
    });

    it("recovers from an async error when clicking the Try again recovery button", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const onRetry = vi.fn();
      let shouldFailAsync = true;

      const RecoverableAsyncChild = () => {
        const [asyncError, setAsyncError] = useState<Error | null>(null);
        const [data, setData] = useState<string | null>(null);

        useEffect(() => {
          let active = true;
          const req = shouldFailAsync
            ? Promise.reject(new Error("Temporary async outage"))
            : Promise.resolve("Recovered payload");

          req.then(
            (val) => {
              if (active) setData(val);
            },
            (err: unknown) => {
              if (active) {
                setAsyncError(err instanceof Error ? err : new Error(String(err)));
              }
            },
          );
          return () => {
            active = false;
          };
        }, []);

        if (asyncError) {
          throw asyncError;
        }

        return <div data-testid="async-result">{data ?? "Loading..."}</div>;
      };

      render(
        <ErrorBoundary
          onRetry={() => {
            shouldFailAsync = false;
            onRetry();
          }}
        >
          <RecoverableAsyncChild />
        </ErrorBoundary>
      );

      await waitFor(() => {
        expect(screen.getByText("Temporary async outage")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /try again/i }));

      expect(onRetry).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(screen.getByTestId("async-result")).toHaveTextContent("Recovered payload");
      });
      expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
    });

    it("propagates errors from deeply nested child components while isolating siblings", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const onError = vi.fn();

      const DeepChild = () => {
        throw new Error("Deep descendant failure");
      };

      const MiddleWrapper = () => (
        <section>
          <DeepChild />
        </section>
      );

      render(
        <div>
          <div data-testid="unaffected-sibling">Sibling stays mounted</div>
          <ErrorBoundary onError={onError}>
            <div>
              <MiddleWrapper />
            </div>
          </ErrorBoundary>
        </div>
      );

      expect(screen.getByTestId("unaffected-sibling")).toBeInTheDocument();
      expect(screen.getByText("Something went wrong")).toBeInTheDocument();
      expect(screen.getByText("Deep descendant failure")).toBeInTheDocument();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][1].componentStack).toContain("DeepChild");
      expect(onError.mock.calls[0][1].componentStack).toContain("MiddleWrapper");
    });

    it("renders complete default error fallback UI with action controls and optional support link", () => {
      vi.stubEnv("DEV", true);
      vi.spyOn(console, "error").mockImplementation(() => {});

      render(
        <ErrorBoundary supportUrl="https://github.com/Sorokit/ui/issues">
          <ThrowingComponent shouldThrow={true} errorMessage="Fallback UI check" />
        </ErrorBoundary>
      );

      expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
      expect(screen.getByText("Fallback UI check")).toBeInTheDocument();
      expect(screen.getByTestId("error-id").textContent).toMatch(/^Error #[0-9a-f]{6}$/);
      expect(screen.getByRole("button", { name: /copy error details/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /reload page/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /report this issue/i })).toHaveAttribute(
        "href",
        "https://github.com/Sorokit/ui/issues"
      );
    });
  });
});
