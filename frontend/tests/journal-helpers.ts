/** Look up toolbar actions and full-row buttons by their accessible names. */
export function journalButton(root: ParentNode, name: string) {
  return [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) =>
      (button.getAttribute("aria-label") ?? button.textContent?.trim()) ===
      name,
  );
}
export function journalPage(root: ParentNode, id: string) {
  return [
    ...root.querySelectorAll<HTMLButtonElement>("#marquee-navigation button"),
  ].find(
    (button) =>
      button.textContent?.trim().toLowerCase().replaceAll(" ", "-") === id,
  );
}
