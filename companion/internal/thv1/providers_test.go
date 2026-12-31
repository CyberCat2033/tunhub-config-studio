package thv1

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPublicIP(t *testing.T) {
	for _, ip := range []string{"0.0.0.0", "0.1.2.3", "127.0.0.1", "10.0.0.1", "100.64.0.1", "100.127.255.255", "169.254.169.254", "172.16.0.1", "192.168.1.1", "198.18.0.2", "192.0.2.1", "224.0.0.1", "240.1.1.1", "::", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "ff02::1", "2001:db8::1", "64:ff9b::a00:1"} {
		if publicIP(netip.MustParseAddr(ip)) {
			t.Errorf("accepted %s", ip)
		}
	}
	for _, ip := range []string{"1.1.1.1", "8.8.8.8", "2606:4700:4700::1111", "2001:4860:4860::8888"} {
		if !publicIP(netip.MustParseAddr(ip)) {
			t.Errorf("rejected %s", ip)
		}
	}
}

func TestParseProviders(t *testing.T) {
	data, err := os.ReadFile("../../../fixtures/base.yml")
	if err != nil {
		t.Fatal(err)
	}
	if got := parseProviders(string(data)); len(got) == 0 || got[0].name != "geosite-ads" {
		t.Fatal(got)
	}
	for _, bad := range []string{"http://example.org", "https://user@example.org", "https://[::1]", "https://1.1.1.1", "https://127.0.0.1.", "https://foo.local", "https://localhost", "https://host.internal"} {
		if len(parseProviders(strings.Replace(sample, "https://example.org", bad, 1))) > 0 {
			t.Errorf("accepted %s", bad)
		}
	}
	for _, bad := range []string{"    header: foo", "    'proxy': foo", "    url: https://example.net", "    <<: *anchor", "rule-providers:\n", "    other: |\n      header: value"} {
		if len(parseProviders(sample+bad)) != 0 {
			t.Errorf("accepted %q", bad)
		}
	}
	many := sample
	for i := range 16 {
		many += fmt.Sprintf("  test%d:\n    type: http\n    url: https://example.org/file\n    path: ./file\n", i)
	}
	if len(parseProviders(many)) != 0 {
		t.Fatal("accepted 17 providers")
	}
}

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestProviderFetchAndCache(t *testing.T) {
	client := providerClient()
	for _, tc := range []struct {
		url       string
		redirects int
		ok        bool
	}{
		{"https://example.org", 4, true}, {"https://example.org", 5, false}, {"https://[::1]/", 1, false}, {"http://example.org", 1, false}, {"https://user@example.org", 1, false},
	} {
		u, _ := url.Parse(tc.url)
		err := client.CheckRedirect(&http.Request{URL: u}, make([]*http.Request, tc.redirects))
		if (err == nil) != tc.ok {
			t.Errorf("redirect %v: %v", tc, err)
		}
	}
	cache := t.TempDir()
	calls := 0
	content := make([]byte, maxProvider)
	client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(content)), ContentLength: -1}, nil
	})
	run := func(fetch bool) int {
		return len(providerResources(t.Context(), []byte(sample), cache, fetch, client))
	}
	if run(false) != 0 || calls != 0 {
		t.Fatal("offline miss fetched")
	}
	if run(true) != 1 || run(false) != 1 || run(true) != 1 || calls != 1 {
		t.Fatalf("cache failed: %d calls", calls)
	}
	files, err := os.ReadDir(cache)
	if err != nil || len(files) != 2 {
		t.Fatal(files, err)
	}
	for _, file := range files {
		info, err := file.Info()
		if err != nil || info.Mode().Perm() != 0600 {
			t.Fatal(info, err)
		}
	}
	yaml := sample + strings.Replace(strings.TrimPrefix(sample, "rule-providers: # block\n"), "ads:", "games:", 1) + strings.Replace(strings.TrimPrefix(sample, "rule-providers: # block\n"), "ads:", "media:", 1)
	if len(providerResources(t.Context(), []byte(yaml), cache, true, client)) != 2 {
		t.Fatal("aggregate limit")
	}
	content = append(content, 0)
	if len(providerResources(t.Context(), []byte(sample), filepath.Join(cache, "new"), true, client)) != 0 {
		t.Fatal("per-provider limit")
	}
}
