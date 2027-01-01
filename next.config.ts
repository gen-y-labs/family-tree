import type { NextConfig } from "next";

const commitSha = process.env.COMMIT_SHA ?? "";
if (!/^[0-9a-f]{40}$/.test(commitSha)) {
  throw new Error("COMMIT_SHA must be the full 40-character SHA of the commit being built.");
}

const dataDir = process.env.DATA_DIR ?? "data";

const nextConfig: NextConfig = {
  // The sign-in route needs the SHA at run time, when build-only settings are gone.
  env: { COMMIT_SHA: commitSha },
  outputFileTracingIncludes: {
    "/**": [`./${dataDir}/tree.json`, `./${dataDir}/invites.json`],
  },
};

export default nextConfig;
