/**
 * The Admins table's columns (User, Role, Brand access, Status, Actions), shared by the header
 * (admin-list.tsx) and every row (AdminRow in page.tsx) so they line up. Status and Actions are
 * fixed widths: an "auto" column would be sized separately in the header and in each row.
 * Written out in full so Tailwind finds the class.
 */
export const ADMIN_COLUMNS = "md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.2fr)_8.5rem_19.5rem]";
