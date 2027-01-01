/** Copies some text. False when the browser has no clipboard or refuses. */
export async function copyText(
  text: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined,
): Promise<boolean> {
  try {
    if (!clipboard) return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies a link and says, in words for the screen, how it went. */
export async function copyLink(
  url: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined,
): Promise<{ tone: "info" | "warning"; message: string }> {
  return (await copyText(url, clipboard))
    ? { tone: "info", message: "Link copied" }
    : {
        tone: "warning",
        message: "Couldn't copy the link. Copy the address from the top of your browser instead.",
      };
}
