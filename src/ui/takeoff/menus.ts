// v0.16: menus / popovers that are open now (UI rule 6). The drawing's key handlers are on the window and
// registered first, so they see Esc before any menu: they ask anyMenuOpen() and leave the key alone.
// (its own module, with no imports: the drawing imports it, and so do tests that run without a window)
const openMenus: (() => void)[] = [];
/** a menu / popover has opened; call the returned function when it closes (once) */
export function menuOpened(): () => void {
  const off = () => { const i = openMenus.indexOf(off); if (i >= 0) openMenus.splice(i, 1); };
  openMenus.push(off);
  return off;
}
/** is a menu / popover open (Esc closes it, nothing behind it sees the key) */
export const anyMenuOpen = () => openMenus.length > 0;
/** v0.24 is this one (what menuOpened returned) the last opened: Esc closes that one only, not the menu it was opened from */
export const isTopMenu = (off: () => void) => openMenus[openMenus.length - 1] === off;
