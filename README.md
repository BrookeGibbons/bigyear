# Big Year 2027 Comp

A leaderboard built from the group's public eBird checklists. GitHub looks for new checklists every 3 hours and republishes the site.

## Set it up (about 10 minutes)

1. Get a free eBird key at https://ebird.org/api/keygen. Keep it private: eBird doesn't allow sharing keys, so never put it in a file here.
2. Create a **public** GitHub repository. Before pushing anything:
   - **Settings > Secrets and variables > Actions > New repository secret**: name it `EBIRD_KEY` and paste your key.
   - **Settings > Pages > Source**: choose **GitHub Actions**.
3. Check the `ebirdName` values in `config.json` (see below), then push this folder to the `main` branch, including the hidden `.github` folder.
4. Open the **Actions** tab and watch "Update leaderboard". When it finishes, it shows the site's address.
5. Open the log for "Collect checklists from eBird". The last lines list how many checklists it found for each person.

Add `?demo` to the site's address to see it with made-up data.

## People (`config.json`)

`ebirdName` must be the name shown on that person's eBird checklists, **not** their username. Capitals don't matter.
Leave it as `""` until you know it, so that a stranger with the same name isn't counted.
`profile` makes their name on the leaderboard link to their eBird profile. Ask each person to open their own profile on eBird and send you the address, which looks like `https://ebird.org/profile/MTIzNDU2`. eBird only shows profiles to people who are logged in.
When you add someone, the next runs go back to 1 January for them. That takes many requests, so add people as early as you can: later in the year it could take days to catch up.

## The Trips tab

People add their own trips on the site. They're stored by a small Google script (`trips-script/Code.gs`), not in this repository, and need a group code to read or change.
- `tripsUrl` in `config.json` is the script's web address, ending in `/exec`.
- The `TRIPS_CODE` secret is the same group code that's in the script.
- If you change the script, use **Deploy > Manage deployments > Edit > New version**, so the address stays the same.
- All trips together use at most 90 requests per run, and the next run carries on.

You can still add trips by hand, as below.

## Overseas trips

Western Australia is checked thoroughly, and the other states more lightly. eBird limits how many requests it answers, so overseas places aren't checked at all unless you list them. Please list trips as they come up:

    "trips": [{"code": "ID", "from": "2027-05-01", "to": "2027-05-14"}]

`code` is the region code in the address of its eBird page (`ID` is Indonesia, `US-CA` is California). For a trip to a busy eastern state, such as `AU-NSW`, adding it here makes the check more thorough.
If the trip is already over, run **Actions > Update leaderboard > Run workflow** with enough days to reach back to it.
Christmas Island (`CX`), Cocos (`CC`) and Norfolk Island (`NF`) are separate from Australia in eBird, so add those as trips too.

## A checklist is missing

- It may be hidden in eBird, or the person's name may not be public.
- It was entered late. Each run checks the last 3 days, and once each Monday the last 14. For anything older, run the workflow with more days.
- It was shared, and eBird listed only one observer. Credit it by hand:

      "extraChecklists": [{"id": "S123456789", "person": "Brooke Gibbons"}]

## eBird's request limit

If the log says "too many requests (error 429)", eBird is asking us to slow down. The run saves what it has and stops, and a later run carries on. Don't keep pressing **Run workflow**, as that makes it worse.
Each run sends at most 200 requests, about one every 1.5 seconds. Please don't raise that without asking eBird.

## What counts

Species only. Subspecies count as their species. Hybrids, "sp." entries and escapees don't count.
Records that eBird reviewers later reject may still be counted here.

## eBird's terms and privacy

The site publishes summaries only: first-seen dates, totals, and a map of areas about 50 km wide. It never publishes checklist records, locations, times or IDs, because eBird doesn't allow its data to be republished in its original form.
The checklists the updater works from are kept in GitHub's private build cache, never in the repository. If that cache is ever lost, the next runs start again from 1 January and catch up over several days.

Keep the site non-commercial, keep the eBird credit in the footer, and don't share the key. These summaries carry the same terms as the data they came from:
- https://www.birds.cornell.edu/home/ebird-api-terms-of-use/
- https://www.birds.cornell.edu/home/ebird-data-access-terms-of-use/

## Photos

Each new species gets one photo from iNaturalist, looked up once. Only photos licensed for reuse are used, and tapping one shows the photographer and licence. Species with no suitable photo show a blank square and are tried again after 30 days.

## Testing

`python tests/test_update.py` runs the updater against a pretend eBird server.
