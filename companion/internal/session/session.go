// Package session implements the TunHub desktop plugin v1 contract.
package session

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"unicode/utf8"

	"tunhub-config-studio/companion/internal/localfs"
)

const PluginID = "tunhub-config-studio"

var (
	sessionID = regexp.MustCompile("^[0-9a-f]{32}$")
	proxyName = regexp.MustCompile("^[A-Za-z]+-[1-9][0-9]*$")
	labels    = map[string]string{"vless": "VLESS", "wireguard": "WireGuard", "trusttunnel": "TrustTunnel", "naive": "Naive"}
	invalid   = errors.New("invalid TunHub session request")
)

type SimulatedNode struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Type string `json:"type"`
	Core string `json:"core"`
}

type Session struct {
	Dir        string          `json:"-"`
	ID         string          `json:"-"`
	Active     bool            `json:"active"`
	TargetCore string          `json:"targetCore"`
	Proxies    []SimulatedNode `json:"proxies"`
	YAML       string          `json:"yaml"`
}

func openDir(path, name string, create bool) (*os.Root, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	canonical, err := filepath.EvalSymlinks(absolute)
	if err != nil || canonical != absolute {
		return nil, errors.New("invalid session directory")
	}
	root, err := os.OpenRoot(absolute)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return localfs.Subdir(root, name, create)
}

func Load(dir string) (*Session, error) {
	input, err := openDir(dir, "input", false)
	if err != nil {
		return nil, err
	}
	defer input.Close()
	data, err := localfs.Read(input, "request.json", 8<<20)
	if err != nil {
		return nil, err
	}
	s, err := parseRequest(data)
	if err != nil {
		return nil, err
	}
	yaml, err := localfs.Read(input, "base.yml", localfs.MaxYAML)
	if err != nil {
		return nil, err
	}
	if !utf8.Valid(yaml) {
		return nil, invalid
	}
	s.Dir = dir
	s.YAML = string(yaml)
	return s, nil
}

// Exact key sets matter here. encoding/json's struct matching is case-insensitive.
func parseRequest(data []byte) (*Session, error) {
	var request map[string]any
	if !utf8.Valid(data) || json.Unmarshal(data, &request) != nil || len(request) != 6 {
		return nil, invalid
	}
	id, _ := request["sessionId"].(string)
	core, _ := request["targetCore"].(string)
	proxies, ok := request["proxyDescriptors"].([]any)
	if !sessionID.MatchString(id) || request["pluginId"] != PluginID ||
		(core != "mihomo" && core != "concord") || request["baseTemplatePath"] != "input/base.yml" ||
		request["resultPath"] != "output/result.json" || !ok || len(proxies) > 5000 {
		return nil, invalid
	}
	s := &Session{Active: true, ID: id, TargetCore: core, Proxies: make([]SimulatedNode, 0, len(proxies))}
	for _, raw := range proxies {
		d, _ := raw.(map[string]any)
		name, _ := d["name"].(string)
		kind, _ := d["type"].(string)
		protocol, _ := d["protocol"].(string)
		compatible, ok := d["coreCompatible"].(bool)
		if len(d) != 4 || len(name) > 128 || !proxyName.MatchString(name) || labels[kind] == "" || !ok {
			return nil, invalid
		}
		switch protocol {
		case "vless", "awg", "naive", "tt":
		default:
			return nil, invalid
		}
		supported := core
		if !compatible {
			if core == "mihomo" {
				supported = "concord"
			} else {
				supported = "mihomo"
			}
		} else if kind == "vless" || kind == "wireguard" {
			supported = "both"
		}
		s.Proxies = append(s.Proxies, SimulatedNode{ID: name, Name: name, Type: labels[kind], Core: supported})
	}
	return s, nil
}

func WriteAppliedResult(sessionDir, sessionId string, yamlBytes []byte) error {
	if !sessionID.MatchString(sessionId) || len(yamlBytes) > localfs.MaxYAML || !utf8.Valid(yamlBytes) {
		return invalid
	}
	out, err := openDir(sessionDir, "output", true)
	if err != nil {
		return err
	}
	defer out.Close()
	result, err := json.Marshal(map[string]any{
		"format": "tunhub-plugin-result", "schemaVersion": 1, "sessionId": sessionId,
		"status": "applied", "templatePath": "output/proposed.yml", "templateSha256": fmt.Sprintf("%x", sha256.Sum256(yamlBytes)),
	})
	if err != nil {
		return err
	}
	if err := localfs.Write(out, "proposed.yml", yamlBytes); err != nil {
		return err
	}
	return localfs.Write(out, "result.json", result)
}
