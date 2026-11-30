/**
 * Whether the screen asks for less motion (#808). In a browser it is the person's own
 * "reduce motion" setting. In the app, the table, the TV and the controller are a show on the
 * room's screens, and the computer's setting is about its own desktop: managed PCs often switch
 * Windows' animation effects off. So the app's show surfaces ignore it; a table that should stay
 * calm says so itself (`table.intro: "fade"`).
 */
export function asksCalm(): boolean {
  if ((window as { __MRS_SHELL__?: boolean }).__MRS_SHELL__) return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
