import { act, cleanup, render, screen } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastContext, ToastService } from "./ToastContext";
import { ToastContextProvider } from "./ToastContextProvider";

const DURATION = 5000;

function renderToastService(): ToastService {
  let service: ToastService | null = null;

  function ServiceReader() {
    service = useContext(ToastContext);
    return null;
  }

  render(
    <ToastContextProvider duration={DURATION}>
      <ServiceReader />
    </ToastContextProvider>,
  );

  if (!service) {
    throw new Error("ToastContext is not provided");
  }
  return service;
}

function advance(milliseconds: number) {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

function isVisible(title: string) {
  return screen.queryByRole("heading", { name: title }) !== null;
}

describe("ToastContextProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("keeps a toast that replaces one with the same id for its full duration", () => {
    const toast = renderToastService();

    act(() => toast.show({ id: "form", title: "Incomplete Form" }));
    advance(4000);
    act(() => toast.show({ id: "form", title: "Server Error" }));

    expect(isVisible("Incomplete Form")).toBe(false);
    advance(DURATION - 1);
    expect(isVisible("Server Error")).toBe(true);
    advance(1);
    expect(isVisible("Server Error")).toBe(false);
  });

  it("keeps a toast shown again after hide() for its full duration", () => {
    const toast = renderToastService();

    act(() => toast.show({ id: "form", title: "Incomplete Form" }));
    advance(4000);
    act(() => toast.hide("form"));
    expect(isVisible("Incomplete Form")).toBe(false);
    act(() => toast.show({ id: "form", title: "Server Error" }));

    advance(DURATION - 1);
    expect(isVisible("Server Error")).toBe(true);
    advance(1);
    expect(isVisible("Server Error")).toBe(false);
  });

  it("hides a replaced toast by its id", () => {
    const toast = renderToastService();

    act(() => toast.show({ id: "form", title: "Incomplete Form" }));
    act(() => toast.show({ id: "form", title: "Server Error" }));
    act(() => toast.hide("form"));

    expect(isVisible("Server Error")).toBe(false);
  });

  it("runs the timers of toasts without an id separately", () => {
    const toast = renderToastService();

    act(() => toast.show({ title: "First" }));
    advance(4000);
    act(() => toast.show({ title: "Second" }));

    advance(1000);
    expect(isVisible("First")).toBe(false);
    expect(isVisible("Second")).toBe(true);
    advance(4000);
    expect(isVisible("Second")).toBe(false);
  });
});
