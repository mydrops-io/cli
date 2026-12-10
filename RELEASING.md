# Releasing `mydrops`

No npm token is stored anywhere. Once trusted publishing is set up on npmjs.com, pushing a tag is the whole release and nothing is published from a laptop. Agents and scripts never publish: the owner does.

## Every release

1. Take the tool contract of the commit that is live on https://mydrops.io: in the MyDrops codebase at that commit, run its `agent-contract:update` script, copy the `tools.contract.json` it writes to `test/fixtures/tools.contract.json` here, and run `npm test`. `test/cli/contract.test.ts` names each tool or input the CLI has no command or flag for: add it to `src/args.ts`, `src/commands.ts` and `src/tools.ts` before going on.
   In `CHANGELOG.md`, add and date the entry: `## 0.3.0 (DD/MM/YYYY)`. Set the same version in `package.json`, `package-lock.json` (its first two `"version"` fields) and `src/version.ts` (a test fails if they differ). Commit and push. CI must be green.
2. Check it from a clean copy of `main`, since a working folder may hold changes that are not committed. Clone into your temp folder, never next to the other repositories:

   ```bash
   cd "$(node -p "require('os').tmpdir()")"
   git clone https://github.com/mydrops-io/cli mydrops-cli-release && cd mydrops-cli-release
   npm ci
   npm run release:check -- --gate <path to the leak gate script>
   ```

   It compiles the checks with the tests, so Node 20 or later is enough (the same as for the package). It runs the leak gate, the whole suite and the build, then checks the version, the changelog entry and the files the package would publish. Go on only when it ends with "is ready".
3. Tag and push:

   ```bash
   git tag -a v0.3.0 -m "mydrops 0.3.0" && git push origin v0.3.0
   ```

   The release workflow runs the tests and checks again, publishes to npm with provenance, and creates the GitHub release from the changelog entry. A version already on npm is not published again; the GitHub release is still created.
4. Check: `npm view mydrops version`, and `npx -y --prefer-online mydrops@0.3.0 --version` (npx caches, and `--prefer-online` avoids a stale "no matching version").
5. Delete the clone: `cd .. && rm -rf mydrops-cli-release`.

## Until trusted publishing is set up

The workflow cannot publish yet, so the owner publishes by hand from the clone of step 2, before step 3:

```bash
npm publish --access public --ignore-scripts --auth-type=web
```

npm opens a browser page to approve with the owner's passkey. `--ignore-scripts` skips `prepublishOnly`, which `release:check` has already run.

To set up trusted publishing, once: on npmjs.com open the `mydrops` package, Settings, Trusted publishing, and add GitHub Actions with organization `mydrops-io`, repository `cli`, workflow `release.yml`. From then on, skip the manual publish.
