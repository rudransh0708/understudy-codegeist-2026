# Understudy

Finds the work only one person understands, and plans cover before anyone's out. Forge app for
Jira, Confluence and Rovo, built for Atlassian Codegeist 2026.

**Status:** Step 1A in progress. The only module is a Jira project page, "Understudy (spike)",
that runs Teamwork Graph curated queries and shows row counts, paging and timings. No product
features yet.

## Getting started

Requires Node.js 24 and the Forge CLI (`npm install -g @forge/cli@latest`), logged in with
`forge login`.

```sh
npm install
forge register understudy        # once: writes the real app ID into manifest.yml
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira -e development
npm run tunnel                   # optional: live reload + logs
```

The app requests Teamwork Graph (`read:graph:*`) scopes, so installing it needs an **organization
admin**. After a scope change, run `forge deploy` and then `forge install --upgrade`.

## Development

```sh
npm run build       # tsc over src/ (what Forge bundles)
npm run lint        # eslint
npm run typecheck   # tsc over src + tests
npm test            # vitest
npm run format      # prettier
```

`seed` and `reset` are placeholders until Step 1B. See [CLAUDE.md](CLAUDE.md) for project rules
and the folder map.

## License

[MIT](LICENSE)
