/**
 * Copying a row's text. A failed write is not a user-visible error, so it only reaches the
 * console, like the message actions' copy.
 */
export function copyToolText(text: string): void {
  void navigator.clipboard.writeText(text).catch((error: unknown) => {
    console.error("[renderer] navigator.clipboard.writeText failed", error);
  });
}
