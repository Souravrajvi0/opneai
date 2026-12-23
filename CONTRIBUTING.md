# Contributing

Use Node.js 20+ and pnpm 9.15.9. Fork the repository, create a focused branch and install with `pnpm install --frozen-lockfile`.

Before a pull request, run `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm test`, `pnpm coverage`, `pnpm check:exports` and `pnpm check:pack`. Build before CLI tests. Run `node scripts/benchmark.mjs` for transport changes. Tests must work without provider credentials or internet; loopback servers are allowed. Never commit recordings containing sensitive information.

Public API changes need documentation and meaningful tests. Provider logic belongs in adapters, not the engine. An adapter implements `id`, `baseURLs`, `parse` and `render`; pass it through `endpoints` to register it. Verify supported shapes against official references and use installed SDKs offline. Include full SSE lifecycle and tool argument tests. Prefer established interception facilities over replacing networking infrastructure.

Report expected/actual behavior, a minimal reproduction, Node/SDK versions, OS and redacted diagnostics. Do not attach credentials, private prompts or sensitive fixtures. Use the security process for vulnerabilities.

The package name is provisional. Before publication choose an available independent identity with `pnpm rename <name>`, update repository/bugs/homepage/maintainer metadata to real values, review dependency licenses, run the full CI matrix and inspect the generated tarball. Publication is a separate maintainer action; this repository does not automatically publish.
