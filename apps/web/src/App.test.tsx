import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { App } from "./App.tsx";

vi.mock("./supabase.ts", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
}));

test("a signed-out visitor sees the sign-in form", async () => {
  render(<App />);
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeDefined();
});
