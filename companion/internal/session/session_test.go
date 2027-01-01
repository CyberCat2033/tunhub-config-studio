package session

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

const id = "0123456789abcdef0123456789abcdef"
const request = `{"sessionId":"` + id + `","pluginId":"tunhub-config-studio","targetCore":"mihomo",
"baseTemplatePath":"input/base.yml","resultPath":"output/result.json","proxyDescriptors":[
 {"name":"VLESS-1","type":"vless","protocol":"vless","coreCompatible":true},
 {"name":"AmneziaWG-2","type":"wireguard","protocol":"awg","coreCompatible":true},
 {"name":"TT-3","type":"trusttunnel","protocol":"tt","coreCompatible":true},
 {"name":"Naive-4","type":"naive","protocol":"naive","coreCompatible":false}]}`

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestSessionInput(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input")
	must(t, os.Mkdir(input, 0700))
	must(t, os.WriteFile(filepath.Join(input, "request.json"), []byte(request), 0600))
	base := filepath.Join(input, "base.yml")
	must(t, os.WriteFile(base, []byte("rules: []\n"), 0600))
	s, err := Load(dir)
	must(t, err)
	want := []SimulatedNode{
		{"VLESS-1", "VLESS-1", "VLESS", "both"},
		{"AmneziaWG-2", "AmneziaWG-2", "WireGuard", "both"},
		{"TT-3", "TT-3", "TrustTunnel", "mihomo"},
		{"Naive-4", "Naive-4", "Naive", "concord"},
	}
	if s.ID != id || !s.Active || s.YAML != "rules: []\n" || !reflect.DeepEqual(s.Proxies, want) {
		t.Fatalf("%+v", s)
	}
	for _, name := range []string{"base.yml", "request.json", "input"} {
		path := filepath.Join(input, name)
		if name == "input" {
			path = input
		}
		must(t, os.Rename(path, path+".real"))
		must(t, os.Symlink(name+".real", path))
		if _, err := Load(dir); err == nil {
			t.Errorf("accepted symlink %s", name)
		}
		must(t, os.Remove(path))
		must(t, os.Rename(path+".real", path))
	}
	must(t, os.Symlink(input, filepath.Join(dir, "output")))
	if WriteAppliedResult(dir, id, nil) == nil {
		t.Fatal("output directory symlink accepted")
	}
}

func TestRejectInvalidRequest(t *testing.T) {
	for from, to := range map[string]string{
		id: strings.Repeat("A", 32), "pluginId": "PluginId", "tunhub-config-studio": "../plugin", "mihomo": "invalid",
		"input/base.yml": "../base.yml", "output/result.json": "/tmp/result.json",
		"VLESS-1": "VLESS-01", "wireguard": "WireGuard", "awg": "wg", "coreCompatible": "other",
		`"sessionId":`: `"extra":1,"sessionId":`, `"name":`: `"extra":false,"name":`,
		"true": "null", "false": `"false"`, "TT-3": strings.Repeat("T", 127) + "-1",
	} {
		if _, err := parseRequest([]byte(strings.Replace(request, from, to, 1))); err == nil {
			t.Errorf("accepted %s as %s", from, to)
		}
	}
	if WriteAppliedResult(t.TempDir(), id, make([]byte, 262145)) == nil || WriteAppliedResult(t.TempDir(), "bad", nil) == nil {
		t.Fatal("invalid result accepted")
	}
}

func TestManifest(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "studio")
	content := []byte("binary contents")
	must(t, os.WriteFile(bin, content, 0755))
	plugins := filepath.Join(dir, "plugins")
	path, digest, err := InstallPluginManifest(bin, plugins)
	must(t, err)
	wantHash := fmt.Sprintf("%x", sha256.Sum256(content))
	if path != filepath.Join(plugins, "tunhub-config-studio/manifest.json") || digest != wantHash {
		t.Fatal(path, digest)
	}
	for file, mode := range map[string]os.FileMode{path: 0600, filepath.Dir(path): 0700} {
		info, err := os.Stat(file)
		must(t, err)
		if info.Mode().Perm() != mode {
			t.Errorf("%s: %v", file, info.Mode())
		}
	}
	data, err := os.ReadFile(path)
	must(t, err)
	var got, want map[string]any
	must(t, json.Unmarshal(data, &got))
	must(t, json.Unmarshal(fmt.Appendf(nil, `{
 "schemaVersion":1,"format":"tunhub-plugin-manifest","id":"tunhub-config-studio",
 "name":{"en":"TunHub Config Studio","ru":"Редактор конфигураций TunHub"},
 "description":{"en":"Visual base.yml config editor and Mihomo/Concord THV1 validator for TunHub.","ru":"Визуальный редактор base.yml и валидатор Mihomo/Concord THV1 для TunHub."},
 "repository":"https://github.com/CyberCat2033/tunhub-config-studio",
 "version":"0.1.0","apiVersion":1,"capabilities":["base_template_editor"],
 "scopes":["base_template.read","base_template.propose","proxy_descriptors.names_only","ui.local_loopback"],
 "platforms":["linux-x64"],"executable":{"path":%q,"expectedSha256":%q},
 "launchArgs":["--tunhub-session","{sessionDir}"]}`, bin, wantHash), &want))
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("manifest: %s", data)
	}
	must(t, os.Symlink(bin, bin+".link"))
	for _, p := range []string{bin + ".link", dir + "/./studio", dir + "/bad:name", dir + "/bad..name"} {
		if strings.Contains(p, "bad") {
			must(t, os.WriteFile(p, content, 0755))
		}
		if _, _, err := InstallPluginManifest(p, plugins); err == nil {
			t.Error("accepted", p)
		}
	}
}
