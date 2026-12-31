package server

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"tunhub-config-studio/companion/internal/session"
)

func start(t *testing.T, cfg Config) (*Server, <-chan error) {
	t.Helper()
	s, err := Listen(cfg)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { defer close(done); done <- s.Serve(ctx) }()
	t.Cleanup(func() {
		cancel()
		select {
		case err := <-done:
			if err != nil {
				t.Error(err)
			}
		case <-time.After(6 * time.Second):
			t.Error("shutdown timeout")
		}
	})
	return s, done
}

func request(t *testing.T, s *Server, path, body, auth, origin string, want int) []byte {
	t.Helper()
	method := "GET"
	if body != "" {
		method = "POST"
	}
	r, err := http.NewRequestWithContext(t.Context(), method, s.origin+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if auth != "" {
		r.Header.Set("Authorization", auth)
	}
	if origin != "" {
		r.Header.Set("Origin", origin)
	}
	resp, err := (&http.Client{Timeout: 3 * time.Second}).Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil || resp.StatusCode != want {
		t.Fatalf("%s: %d %q %v", path, resp.StatusCode, data, err)
	}
	for k, v := range map[string]string{"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY"} {
		if resp.Header.Get(k) != v {
			t.Errorf("missing header %s", k)
		}
	}
	return data
}

func TestLoopbackAPI(t *testing.T) {
	for _, bad := range []string{"0.0.0.0:0", "localhost:8080", "[::1]:0", ":8080"} {
		if _, err := Listen(Config{Listen: bad}); err == nil {
			t.Fatal("accepted", bad)
		}
	}
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("TUNHUB_SESSION_DIR", "")
	s, _ := start(t, Config{MihomoBin: filepath.Join(home, "missing")})
	if !regexp.MustCompile(`^http://127\.0\.0\.1:[1-9][0-9]{0,4}/\?token=[0-9a-f]{64}$`).MatchString(s.URL()) {
		t.Fatal("invalid launch URL")
	}
	auth := "Bearer " + s.token
	request(t, s, "/", "", "", "", 200)
	for _, token := range []string{"", "Bearer " + strings.Repeat("0", 64), s.token} {
		request(t, s, "/api/meta?token="+s.token, "", token, "", 401)
	}
	request(t, s, "/api/session/apply", "{}", "", "", 401)
	request(t, s, "/api/meta", "", auth, "https://example.org", 403)
	request(t, s, "/api/templates/save", "{}", auth, "null", 403)
	if got := request(t, s, "/api/meta", "", auth, s.origin, 200); strings.TrimSpace(string(got)) != `{"connected":true}` {
		t.Fatal(string(got))
	}
	got := request(t, s, "/api/validate", `{"yaml":"test","core":"mihomo","fetchProviders":false}`, auth, "", 200)
	if !strings.Contains(string(got), `"code":"runtime_unavailable"`) {
		t.Fatal(string(got))
	}
	request(t, s, "/api/validate", `{"yaml":"test","core":"other"}`, auth, "", 400)
	request(t, s, "/api/session/apply", `{"yaml":"test"}`, auth, "", 409)
	for _, name := range []string{"../outside.yml", "/tmp/file.yml", "sub/file.yml", "..\\file.yml", "a.yaml", "a.yml.exe", "a\n.yml"} {
		request(t, s, "/api/templates/save", fmt.Sprintf(`{"name":%q,"yaml":"test"}`, name), auth, "", 400)
	}
	yaml := strings.Repeat("é", 131072)
	for _, extra := range []string{"x", ""} {
		status := 204
		if extra != "" {
			status = 413
		}
		request(t, s, "/api/templates/save", fmt.Sprintf(`{"name":"base.yml","yaml":%q}`, yaml+extra), auth, "", status)
	}
	for _, name := range []string{"base.yml", "latest-base.yml"} {
		checkFile(t, filepath.Join(home, ".config/tunhub/templates", name), yaml)
	}
}

func checkFile(t *testing.T, path, want string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil || string(data) != want {
		t.Fatal("file mismatch", path, err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("permissions", path, err)
	}
}

func TestApplyAndExit(t *testing.T) {
	dir := t.TempDir()
	id := strings.Repeat("a", 32)
	active := &session.Session{Dir: dir, ID: id, Active: true, YAML: "rules: []", Proxies: []session.SimulatedNode{{Name: "VLESS-1", Type: "VLESS"}}}
	s, done := start(t, Config{Session: active})
	auth := "Bearer " + s.token
	meta := string(request(t, s, "/api/meta", "", auth, "", 200))
	if !strings.Contains(meta, `"active":true`) || !strings.Contains(meta, "VLESS-1") || !strings.Contains(meta, active.YAML) || strings.Contains(meta, id) || strings.Contains(meta, dir) {
		t.Fatal(meta)
	}
	request(t, s, "/api/session/apply", `{"summary":"no YAML"}`, auth, s.origin, 400)
	yaml := "mode: rule\n# привет\n"
	request(t, s, "/api/session/apply", fmt.Sprintf(`{"yaml":%q,"summary":"test"}`, yaml), auth, s.origin, 204)
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("apply did not shut down")
	}
	checkFile(t, filepath.Join(dir, "output/proposed.yml"), yaml)
	path := filepath.Join(dir, "output/result.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	checkFile(t, path, string(data))
	var result map[string]any
	want := map[string]any{"format": "tunhub-plugin-result", "schemaVersion": float64(1), "sessionId": id, "status": "applied", "templatePath": "output/proposed.yml", "templateSha256": fmt.Sprintf("%x", sha256.Sum256([]byte(yaml)))}
	if json.Unmarshal(data, &result) != nil || !reflect.DeepEqual(result, want) {
		t.Fatal(string(data))
	}
}
