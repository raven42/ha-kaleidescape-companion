import { expect, vi } from "vitest";

/** Follow the same disclosure used by a keyboard or touch user. */
export async function chooseLibraryPage(library: Element, label: string) {
  const root = library.shadowRoot!;
  root.querySelector<HTMLButtonElement>("#app-menu-button")!.click();
  const navigation = root.querySelector<HTMLElement>("#marquee-navigation")!;
  await vi.waitFor(() => expect(navigation.hidden).toBe(false));
  const destination = [...navigation.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === label,
  );
  expect(destination?.disabled).toBe(false);
  destination!.click();
}
