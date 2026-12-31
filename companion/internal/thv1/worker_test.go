package thv1

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestEncodeValidationFrame(t *testing.T) {
	frame, err := EncodeValidationFrame([]byte("π"), map[string][]byte{"z": {0, 255}, "a": {42}})
	if err != nil {
		t.Fatal(err)
	}
	want := "54485631" + "00000002cf80" + "00000002" + "0000000161000000012a" + "000000017a0000000200ff"
	if hex.EncodeToString(frame) != want {
		t.Fatalf("frame: %x", frame)
	}
	for _, n := range []int{262144, 262145} {
		_, err := EncodeValidationFrame(make([]byte, n), nil)
		if (err == nil) != (n == 262144) {
			t.Fatalf("length %d: %v", n, err)
		}
	}
	if _, err := EncodeValidationFrame([]byte{0xff}, nil); err == nil {
		t.Fatal("invalid UTF-8 accepted")
	}
}

func executable(t *testing.T, path, body string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("#!/bin/sh\nset -eu\n"+body), 0700); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestDiscovery(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("TUNHUB_SESSION_DIR", "")
	t.Setenv("TUNHUB_CONCORD_BIN", "")
	if got := Validate(t.Context(), "concord", nil, Options{}); got.Status != "unavailable" || got.Code != "runtime_unavailable" {
		t.Fatal(got)
	}
	for _, path := range []string{"TunHub/build/concord/linux/tunhub-concord", "AntiRKN/build/concord/linux/tunhub-concord", ".local/opt/tunhub/lib/tunhub-concord", "env", "explicit"} {
		want := executable(t, filepath.Join(home, path), "")
		explicit := ""
		if path == "env" {
			t.Setenv("TUNHUB_CONCORD_BIN", want)
		}
		if path == "explicit" {
			explicit = want
		}
		if got, err := DiscoverWorker("concord", explicit); err != nil || got != want {
			t.Fatalf("%v %v", got, err)
		}
	}
	if _, err := DiscoverWorker("concord", "/nonexistent"); err == nil {
		t.Fatal("ignored missing override")
	}
}

func TestWorkerIsolationAndLimits(t *testing.T) {
	tmp := t.TempDir()
	bins := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	t.Setenv("SECRET", "must not leak")
	yaml := []byte("mode: rule\n")
	answer := fmt.Sprintf(`{"status":"valid","code":"valid","hash":"%x"}`, sha256.Sum256(yaml))
	for _, tc := range []struct{ name, core, body, status string }{
		{"mihomo", "mihomo", `test "$GOMEMLIMIT" = 192MiB
echo '` + answer + `'`, "valid"},
		{"concord", "concord", `test -z "${GOMEMLIMIT-}"
echo '` + answer + `'`, "valid"},
		{"hash", "mihomo", `echo '{"status":"valid","code":"valid","hash":"wrong"}'`, "unavailable"},
		{"stdout", "concord", `printf '%17000s' ''; echo '` + answer + `'`, "unavailable"},
		{"garbage", "mihomo", `echo '` + answer + ` {}'`, "unavailable"},
		{"failure", "mihomo", `echo '` + answer + `'; exit 2`, "unavailable"},
		{"timeout", "mihomo", "exec /bin/sleep 5", "unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			bin := executable(t, filepath.Join(bins, tc.name), `test "$PWD" = "$1"
test "$(/usr/bin/stat -c %a .)" = 700
test -z "${SECRET-}"
/bin/cat >/dev/null
printf '%80000s' '' >&2
`+tc.body)
			ctx, cancel := context.WithTimeout(t.Context(), time.Second)
			defer cancel()
			result := Validate(ctx, tc.core, yaml, Options{ExplicitPath: bin})
			if result.Status != tc.status {
				t.Fatal(result)
			}
			if entries, err := os.ReadDir(tmp); err != nil || len(entries) != 0 {
				t.Fatalf("worker directory leaked: %v %v", entries, err)
			}
		})
	}
}

const sample = `rule-providers: # block
  ads:
    type: http
    url: "https://example.org/a.mrs" # comment
    path: './rules/ads.mrs'
    format: mrs
`

func TestOfflineReplay(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("TUNHUB_SESSION_DIR", "")
	yaml := []byte(sample)
	capture := filepath.Join(home, "frame")
	bin := executable(t, filepath.Join(home, "fake"), fmt.Sprintf(`
/bin/cat > '%s'
echo x >> '%s/calls'
echo '{"status":"incomplete","code":"provider_content","hash":"%x"}'
`, capture, home, sha256.Sum256(yaml)))
	opts := Options{ExplicitPath: bin}
	check := func(calls int, resources map[string][]byte) {
		t.Helper()
		if got := Validate(t.Context(), "mihomo", yaml, opts); got.Code != "provider_content" || got.Status != "incomplete" {
			t.Fatal(got)
		}
		recorded, _ := os.ReadFile(filepath.Join(home, "calls"))
		if string(recorded) != strings.Repeat("x\n", calls) {
			t.Fatalf("calls: %s", recorded)
		}
		frame, _ := os.ReadFile(capture)
		want, _ := EncodeValidationFrame(yaml, resources)
		if !bytes.Equal(frame, want) {
			t.Fatalf("unexpected replay %x", frame)
		}
	}
	check(1, nil)
	data := []byte{0, 9, 255}
	file := fmt.Sprintf("%x.bin", sha256.Sum256([]byte("https://example.org/a.mrs")))
	if err := os.WriteFile(filepath.Join(home, ".cache/tunhub-config-studio/providers", file), data, 0600); err != nil {
		t.Fatal(err)
	}
	check(3, map[string][]byte{"ads": data})
}
