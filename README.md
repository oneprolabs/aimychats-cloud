# AIMyChats Cloud Skill

Read chat to-dos, existing reports, and events in an authorized Devify
personal space. Copy a setup prompt from Devify to connect an agent.

The [setup guide](SETUP.md) covers both the Codex npm installer and native
MCP setup for clients such as WorkBuddy. The installer requires Node.js 20+
and accepts the Devify connection code through private standard input.

## Release

Run `npm ci`, `npm test`, and `npm pack --dry-run` in this directory.
Keep the package version and the Skill metadata version in sync.
After configuring npm Trusted Publishing for `publish-aimychats-cloud.yml`,
push a tag such as `aimychats-cloud-v0.1.0` to publish a matching version.
The test and deployment workflows for Devify run independently.
