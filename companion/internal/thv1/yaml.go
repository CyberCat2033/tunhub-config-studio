package thv1

import (
	"io/fs"
	"net/url"
	"regexp"
	"strings"
)

type provider struct{ name, url string }

var (
	providerName  = regexp.MustCompile(`^[a-zA-Z0-9._-]{1,256}$`)
	providerField = regexp.MustCompile(`^[a-z][a-z0-9_-]*$`)
)

// Only accept simple block mappings. Never try to expand aliases, YAML
// directives, escaped strings, nested fields or flow collections for a fetch.
func scalar(s string) (string, bool) {
	s = strings.TrimSpace(s)
	if s == "" || strings.HasPrefix(s, "#") {
		return "", true
	}
	if q := s[0]; q == '"' || q == '\'' {
		end := strings.IndexByte(s[1:], q) + 1
		if end == 0 {
			return "", false
		}
		tail := s[end+1:]
		return s[1:end], !strings.Contains(s[1:end], "\\") && (tail == "" || strings.HasPrefix(tail, " ") && strings.HasPrefix(strings.TrimSpace(tail), "#"))
	}
	s, _, _ = strings.Cut(s, " #")
	return strings.TrimSpace(s), !strings.ContainsAny(s, " \t\\\"'") && !strings.ContainsAny(s[:1], "&*!|>[]{}%@`")
}

func parseProviders(source string) []provider {
	var providers []provider
	var fields map[string]string
	var name string
	names := make(map[string]bool)
	finish := func() {
		path := strings.TrimPrefix(fields["path"], "./")
		if fields["type"] != "http" || path == "." || !fs.ValidPath(path) || strings.ContainsAny(path, ":\\") {
			return
		}
		if _, ok := fields["header"]; ok {
			return
		}
		if _, ok := fields["proxy"]; ok {
			return
		}
		u, err := url.Parse(fields["url"])
		// The native SideUpdate lookup uses the mapping key, not the disk path.
		if err == nil && validURL(u) {
			providers = append(providers, provider{name, fields["url"]})
		}
	}
	inBlock, seen := false, false
	nameIndent, fieldIndent := 0, 0
	for raw := range strings.SplitSeq(strings.TrimPrefix(source, "\ufeff"), "\n") {
		line := strings.TrimLeft(raw, " ")
		indent := len(raw) - len(line)
		if strings.TrimSpace(line) == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if inBlock && strings.HasPrefix(line, "\t") {
			return nil
		}
		if indent == 0 {
			if inBlock {
				finish()
				inBlock = false
			}
			key, rest, found := strings.Cut(line, ":")
			key, ok := scalar(key)
			if found && ok && key == "rule-providers" {
				if seen {
					return nil
				}
				rest, ok = scalar(rest)
				if !ok || rest != "" {
					return nil
				}
				inBlock, seen = true, true
			}
			continue
		}
		if !inBlock {
			continue
		}
		if strings.ContainsRune(line, '\t') {
			return nil
		}
		key, value, found := strings.Cut(line, ":")
		key, ok := scalar(key)
		value, valid := scalar(value)
		if !found || !ok || !valid {
			return nil
		}
		if nameIndent == 0 {
			nameIndent = indent
		}
		if indent == nameIndent {
			if value != "" || !providerName.MatchString(key) || names[key] || len(names) >= 16 {
				return nil
			}
			if fields != nil {
				finish()
			}
			names[key] = true
			name, fields, fieldIndent = key, map[string]string{}, 0
			continue
		}
		if fieldIndent == 0 {
			fieldIndent = indent
		}
		if indent <= nameIndent || indent != fieldIndent || !providerField.MatchString(key) {
			return nil
		}
		if _, dup := fields[key]; dup {
			return nil
		}
		fields[key] = value
	}
	if inBlock {
		finish()
	}
	return providers
}
