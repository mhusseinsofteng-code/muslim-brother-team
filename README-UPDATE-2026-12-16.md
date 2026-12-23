# Muslim Brother Team – UI update

This update adds shared Arabic/Turkish/English language selection across the home, login, registration, admin, and donor pages. The selected language is stored in browser localStorage and is applied on page navigation. Admin and donor dynamic table content is refreshed when the language changes.

The login screen has a refreshed responsive visual style, animated card/background accents, interactive buttons and focus states, and a show/hide password control. Reduced-motion preferences are respected.

## Apply
1. Stop the running server.
2. Make a backup copy of your current project folder and `data/team.db`.
3. Extract this ZIP.
4. From the extracted project folder, run `npm install` if needed, then `npm start`.
5. Test Arabic, Turkish, and English on the home page, login, registration, admin dashboard, and donor portal. Navigate between pages to verify the selected language remains active.

The SQLite database is intentionally not included in this updated archive, so an older database cannot overwrite your latest accounts. Before starting the updated project, copy your current `data/team.db` from the working project into the new project’s `data` folder. Keep a separate backup first.


## Visual, about, and public financial impact update
- Added a dedicated About page and shared footer with clearly labelled placeholder contact details.
- Added a public aggregate endpoint that returns only approved total and no donor identity fields.
- Added USD conversion capture at the moment an administrator approves a non-USD donation. The admin must enter the USD value of one unit of the original currency; the rate and converted amount are stored permanently with the donation. USD donations use a rate of 1.
- Admin dashboard now displays approved USD total, monthly approved USD totals, and original/USD-equivalent values in the donation log.
- Existing approved donations from before this update have no trustworthy historical FX rate. They are intentionally excluded from the USD aggregate and flagged for administrator review rather than guessing a conversion rate. The admin can enter the historical rate from the donation row to include each one.

Before applying, back up the project folder and `data/team.db`. The database migration adds nullable columns and preserves existing records.

## Premium emerald-and-gold redesign and campaign release
- Reworked the public visual system around emerald green, warm gold, and ivory, with larger typography, more generous cards, stronger contrast, and responsive navigation.
- The five primary public pages are Home, Campaigns, Our Impact, About, and Contact. Privacy Policy and FAQ are available from the footer.
- Added campaign management for administrators: create, edit, publish, complete, archive, and delete campaigns. Campaigns with linked donations cannot be deleted; they must be archived.
- Added campaign targets, optional image URLs, start/end dates, progress bars, and approved-donation totals. Public campaign responses contain aggregate totals only.
- Donations can optionally be associated with an active campaign. Campaign totals include only approved donations with a recorded USD conversion.
- Added administrator-managed impact counters for families supported, volunteers, and completed projects. Empty counters remain hidden publicly; enter only figures verified by the team.
- Added a three-step donation explainer, privacy policy page, FAQ page, and consistent five-page navigation.
- Contact details are intentionally shown as pending official details, not fabricated contact channels.

## Upgrade notes
1. Stop the old server and keep the original project folder as a backup.
2. Extract this archive into a new folder.
3. Run `npm install` and then `npm run admin:create` to create a fresh administrator if you are not copying an existing database.
4. Run `npm start`.
5. Existing databases are migrated automatically when the server starts. If you want to keep the current administrator and existing records, copy the existing `data/team.db` into the new project's `data` folder before first launch. If you want a clean start, do not copy the old database and create a new administrator.
6. In the admin dashboard, add campaigns and enter verified impact counters. Do not enter estimated or invented beneficiary/volunteer numbers.

The project archive does not contain `data/team.db`, passwords, or account records.

## Centralized language selection and source formatting
- Arabic, Turkish, and English dictionaries now live in `public/js/translations.js` as the single translation source.
- `public/js/app.js` loads that dictionary and continues to provide shared helpers (`api`, `showMessage`, and `money`).
- Language selection is available on the homepage only. The selected language is saved in browser `localStorage` and automatically applied on the other pages, including the correct RTL/LTR direction.
- JavaScript, CSS, and HTML source files have been reformatted for readability without intentionally changing existing business logic or visual styling.
