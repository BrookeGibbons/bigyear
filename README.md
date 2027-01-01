# Big Year 2027 Comp

A leaderboard built from the group's public eBird checklists. GitHub collects new checklists every evening and republishes the site.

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
When you add someone, the next run goes back to 1 January for them.

## Overseas trips

Australia is always checked. Checking every country each day would put too much load on eBird, so list trips as they come up:

    "trips": [{"code": "ID", "from": "2027-05-01", "to": "2027-05-14"}]

`code` is the region code in the address of its eBird page (`ID` is Indonesia, `US-CA` is California).
If the trip is already over, run **Actions > Update leaderboard > Run workflow** with enough days to reach back to it.
Christmas Island (`CX`), Cocos (`CC`) and Norfolk Island (`NF`) are separate from Australia in eBird, so add those as trips too.

## A checklist is missing

- It may be hidden in eBird, or the person's name may not be public.
- It was entered late. Each run checks the last 3 days, and Monday evening's checks 14. For anything older, run the workflow with more days.
- It was shared, and eBird listed only one observer. Credit it by hand:

      "extraChecklists": [{"id": "S123456789", "person": "Brooke Gibbons"}]

## An update is slow

A run usually takes a few minutes, and Mondays take longer. The log shows its progress. After 30 minutes it saves what it has, and the next run carries on from there.

## What counts

Species only. Subspecies count as their species. Hybrids, "sp." entries and escapees don't count.
Records that eBird reviewers later reject may still be counted here.

## eBird's terms and privacy

The site publishes summaries only: first-seen dates, totals, and a map of areas about 50 km wide. It never publishes checklist records, locations, times or IDs, because eBird doesn't allow its data to be republished in its original form.
The checklists the updater works from are kept in GitHub's private build cache, never in the repository. If that cache is ever lost, the next runs start again from 1 January and catch up over several evenings.

Keep the site non-commercial, keep the eBird credit in the footer, and don't share the key. These summaries carry the same terms as the data they came from:
- https://www.birds.cornell.edu/home/ebird-api-terms-of-use/
- https://www.birds.cornell.edu/home/ebird-data-access-terms-of-use/

## Testing

`python tests/test_update.py` runs the updater against a pretend eBird server.
