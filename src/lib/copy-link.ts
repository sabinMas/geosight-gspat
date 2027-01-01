/** Copies a link and says, in words for the screen, how it went. */
export async function copyLink(
  url: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined,
): Promise<{ tone: "info" | "warning"; message: string }> {
  try {
    if (!clipboard) throw new Error("No clipboard here.");
    await clipboard.writeText(url);
    return { tone: "info", message: "Link copied" };
  } catch {
    return {
      tone: "warning",
      message: "Couldn't copy the link. Copy the address from the top of your browser instead.",
    };
  }
}
