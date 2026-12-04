# Society in a Box

The league table app for Irish golf societies.

Live page: https://beeping-beep.github.io/Society-in-a-box/

- `index.html`: the sales page
- `demo/`: the Fairway Fellas demo (sample data, view only)

## Netlify version

- `site/`: what Netlify serves (sales page, demo, the app at `/s/<society>`, and `/admin/`)
- `netlify/functions/`: society data, organiser PIN login, admin
- Society data lives in Netlify Blobs (store `societies`), never in this repo.
- The admin key is the `ADMIN_KEY` environment variable on Netlify.
