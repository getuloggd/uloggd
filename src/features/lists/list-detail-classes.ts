/**
 * The column a list's page sits in, a tierlist's and an edition of awards'
 * too, and their loading states: the page column's gutters (12px on a
 * phone, 24px from 621px, 32px from 1024px) and its 20px top
 * (`pageColumnClass`), so the page opens where every other page does. They
 * wore `.social-page`, whose 32px top (28px below 1024px, 22px on a phone)
 * an unlayered rule holds, which put a list's title 21px lower than
 * Settings' at 1440px. A plain module, so the server pages and the client
 * skeletons both read it.
 */
export const listDetailPageClass =
  "w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";
