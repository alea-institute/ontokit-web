/**
 * U14 — per-project ladder configuration (R6, R11; KTD8).
 *
 * The consequential control here is auto-accept: switching it on means
 * trusted contributors' suggestions merge themselves. It ships off, and the
 * section has to keep saying so.
 */

import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQueryClient } from "@/__tests__/helpers/renderWithProviders";
import type { ProjectTrustSettings } from "@/lib/api/trust";

vi.mock("@/lib/api/trust", () => ({
  trustApi: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
  },
}));

import { trustApi } from "@/lib/api/trust";
import { TrustLadderSection } from "@/components/projects/TrustLadderSection";

const mockedGet = trustApi.getSettings as unknown as ReturnType<typeof vi.fn>;
const mockedUpdate = trustApi.updateSettings as unknown as ReturnType<typeof vi.fn>;

function settings(overrides: Partial<ProjectTrustSettings> = {}): ProjectTrustSettings {
  return {
    trust_promotion_threshold: 5,
    auto_accept_enabled: false,
    auto_accept_quiet_days: 7,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGet.mockResolvedValue(settings());
});

describe("TrustLadderSection", () => {
  it("renders nothing for a member who cannot manage the project", () => {
    const { container } = renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage={false} />,
    );
    expect(container.innerHTML).toBe("");
    expect(mockedGet).not.toHaveBeenCalled();
  });

  it("shows the current threshold and an auto-accept switch that starts off", async () => {
    renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage />,
    );

    const threshold = (await screen.findByLabelText(
      /Accepted suggestions to become trusted/,
    )) as HTMLInputElement;
    expect(threshold.value).toBe("5");

    const autoAccept = screen.getByRole("checkbox", {
      name: /Merge trusted contributors' suggestions automatically/,
    }) as HTMLInputElement;
    expect(autoAccept.checked).toBe(false);

    // The quiet-period field is inert until auto-accept is on.
    expect((screen.getByLabelText(/Quiet period/) as HTMLInputElement).disabled).toBe(true);
  });

  it("says plainly that AI and untrusted work never auto-merges", async () => {
    renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage />,
    );
    expect(
      await screen.findByText(/never merged this way — they always wait for a\s+human/),
    ).toBeDefined();
  });

  it("saves only after an edit, and PATCHes only the touched settings", async () => {
    const user = userEvent.setup();
    mockedUpdate.mockResolvedValue(settings({ auto_accept_enabled: true }));
    renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage />,
    );

    const save = (await screen.findByRole("button", {
      name: /Save trust settings/,
    })) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    await user.click(
      screen.getByRole("checkbox", {
        name: /Merge trusted contributors' suggestions automatically/,
      }),
    );
    expect((screen.getByLabelText(/Quiet period/) as HTMLInputElement).disabled).toBe(false);
    expect(save.disabled).toBe(false);

    await user.click(save);

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(
        "p1",
        { auto_accept_enabled: true },
        "tok",
      ),
    );
    expect(await screen.findByRole("status")).toBeDefined();
  });

  it("preserves edits made while a save is pending", async () => {
    const user = userEvent.setup();
    let resolveUpdate: (value: ProjectTrustSettings) => void = () => {};
    mockedUpdate.mockImplementation(
      () =>
        new Promise<ProjectTrustSettings>((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage />,
    );

    await user.click(
      await screen.findByRole("checkbox", {
        name: /Merge trusted contributors' suggestions automatically/,
      }),
    );
    await user.click(screen.getByRole("button", { name: /Save trust settings/ }));

    const threshold = screen.getByLabelText(
      /Accepted suggestions to become trusted/,
    ) as HTMLInputElement;
    await user.clear(threshold);
    await user.type(threshold, "9");

    await act(async () => {
      resolveUpdate(settings({ auto_accept_enabled: true }));
    });

    await waitFor(() => expect(threshold.value).toBe("9"));
    expect(
      (screen.getByRole("button", { name: /Save trust settings/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    expect(mockedUpdate).toHaveBeenCalledWith(
      "p1",
      { auto_accept_enabled: true },
      "tok",
    );
  });

  it("surfaces a load failure instead of showing empty controls", async () => {
    mockedGet.mockRejectedValue(new Error("nope"));
    renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage />,
    );
    expect(
      await screen.findByText(/Couldn't load the contribution trust settings/),
    ).toBeDefined();
  });

  it("can retry after a load failure", async () => {
    const user = userEvent.setup();
    mockedGet.mockRejectedValueOnce(new Error("nope")).mockResolvedValueOnce(settings());
    renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage />,
    );

    await user.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByLabelText(/Accepted suggestions to become trusted/)).toBeDefined();
    expect(mockedGet).toHaveBeenCalledTimes(2);
  });

  it("reports a failed save rather than pretending it landed", async () => {
    const user = userEvent.setup();
    mockedUpdate.mockRejectedValue(new Error("nope"));
    renderWithQueryClient(
      <TrustLadderSection projectId="p1" accessToken="tok" canManage />,
    );

    await user.click(
      await screen.findByRole("checkbox", {
        name: /Merge trusted contributors' suggestions automatically/,
      }),
    );
    await user.click(screen.getByRole("button", { name: /Save trust settings/ }));

    expect(await screen.findByRole("alert")).toBeDefined();
  });

  it("will not save a cleared or out-of-range threshold, and says why", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TrustLadderSection projectId="p1" accessToken="tok" canManage />);
    const threshold = await screen.findByLabelText(/Accepted suggestions to become trusted/);
    const save = screen.getByRole("button", { name: /Save trust settings/ }) as HTMLButtonElement;

    for (const value of ["", "0", "101", "2.5"]) {
      await user.clear(threshold);
      if (value) await user.type(threshold, value);
      expect(save.disabled).toBe(true);
      expect(threshold.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByText("Enter a whole number from 1 to 100.")).toBeDefined();
    }

    await user.clear(threshold);
    await user.type(threshold, "12");
    expect(save.disabled).toBe(false);
    expect(threshold.getAttribute("aria-invalid")).toBeNull();
    await user.click(save);
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith("p1", { trust_promotion_threshold: 12 }, "tok"));
  });

  it("will not save a quiet period outside 1 to 90 days", async () => {
    const user = userEvent.setup();
    mockedGet.mockResolvedValue(settings({ auto_accept_enabled: true }));
    renderWithQueryClient(<TrustLadderSection projectId="p1" accessToken="tok" canManage />);
    const days = await screen.findByLabelText(/Quiet period/);
    await user.clear(days);
    await user.type(days, "91");
    expect((screen.getByRole("button", { name: /Save trust settings/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Enter a whole number of days from 1 to 90.")).toBeDefined();
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it("lets an admin save after turning auto-accept off over a bad quiet period", async () => {
    const user = userEvent.setup();
    mockedGet.mockResolvedValue(settings({ auto_accept_enabled: true }));
    mockedUpdate.mockResolvedValue(settings({ auto_accept_enabled: false }));
    renderWithQueryClient(<TrustLadderSection projectId="p1" accessToken="tok" canManage />);
    const days = (await screen.findByLabelText(/Quiet period/)) as HTMLInputElement;
    await user.clear(days);
    await user.type(days, "0");
    const save = screen.getByRole("button", { name: /Save trust settings/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    await user.click(
      screen.getByRole("checkbox", {
        name: /Merge trusted contributors' suggestions automatically/,
      }),
    );

    // The disabled field no longer blocks the save or shows an error.
    expect(days.disabled).toBe(true);
    expect(days.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText("Enter a whole number of days from 1 to 90.")).toBeNull();
    expect(save.disabled).toBe(false);

    await user.click(save);
    // The bad value never reaches the server, and the field shows the stored one.
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith("p1", { auto_accept_enabled: false }, "tok"),
    );
    await waitFor(() => expect(days.value).toBe("7"));
  });

  it("does not count a bad quiet period behind a disabled switch as a change", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TrustLadderSection projectId="p1" accessToken="tok" canManage />);
    const autoAccept = await screen.findByRole("checkbox", {
      name: /Merge trusted contributors' suggestions automatically/,
    });
    await user.click(autoAccept);
    const days = screen.getByLabelText(/Quiet period/);
    await user.clear(days);
    await user.type(days, "0");
    await user.click(autoAccept);
    // Auto-accept is back to its stored value and the quiet period is ignored,
    // so nothing is left to save.
    expect((screen.getByRole("button", { name: /Save trust settings/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("still blocks a bad quiet period once auto-accept is back on", async () => {
    const user = userEvent.setup();
    mockedGet.mockResolvedValue(settings({ auto_accept_enabled: true }));
    renderWithQueryClient(<TrustLadderSection projectId="p1" accessToken="tok" canManage />);
    const days = await screen.findByLabelText(/Quiet period/);
    await user.clear(days);
    await user.type(days, "0");
    const autoAccept = screen.getByRole("checkbox", {
      name: /Merge trusted contributors' suggestions automatically/,
    });
    await user.click(autoAccept);
    await user.click(autoAccept);
    expect((screen.getByRole("button", { name: /Save trust settings/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Enter a whole number of days from 1 to 90.")).toBeDefined();
  });
});
