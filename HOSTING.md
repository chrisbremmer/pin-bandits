# Hosting for friends

One small private server on Fly.io, at `https://<app>.fly.dev`, behind one shared password. It serves the game and runs the parties.

## What it costs

| Part | Price |
| --- | --- |
| Server, 512 MB, awake all month | $3.69 |
| Same server asleep | Storage for its image only, $0.15 per GB a month |
| Data | $0.02 per GB. A first visit is about 6.4 MB |
| Address and HTTPS on `fly.dev` | Included |

Read from [Fly’s price list](https://docs.fly.io/about/pricing) in December 2026 for the `iad` region. Check it before you rely on it. That page states no spending cap.

## Go live

`app` in `fly.toml` is both the name and the address. Names are shared by everyone on Fly, so change it if yours is taken.

1. Make an account and add a card. This opens a browser.

   ```sh
   fly auth signup
   ```

2. Reserve the name. Nothing runs yet.

   ```sh
   fly apps create pin-bandits
   ```

3. Choose the password friends will type, 8 characters or more. It is stored as a Fly secret and never touches this project.

   ```sh
   printf 'Password: '; read -rs P; printf %s "$P" | fly secrets set PARTY_PASSWORD=- --stage -a pin-bandits; unset P
   ```

4. Check the settings, then put it online.

   ```sh
   fly config validate --strict
   fly deploy --ha=false
   ```

`--ha=false` matters. Rooms live in one server’s memory, so a second server would split friends between two sets of rooms.

## Good to know

- **Who can get in:** anyone with the link and the password. Each device asks once and remembers for 180 days. Wrong guesses are limited.
- **Sleep:** the server sleeps after a few quiet minutes and wakes on the next visit. Fly saves its memory, so open rooms normally survive. They do not survive an update, and Fly does not promise to keep the saved copy. Antes in a lost room are refunded.
- **Balances** stay in each browser. Chips from `localhost` or the offline file do not move to the new address.
- **Without a password** the hosted copy refuses to start.

## Later

| To | Run |
| --- | --- |
| Put out a new version | `fly deploy --ha=false` |
| Change the password and sign everyone out | Step 3 without `--stage` |
| See what it is doing | `fly status` and `fly logs` |
| Turn it off for now | `fly scale count 0` |
| Remove it for good | `fly apps destroy pin-bandits` |

## Settings

| Variable | Meaning |
| --- | --- |
| `PARTY_PASSWORD` | Puts the whole site behind this password |
| `PARTY_PRIVATE` | Refuse to start without that password |
| `PARTY_PROXY_HEADER` | The header your host puts the visitor’s address in. Leave it unset unless a proxy sets it |
| `PARTY_HOSTS` | Extra addresses to answer on, such as your own domain |
