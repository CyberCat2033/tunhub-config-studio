// Package thv1 runs a native, offline validator and handles its optional
// provider_content challenge. Only the companion may download providers.
package thv1

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"tunhub-config-studio/companion/internal/localfs"
)

type Options struct {
	ExplicitPath   string
	FetchProviders bool
}

type CoreCheckResult struct {
	Status        string `json:"status"`
	Code          string `json:"code"`
	Hash          string `json:"hash,omitempty"`
	Version       string `json:"version,omitempty"`
	Revision      string `json:"revision,omitempty"`
	ResourcesHash string `json:"resourcesHash,omitempty"`
	Path          string `json:"path,omitempty"`
}

func EncodeValidationFrame(yamlBytes []byte, resources map[string][]byte) ([]byte, error) {
	if len(yamlBytes) > localfs.MaxYAML || !utf8.Valid(yamlBytes) || len(resources) > 64 {
		return nil, errors.New("invalid THV1 input")
	}
	frame := []byte("THV1")
	appendField := func(data []byte) {
		frame = binary.BigEndian.AppendUint32(frame, uint32(len(data)))
		frame = append(frame, data...)
	}
	appendField(yamlBytes)
	frame = binary.BigEndian.AppendUint32(frame, uint32(len(resources)))
	for _, name := range slices.Sorted(maps.Keys(resources)) {
		if len(name) == 0 || len(name) > 256 || !utf8.ValidString(name) || len(resources[name]) > 1<<32-1 {
			return nil, errors.New("invalid THV1 resource")
		}
		appendField([]byte(name))
		appendField(resources[name])
	}
	return frame, nil
}

func DiscoverWorkers(core, explicitPath string) ([]string, error) {
	if core != "mihomo" && core != "concord" {
		return nil, errors.New("unknown core")
	}
	if explicitPath == "" {
		explicitPath = os.Getenv("TUNHUB_" + strings.ToUpper(core) + "_BIN")
	}
	candidates := []string{explicitPath}
	if explicitPath == "" {
		home, err := localfs.Home()
		if err != nil {
			return nil, err
		}
		name := "tunhub-" + core
		candidates = []string{
			filepath.Join(home, ".local/opt/tunhub/lib", name),
			filepath.Join(home, "AntiRKN/build", core, "linux", name),
			filepath.Join(home, "TunHub/build", core, "linux", name),
		}
	}
	var found []string
	for _, path := range candidates {
		if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() && info.Mode()&0111 != 0 {
			if abs, err := filepath.Abs(path); err == nil {
				found = append(found, abs)
			}
		}
	}
	if len(found) == 0 {
		return nil, os.ErrNotExist
	}
	return found, nil
}

func DiscoverWorker(core, explicitPath string) (string, error) {
	found, err := DiscoverWorkers(core, explicitPath)
	if err != nil {
		return "", err
	}
	return found[0], nil
}

func Validate(ctx context.Context, core string, yamlBytes []byte, opts Options) CoreCheckResult {
	if len(yamlBytes) > localfs.MaxYAML {
		return CoreCheckResult{Status: "invalid", Code: "input_limit"}
	}
	bins, err := DiscoverWorkers(core, opts.ExplicitPath)
	if err != nil {
		return CoreCheckResult{Status: "unavailable", Code: "runtime_unavailable"}
	}
	ctx, cancel := context.WithTimeout(ctx, 26*time.Second)
	defer cancel()
	var bin string
	var result CoreCheckResult
	for _, candidate := range bins {
		bin = candidate
		result = run(ctx, bin, core, yamlBytes, nil)
		if result.Status != "unavailable" || result.Code != "core_failure" || ctx.Err() != nil {
			break
		}
	}
	if result.Code == "provider_content" {
		result.Status = "incomplete"
		home, err := localfs.Home()
		if err != nil {
			return result
		}
		cache := filepath.Join(home, ".cache/tunhub-config-studio/providers")
		client := providerClient()
		defer client.CloseIdleConnections()
		resources := providerResources(ctx, yamlBytes, cache, opts.FetchProviders, client)
		if len(resources) > 0 && ctx.Err() == nil {
			result = run(ctx, bin, core, yamlBytes, resources)
			if result.Code == "provider_rejected" {
				evictProviderCache(yamlBytes, cache)
			}
		}
	}
	return result
}

type boundedOutput struct {
	buf    bytes.Buffer
	cancel context.CancelFunc
}

func (out *boundedOutput) Write(p []byte) (int, error) {
	if len(p) > 16384-out.buf.Len() {
		out.cancel()
		return 0, errors.New("worker response too large")
	}
	return out.buf.Write(p)
}

func run(ctx context.Context, bin, core string, yaml []byte, resources map[string][]byte) CoreCheckResult {
	failure := CoreCheckResult{Status: "unavailable", Code: "core_failure"}
	frame, err := EncodeValidationFrame(yaml, resources)
	if err != nil {
		return failure
	}
	dir, err := os.MkdirTemp("", "tunhub-validator-")
	if err != nil {
		return failure
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, dir)
	cmd.Dir = dir
	cmd.Env = []string{}
	if core == "mihomo" {
		cmd.Env = []string{"GOMEMLIMIT=192MiB"}
	}
	out := boundedOutput{cancel: cancel}
	cmd.Stdin = bytes.NewReader(frame)
	cmd.Stdout = &out
	cmd.Stderr = io.Discard
	cmd.WaitDelay = 250 * time.Millisecond
	if err := cmd.Run(); err != nil || ctx.Err() != nil {
		return failure
	}
	var result CoreCheckResult
	if json.Unmarshal(out.buf.Bytes(), &result) != nil || result.Hash != fmt.Sprintf("%x", sha256.Sum256(yaml)) {
		return failure
	}
	switch result.Status {
	case "valid", "invalid", "incomplete":
	default:
		return failure
	}
	switch result.Code {
	case "valid", "invalid_yaml", "unsupported_yaml", "input_limit", "core_failure", "isolation_unavailable", "external_dependency", "core_rejected", "provider_content", "provider_rejected":
		return result
	default:
		return failure
	}
}
