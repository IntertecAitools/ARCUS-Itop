/**
 * Where full-screen overlays (dialogs, the guided tour) are portalled to.
 *
 * Not `document.body`: the design tokens are scoped to the `[data-public-theme]`
 * wrapper (styles/public-theme.css), so an overlay outside it would lose the
 * theme's colours, radii and fonts. Not inline either: a `position: fixed`
 * overlay rendered inside an ancestor with `backdrop-filter`, `transform` or
 * `filter` (the top bar's `backdrop-blur-xl`, for one) is fixed to that
 * ancestor instead of the viewport, and gets clipped to it. The theme wrapper
 * has none of those, so `fixed inset-0` there covers the whole screen.
 */
export function overlayHost(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-public-theme]') ?? document.body;
}
