# TunHub extension packs v1

A pack is a UTF-8 JSON object up to 524,288 bytes. Import stores a validated pack locally. Enabling it edits the current template. To start from a working example, export any built-in pack from **Extensions**.

```json
{
  "schemaVersion": 1,
  "format": "tunhub-extension-pack",
  "id": "team-tools",
  "name": { "en": "Team tools", "ru": "Сервисы команды" },
  "description": { "en": "Route team tools through VPN.", "ru": "Рабочие сервисы через VPN." },
  "domains": [{ "host": "tools.example", "lane": "vpn" }],
  "filter": "(?i)^VLESS-"
}
```

The first five fields are required. Both translations must contain 1–280 plain text characters. IDs and provider names start with an ASCII letter and contain up to 64 ASCII letters, digits, underscores or hyphens. Unknown fields and prototype keys are rejected at every level.

Include at least one of the following options.

- `region` selects `ru`, `cn`, `ir` or `global` before applying additional routes.
- `domains` contains up to 1,024 unique lower-case domain suffixes with a `lane` of `direct`, `vpn` or `block`.
- `providers` contains up to 16 entries. Each entry requires `name`, `lane`, `behavior` (`domain` or `ipcidr`), `url` (HTTPS with a DNS hostname, no credentials, ending in `.mrs` or `.yaml`) and `path` (a single filename under `./`, with a 1–64 character stem and a `.mrs`, `.yaml` or `.list` extension).

The optional `filter` creates a server group for the pack's VPN routes. It uses the ProfileCompiler name filter grammar, limited to 128 characters. An empty group rejects traffic. The preview uses local examples for remote lists. Native provider verification requires the companion and explicit opt-in.
