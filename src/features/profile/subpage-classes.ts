/**
 * The frame of the pages under a profile (Conexões, Os números, a year's
 * recap) and of their placeholder (`ProfileSubpageSkeleton`): the page
 * column's gutters and top (`pageColumnClass`), so their `PageHeader` opens
 * where Settings', Arcade's and Moderação's do. They wore `.social-page`,
 * whose 32px top (28px on a tablet, 22px on a phone) put their titles 8 to
 * 12px under the others'; that stylesheet rule beats any utility, so the
 * class is not on them. `profile-subpage` stays as a hook.
 */
export const profileSubpageClass =
  "profile-subpage w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";
