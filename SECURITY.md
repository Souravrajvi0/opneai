# Security policy

The evaluation release 0.1.x receives security fixes. This independent project is not affiliated with any AI provider.

Until a repository owner supplies a dedicated private security contact, use the hosting repository's private vulnerability reporting feature if enabled. Do not post secrets or exploitable details in public issues. Repository owners must configure and test a private reporting channel before publishing a supported release.

Report affected versions, impact, a minimal reproduction and proposed mitigation without real credentials. Maintainers should acknowledge reports within seven days and agree on coordinated disclosure.

## Threat model

Mock/replay must never initiate live provider calls. Only explicitly configured endpoint origins/path prefixes are intercepted; unmatched configured requests fail closed. Unrelated global traffic passes through. Isolated `mock.fetch` rejects unconfigured URLs. Constructing the library does not modify HTTP handlers. One global owner is enforced; stop/reset restores handlers and aborts pending simulated work.

This is not an egress firewall. Raw sockets, previously cached HTTP functions and custom transports may bypass interception. Do not run untrusted application code under the assumption that MockMind blocks all networking. Prefer explicitly injected transports for isolation.

Recording is an explicit trust boundary: it requires a supplied transport and `allowLive: true`, forwards application-supplied credentials and can incur charges. Redirects are disabled on recording requests. Custom transports must respect Request URL, abort and redirect semantics. Responses are fully buffered before sanitized atomic fixture persistence; use bounded live responses. No automatic credential discovery occurs.

Built-in redaction handles known secret keys and common text formats. Use custom redaction for arbitrary secrets and PII, and inspect fixtures before sharing. Callbacks receive original request data. History/fixtures are redacted, but cannot promise detection of every arbitrary secret in prose. Test logs produced by SDKs/application callbacks are outside this library's control.

Fixtures are local trusted test artifacts. Atomic exclusive writes prevent replacement but do not protect against a malicious local account or symlink manipulation of an attacker-controlled fixtures directory. Use a private trusted directory with hard-link support. The local server is unauthenticated, localhost by default, and for development only. Do not expose it to untrusted networks.

No telemetry, install-time scripts, automatic environment collection or background processes are included. Dev dependencies may have their own build/install scripts; shipped package scripts do not run on install.
