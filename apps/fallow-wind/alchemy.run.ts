import { Website } from "@alchemy.run/cloudflare";
import { ownerSiteDefaults } from "@r_masseater/cloudflare-site/path-site";
import { tracedStackProps } from "@r_masseater/cloudflare-site/traced-providers";
import { appNamed } from "@r_masseater/workers-otel/app-name";
import { Stack } from "alchemy";
import { Effect } from "effect";

const APP_NAME = "masseater-dev-fallow-wind";

const { requireAppPrefix } = appNamed(APP_NAME);

const site = Website.StaticSite("FallowWind", {
  ...ownerSiteDefaults(),
  logpush: true,
  routes: [{ pattern: "masseater.dev/fallow-wind*", zoneName: "masseater.dev" }],
});

export default Stack(
  APP_NAME,
  tracedStackProps(),
  Effect.gen(function* stack() {
    const { url } = yield* site;
    yield* requireAppPrefix;
    return { url };
  }),
);
