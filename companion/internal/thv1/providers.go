package thv1

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"tunhub-config-studio/companion/internal/localfs"
)

const (
	maxProvider = 4 << 20
	maxTotal    = 8 << 20
)

var (
	unsafeHost = errors.New("unsafe rule provider host")
	domain     = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$`)
	globalV6   = netip.MustParsePrefix("2000::/3")
	// Special-use ranges outside IsPrivate and IsGlobalUnicast's exclusions.
	// https://www.iana.org/assignments/iana-ipv4-special-registry/
	// https://www.iana.org/assignments/iana-ipv6-special-registry/
	special = []netip.Prefix{
		netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
		netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
		netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
		netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
		netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("2001::/23"),
		netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"),
		netip.MustParsePrefix("3fff::/20"),
	}
)

func publicIP(addr netip.Addr) bool {
	if addr.Zone() != "" {
		return false
	}
	addr = addr.Unmap()
	if !addr.IsGlobalUnicast() || addr.IsPrivate() || (addr.Is6() && !globalV6.Contains(addr)) {
		return false
	}
	for _, prefix := range special {
		if prefix.Contains(addr) {
			return false
		}
	}
	return true
}

func validURL(u *url.URL) bool {
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	return u.Scheme == "https" && u.User == nil && len(host) <= 253 && domain.MatchString(host) &&
		!strings.HasSuffix(host, ".localhost") && !strings.HasSuffix(host, ".local") && !strings.HasSuffix(host, ".internal")
}

func dialPublic(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	if len(ips) == 0 {
		return nil, unsafeHost
	}
	for _, ip := range ips {
		if !publicIP(ip) {
			return nil, unsafeHost
		}
	}
	// Dial only the addresses checked above. TLS still uses the original hostname.
	dialer := net.Dialer{Timeout: 4 * time.Second}
	for _, ip := range ips {
		conn, e := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if e == nil {
			return conn, nil
		}
		err = e
	}
	return nil, err
}

func providerClient() *http.Client {
	return &http.Client{
		Transport: &http.Transport{DialContext: dialPublic, DisableCompression: true, MaxResponseHeaderBytes: 64 << 10},
		Timeout:   10 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > 4 || !validURL(req.URL) {
				return unsafeHost
			}
			req.Header.Del("Referer")
			return nil
		},
	}
}

func download(ctx context.Context, client *http.Client, raw string, limit int) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", raw, nil)
	if err != nil || !validURL(req.URL) {
		return nil, unsafeHost
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.ContentLength > int64(limit) {
		return nil, errors.New("provider unavailable")
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, int64(limit)+1))
	if len(data) == 0 || len(data) > limit {
		return nil, errors.New("invalid provider size")
	}
	return data, err
}

func providerResources(ctx context.Context, yaml []byte, cache string, fetch bool, client *http.Client) map[string][]byte {
	providers := parseProviders(string(yaml))
	if len(providers) == 0 {
		return nil
	}
	dir, err := localfs.PrivateDir(cache)
	if err != nil {
		return nil
	}
	defer dir.Close()
	results := make(map[string][]byte)
	var missing []provider
	remaining := maxTotal
	for _, p := range providers {
		if remaining == 0 || ctx.Err() != nil {
			break
		}
		data, err := localfs.Read(dir, p.cacheKey()+".bin", min(remaining, maxProvider))
		if errors.Is(err, os.ErrNotExist) && fetch {
			missing = append(missing, p)
		}
		if err == nil && len(data) > 0 {
			results[p.name] = data
			remaining -= len(data)
		}
	}

	// Reserve the replay budget for cache hits before downloading anything.
	downloads := make(map[string][]byte)
	for _, p := range missing {
		if remaining == 0 || ctx.Err() != nil {
			break
		}
		data, ok := downloads[p.url]
		if !ok {
			data, err = download(ctx, client, p.url, min(remaining, maxProvider))
			if err != nil {
				break
			}
			downloads[p.url] = data
			key := p.cacheKey()
			// Keep query parameters out of metadata.
			meta, _ := json.Marshal(map[string]any{
				"urlSha256": key, "sha256": fmt.Sprintf("%x", sha256.Sum256(data)), "size": len(data),
			})
			if localfs.Write(dir, key+".bin", data) == nil {
				localfs.Write(dir, key+".json", meta)
			}
		}
		if len(data) <= remaining {
			results[p.name] = data
			remaining -= len(data)
		}
	}
	return results
}

func (p provider) cacheKey() string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(p.url)))
}

func evictProviderCache(yaml []byte, cache string) {
	dir, err := localfs.PrivateDir(cache)
	if err != nil {
		return
	}
	defer dir.Close()
	for _, p := range parseProviders(string(yaml)) {
		key := p.cacheKey()
		_ = dir.Remove(key + ".bin")
		_ = dir.Remove(key + ".json")
	}
}
