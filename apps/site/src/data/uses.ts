/**
 * The site's use-case pages, one per job people search for.
 * Each page's buttons open the app's guided trace set up for the job: `app`
 * is a use in apps/app/src/lib/uses.ts (a test there checks every one exists).
 */
export type UsePage = {
  /** The page's path. */
  href: string
  /** Short, for menus and the footer. */
  label: string
  /** The app link that opens the guide set up for this job. */
  app: string
}

const guide = (use: string) => `/app/?guide=${use}`

export const USE_PAGES = {
  cricut: { href: '/cricut/', label: 'Cricut and vinyl', app: guide('cricut') },
  sticker: { href: '/cricut/#stickers', label: 'Stickers with a cut line', app: guide('sticker') },
  laser: { href: '/laser-cutting/', label: 'Laser cutting', app: guide('laser') },
  plotter: { href: '/single-line-svg/', label: 'Pen plotters', app: guide('plotter') },
  screen: { href: '/screen-printing/', label: 'Screen printing', app: guide('screen-print') },
  blurry: { href: '/blurry-logo-to-vector/', label: 'Blurry logos', app: guide('blurry-logo') },
} satisfies Record<string, UsePage>

/** The footer's Uses column and the header's menu, in this order. */
export const USE_MENU: UsePage[] = [USE_PAGES.cricut, USE_PAGES.sticker, USE_PAGES.laser, USE_PAGES.plotter, USE_PAGES.screen, USE_PAGES.blurry]
