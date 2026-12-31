# TunHub Native Validator Protocol (`THV1`)

Exact wire contract verified from `/home/cybercat/AntiRKN/packages/core_runtime/lib/src/{native_worker,config_validator}.dart`.

## Binary Discovery Order
1. Explicit CLI flag / env var (`TUNHUB_MIHOMO_BIN`, `TUNHUB_CONCORD_BIN`)
2. `~/.local/opt/tunhub/lib/tunhub-mihomo` and `~/.local/opt/tunhub/lib/tunhub-concord`
3. `~/AntiRKN/build/mihomo/linux/tunhub-mihomo`, `~/AntiRKN/build/concord/linux/tunhub-concord`
4. `~/TunHub/build/mihomo/linux/tunhub-mihomo`, `~/TunHub/build/concord/linux/tunhub-concord`
5. Graceful unavailable fallback (`status: "unavailable", code: "runtime_unavailable"`)

## Process Invocation
- Create a private temporary directory `tempDir` (cleaned up on completion/timeout).
- Spawn `<workerBin> <tempDir>` with `workingDirectory: tempDir` and minimal clean environment:
  - For `tunhub-mihomo`: `GOMEMLIMIT=192MiB`
  - For `tunhub-concord`: empty environment
- Never inherit unrelated secrets from parent env.
- Timeout: <= 26 seconds; cap stdout at 16384 bytes; drain stderr.

## `THV1` Stdin Frame Format
Write raw binary frame to stdin, then close stdin:
```
magic:         4 bytes ASCII "THV1" (0x54 0x48 0x56 0x31)
yamlLen:       u32 big-endian
yamlBytes:     UTF-8 YAML bytes (max 262144 bytes)
resourceCount: u32 big-endian
For each resource (key = provider path/name as requested, value = raw bytes):
  nameLen:     u32 big-endian
  nameBytes:   UTF-8 bytes
  dataLen:     u32 big-endian
  dataBytes:   raw bytes
```

## Response JSON (stdout, exit code 0)
```json
{
  "status": "valid" | "invalid" | "incomplete",
  "code": "valid" | "invalid_yaml" | "unsupported_yaml" | "input_limit" | "core_failure" | "isolation_unavailable" | "external_dependency" | "core_rejected" | "provider_content" | "provider_rejected",
  "hash": "<sha256 hex of yamlBytes>",
  "version": "1.19.34" | "0.1.1",
  "revision": "<git sha>",
  "resourcesHash": "<optional sha256>",
  "path": "<optional path e.g. proxies[0], rules[3], rule-providers>"
}
```
Verify `response.hash == sha256Hex(yamlBytes)`.

## Two-Step `provider_content` Flow (Opt-in Only!)
- By default (`fetchProviders = false`): do NOT make outbound network requests. If worker returns `code: "provider_content"`, return `status: "incomplete", code: "provider_content"` honestly (or use already-cached local provider files if present).
- When `fetchProviders = true` (explicit user click):
  - Parse `rule-providers` (max 16 entries, `type: http`, no `header`/`proxy`, `https://` only, no userinfo).
  - Resolve DNS and **reject all non-public IPs** (loopback, RFC1918, CGNAT 100.64/10, link-local, multicast, IPv6 ULA/link-local) before connecting (SSRF protection).
  - Cap download size (e.g. 8 MiB per provider), save atomically into `~/.cache/tunhub-config-studio/providers/<sha256-of-url>.bin` + metadata JSON, key resources by `provider.path` (or relative path as expected by worker), and replay `THV1` frame once.
