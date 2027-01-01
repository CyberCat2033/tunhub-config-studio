package session

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"unicode/utf8"

	"tunhub-config-studio/companion/internal/localfs"
)

var executablePath = regexp.MustCompile(`^/[^<>:"|?*\x00-\x1f]+$`)

func InstallPluginManifest(execPath, pluginRootDir string) (path, digest string, err error) {
	canonical, err := filepath.EvalSymlinks(execPath)
	if err != nil {
		return "", "", err
	}
	if execPath != canonical || !utf8.ValidString(execPath) || utf8.RuneCountInString(execPath) > 1024 ||
		strings.Contains(execPath, "..") || !executablePath.MatchString(execPath) {
		return "", "", errors.New("expected a canonical executable path")
	}
	f, err := os.OpenFile(execPath, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return "", "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Mode()&0111 == 0 {
		return "", "", errors.New("invalid executable")
	}
	hash := sha256.New()
	if _, err = io.Copy(hash, f); err != nil {
		return "", "", err
	}
	digest = hex.EncodeToString(hash.Sum(nil))
	data, err := json.MarshalIndent(map[string]any{
		"schemaVersion": 1, "format": "tunhub-plugin-manifest", "id": PluginID,
		"name":        map[string]string{"en": "TunHub Config Studio", "ru": "Редактор конфигураций TunHub"},
		"description": map[string]string{"en": "Visual base.yml config editor and Mihomo/Concord THV1 validator for TunHub.", "ru": "Визуальный редактор base.yml и валидатор Mihomo/Concord THV1 для TunHub."},
		"repository":  "https://github.com/CyberCat2033/tunhub-config-studio",
		"version":     "0.1.0", "apiVersion": 1,
		"capabilities": []string{"base_template_editor"},
		"scopes":       []string{"base_template.read", "base_template.propose", "proxy_descriptors.names_only", "ui.local_loopback"},
		"platforms":    []string{"linux-x64"},
		"executable":   map[string]string{"path": execPath, "expectedSha256": digest},
		"launchArgs":   []string{"--tunhub-session", "{sessionDir}"},
	}, "", "  ")
	if err != nil {
		return "", "", err
	}
	dir, err := localfs.PrivateDir(filepath.Join(pluginRootDir, PluginID))
	if err != nil {
		return "", "", err
	}
	defer dir.Close()
	if err = dir.Chmod(".", 0700); err != nil {
		return "", "", err
	}
	if err = localfs.Write(dir, "manifest.json", data); err != nil {
		return "", "", err
	}
	return filepath.Join(dir.Name(), "manifest.json"), digest, nil
}
