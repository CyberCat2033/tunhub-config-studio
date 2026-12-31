package localfs

import (
	"os/user"
	"path/filepath"
	"testing"
)

func TestHome(t *testing.T) {
	real, err := user.Current()
	if err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(t.TempDir(), "tunhub-plugin-session-example")
	t.Setenv("HOME", filepath.Join(dir, "home"))
	for _, env := range []string{dir, ""} {
		t.Setenv("TUNHUB_SESSION_DIR", env)
		if got, err := Home(); err != nil || got != real.HomeDir {
			t.Fatal(got, err)
		}
	}
}
