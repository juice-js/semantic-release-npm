import { execa as defaultExeca } from "execa";

/**
 * Check whether `<name>@<version>` exists on the registry, using npm's own registry and auth configuration.
 *
 * @returns {Promise<boolean>} `true` if the version exists, `false` if it does not (or if the check could not be completed).
 */
export default async function (
  npmrc,
  { name },
  version,
  registry,
  { cwd, env, logger },
  { execa = defaultExeca } = {}
) {
  try {
    const { stdout } = await execa(
      "npm",
      ["view", `${name}@${version}`, "version", "--userconfig", npmrc, "--registry", registry],
      { cwd, env, preferLocal: true }
    );
    // `npm view` prints every matching version, one per line, when the spec matches a range; an exact version prints itself.
    return String(stdout)
      .split(/\r?\n/)
      .some((line) => line.trim() === version);
  } catch (error) {
    // E404 means "not on the registry". Anything else (network, auth) is inconclusive: report "not published"
    // and let `npm publish` decide, so that a failing check never hides a real release.
    if (!/E404|404 Not Found/i.test(`${error.stderr || ""}${error.stdout || ""}${error.message || ""}`)) {
      logger.warn(`Could not check whether ${name}@${version} is published: ${error.shortMessage || error.message}`);
    }
    return false;
  }
}
