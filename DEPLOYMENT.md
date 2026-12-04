# Deploy TinyBOS to Cloudflare Pages

TinyBOS is a static Vite site. Its build uses the committed FAA and OpenStreetMap extracts to compile both scene quality tiers with Node. The build and runtime need no GDAL, geographic source downloads, credentials, Functions or application backend.

## Git integration

In **Cloudflare → Workers & Pages → Create application → Pages → Connect to Git**, authorize the Cloudflare GitHub app for only `douglastkaiser/tinybos` and choose that repository.

| Pages setting | Value |
| --- | --- |
| Project name | `tinybos`, or the available name you choose |
| Framework preset | None |
| Production branch | `main` |
| Root directory | Repository root |
| Build command | `corepack pnpm install --frozen-lockfile && corepack pnpm build` |
| Build output directory | `apps/web/dist` |
| Environment variable in Production **and** Preview | `SKIP_DEPENDENCY_INSTALL=true` |
| Node | `24.22.3` through the committed `.node-version` |
| Package manager | `pnpm@11.25.0` through the root `package.json` |

Use build image v3. Corepack reads the pinned pnpm version when it executes the build command. Enable automatic production deployments and set **Preview branch** to **All non-production branches** under the project's build settings. Pushing a pull request branch then creates its own Pages preview and places the deploy status/URL on the GitHub commit or pull request. GitHub Actions independently runs the tests against a locally served production build. Branches introduced before the Git integration is connected may need another push to trigger a preview.

If the first Pages Git build fails during checkout, check whether the log reports an object format mismatch. TinyBOS uses Git SHA-256. GitHub Actions selects that format explicitly. If the Pages integration cannot fetch it, the same `apps/web/dist` output can be uploaded through the Pages Direct Upload workflow while Git integration compatibility is resolved. Production and PR deploys through Git integration require the initial checkout to pass.

Before attaching the domain, open the project’s `*.pages.dev` deployment on a WebGL-enabled browser. Verify the prototype loads, the scene can be moved, demo aircraft can be selected, and `/favicon.svg` and `/social.jpg` return successfully. Verify `/?quality=low` and a pull request preview as well. The preview is public by default. If private access is required, configure Cloudflare Access for the preview deployments before sharing them.

## Direct Upload from GitHub Actions

TinyBOS uses Git SHA-256. If native Pages checkout fails to fetch its commit, leave the Git connection in place and disable production and preview builds under Pages branch control after verifying the Actions deployment. The existing TinyBOS checks workflow uploads the verified static output to the same Pages project through Wrangler. Set the TinyBOS repository Actions variable `CLOUDFLARE_ACCOUNT_ID` and the Actions secret `CLOUDFLARE_API_TOKEN`. Limit the token to **Account → Cloudflare Pages → Edit** for the hosting account.

A successful run on `main` uploads to the production branch. A successful same-repository PR run uploads to `pr-<number>` and includes the deployment URL in its Actions summary. Fork PRs run the checks without receiving deployment credentials. The workflow can also be dispatched from `main` for a production rebuild. Apply the preview and production `pages.dev` Access policies before enabling uploads.

## Connect the Namecheap domain

1. Add `tinybos.com` as a Cloudflare zone in the **same** Cloudflare account as the Pages project. Compare the imported DNS records with Namecheap and preserve any mail, verification or existing service records.
2. If the domain already uses DNSSEC, follow Cloudflare's migration guidance to remove the old DS record before changing nameservers and re-enable DNSSEC after Cloudflare becomes authoritative.
3. In **Namecheap → Domain List → Manage → Nameservers**, select **Custom DNS**. Replace the existing nameservers with the **two exact nameservers Cloudflare assigns to this zone**. Namecheap remains the registrar.
4. When Cloudflare marks the zone Active, go to **Workers & Pages → TinyBOS → Custom domains → Set up a custom domain**, enter `tinybos.com`, and activate it. Let Pages create its DNS record. Resolve any conflicting apex records before activating.
5. Wait for Pages to show Active and for HTTPS to complete. Verify both the main page and the preview URL, then confirm that the rendered content says **Demo traffic**. If `www` is desired, add `www.tinybos.com` and redirect it to the apex using a Cloudflare redirect rule.

[Pages build image](https://developers.cloudflare.com/pages/configuration/build-image/) · [Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/) · [Custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)

To roll back, promote a previous production deployment from the Pages **Deployments** tab. The static assets for each version are content hashed and published with their matching HTML.
