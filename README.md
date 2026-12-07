# AIMyChats Cloud Skill

Read chat to-dos, existing reports, and events in an authorized Devify
personal space.

Run `npx @oneprolabs/aimychats-cloud install` with the Codex CLI on
your PATH. The installer reuses an authorized AIMyChats MCP connection or
starts Codex's browser authorization, then installs the Skill. Use
`--url` for a development or self-hosted Devify instance.

For another client, use its native MCP setup or run `install --direct`
with the private configuration path and format. The installer requires
Node.js 20+. See [setup options](SETUP.md).

## Release

Publish `@oneprolabs/aimychats-cloud` from this repository
(`oneprolabs/aimychats-cloud`). Devify serves the installation guide and
Skill for its own instance.

Run `npm ci`, `npm test`, and `npm pack --dry-run` in this directory.
Keep the package version and the Skill metadata version in sync.
After configuring npm Trusted Publishing for `publish-aimychats-cloud.yml`,
push a tag such as `aimychats-cloud-v0.1.1` to publish a matching version.
The test and deployment workflows for Devify run independently.
