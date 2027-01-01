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

## What counts

Species only. Subspecies count as their species. Hybrids, "sp." entries and escapees don't count.
Records that eBird reviewers later reject may still be counted here.

## Privacy

Only hotspots keep their name, exact position and eBird link. Other locations are rounded to about 10 km and not named, because they may be someone's home. The underlying checklists are still public on eBird.

## Testing

`python tests/test_update.py` runs the updater against a pretend eBird server.
