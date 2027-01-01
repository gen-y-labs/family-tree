import { getServerSession } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import Home from "@/app/page";
import { readInvites, readTree } from "@/lib/data";

vi.mock("next-auth", async (original) => ({ ...(await original<object>()), getServerSession: vi.fn() }));
vi.mock("@/lib/data", () => ({ readTree: vi.fn(), readInvites: vi.fn() }));

describe("pages without a session (criterion 1)", () => {
  beforeEach(() => vi.mocked(getServerSession).mockResolvedValue(null));

  it.each([
    ["app/page.tsx", Home],
    ["app/admin/page.tsx", AdminPage],
  ])("%s redirects to /signin without reading any data file", async (_name, page) => {
    await expect(page()).rejects.toMatchObject({ digest: expect.stringContaining(";/signin;") });
    expect(readTree).not.toHaveBeenCalled();
    expect(readInvites).not.toHaveBeenCalled();
  });
});
