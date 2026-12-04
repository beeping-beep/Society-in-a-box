# Society in a Box

The league table app for Irish golf societies.

Live page: https://societyinabox.netlify.app/

- `index.html`: the sales page
- `demo/`: the Fairway Fellas demo (sample data, view only)

## Netlify version

- `site/`: what Netlify serves (sales page, demo, the app at `/s/<society>`, and `/admin/`)
- `netlify/functions/`: society data, organiser PIN login, admin
- Society data lives in Netlify Blobs (store `societies`), never in this repo.
- The admin key is the `ADMIN_KEY` environment variable on Netlify.

## Course library

`site/courses.json` is the shared list of course cards organisers can pick from (Setup → Course cards → Choose from the library).
Each entry: `id`, `name`, `tees`, `county`, `par` (18), `si` (18, each 1–18 once). Check it with `python3 tools/check_courses.py` before pushing.
