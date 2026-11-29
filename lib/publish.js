import path from "path";
import { execa as defaultExeca } from "execa";
import isPublished from "./is-published.js";
import getRegistry from "./get-registry.js";
import getChannel from "./get-channel.js";
import getReleaseInfo from "./get-release-info.js";

// `deps.execa` is an injection point for tests.
export default async function (npmrc, { npmPublish, pkgRoot }, pkg, context, { execa = defaultExeca } = {}) {
  const {
    cwd,
    env,
    stdout,
    stderr,
    lastRelease,
    logger,
  } = context;
  if(!lastRelease) {
    logger.log("No release, skipping publish");
    return false;
  }
  const { version, channel } = lastRelease;
  if (npmPublish !== false && pkg.private !== true) {
    const basePath = pkgRoot ? path.resolve(cwd, pkgRoot) : cwd;
    const registry = getRegistry(pkg, context);
    const distTag = getChannel(channel);
    logger.log(`Use release version ${version}`);

    const checkContext = { cwd, env, logger };

    if (await isPublished(npmrc, pkg, version, registry, checkContext, { execa })) {
      logger.log(`${pkg.name}@${version} is already published on ${registry}, skipping publish`);
      return false;
    }

    logger.log(`Publishing version ${version} to npm registry on dist-tag ${distTag}`);
    const result = execa(
      "npm",
      ["publish", basePath, "--userconfig", npmrc, "--tag", distTag, "--registry", registry],
      { cwd, env, preferLocal: true }
    );
    result.stdout.pipe(stdout, { end: false });
    result.stderr.pipe(stderr, { end: false });
    try {
      await result;
    } catch (error) {
      // A slow registry can answer E403 for a version a previous attempt just published.
      // Treat it as a skip only if the registry now confirms the version.
      if (
        /E403|403 Forbidden/i.test(`${error.stderr || ""}${error.message || ""}`) &&
        (await isPublished(npmrc, pkg, version, registry, checkContext, { execa }))
      ) {
        logger.log(`${pkg.name}@${version} was published concurrently on ${registry} (E403), skipping publish`);
        return false;
      }
      throw error;
    }

    logger.log(`Published ${pkg.name}@${version} to dist-tag @${distTag} on ${registry}`);

    return getReleaseInfo(pkg, context, distTag, registry);
  }

  logger.log(
    `Skip publishing to npm registry as ${npmPublish === false ? "npmPublish" : "package.json's private property"} is ${
      npmPublish !== false
    }`
  );

  return false;
}
