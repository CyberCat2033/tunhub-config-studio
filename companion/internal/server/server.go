// Package server serves the embedded studio and its authenticated loopback API.
package server

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"tunhub-config-studio/companion"
	"tunhub-config-studio/companion/internal/localfs"
	"tunhub-config-studio/companion/internal/session"
	"tunhub-config-studio/companion/internal/thv1"
)

type Config struct {
	Listen                string
	Session               *session.Session
	MihomoBin, ConcordBin string
	IdleTimeout           time.Duration
}

type Server struct {
	cfg           Config
	listener      net.Listener
	origin, token string
	applied       chan struct{}
	lastActivity  atomic.Int64
	writes        sync.Mutex
}

func Listen(cfg Config) (*Server, error) {
	if cfg.Listen == "" {
		cfg.Listen = "127.0.0.1:0"
	}
	addr, err := netip.ParseAddrPort(cfg.Listen)
	if err != nil || addr.Addr() != netip.MustParseAddr("127.0.0.1") {
		return nil, errors.New("listen address must be 127.0.0.1:<port>")
	}
	ln, err := net.Listen("tcp4", addr.String())
	if err != nil {
		return nil, err
	}
	var secret [32]byte
	rand.Read(secret[:])
	s := &Server{
		cfg:      cfg,
		listener: ln,
		origin:   "http://" + ln.Addr().String(),
		token:    hex.EncodeToString(secret[:]),
		applied:  make(chan struct{}),
	}
	s.lastActivity.Store(time.Now().UnixNano())
	return s, nil
}

func (s *Server) URL() string {
	if s.cfg.Session != nil {
		return s.origin + "/?session=1&token=" + s.token
	}
	return s.origin + "/?token=" + s.token
}

func (s *Server) Serve(ctx context.Context) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	srv := &http.Server{
		Handler:           s.handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		IdleTimeout:       30 * time.Second,
		BaseContext:       func(net.Listener) context.Context { return ctx },
	}
	done := make(chan error, 1)
	go func() { done <- srv.Serve(s.listener) }()
	idle := make(chan struct{})
	if s.cfg.IdleTimeout > 0 {
		go func() {
			ticker := time.NewTicker(10 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					if time.Since(time.Unix(0, s.lastActivity.Load())) >= s.cfg.IdleTimeout {
						close(idle)
						return
					}
				}
			}
		}()
	}
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
	case <-s.applied:
	case <-idle:
	}
	cancel()
	// Wait for the 204 to reach the caller before main exits.
	shutdown, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	if err := srv.Shutdown(shutdown); err != nil {
		return srv.Close()
	}
	return nil
}

func (s *Server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/meta", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, struct {
			Connected bool             `json:"connected"`
			Session   *session.Session `json:"session,omitempty"`
		}{true, s.cfg.Session})
	})
	mux.HandleFunc("GET /api/ping", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /api/validate", s.validate)
	mux.HandleFunc("POST /api/templates/save", s.save)
	mux.HandleFunc("POST /api/session/apply", s.apply)
	files := http.FileServerFS(companion.Web())
	mux.Handle("GET /{$}", files)
	mux.Handle("GET /tunhub-compiler.js", files)
	mux.Handle("GET /assets/", files)
	expected := []byte("Bearer " + s.token)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.lastActivity.Store(time.Now().UnixNano())
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("X-Frame-Options", "DENY")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			if len(r.Header.Values("Authorization")) != 1 || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), expected) != 1 {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			origins := r.Header.Values("Origin")
			if len(origins) > 1 || len(origins) == 1 && origins[0] != s.origin {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(value)
}

func decode(w http.ResponseWriter, r *http.Request, payload any, yaml **string) bool {
	// JSON escapes can take six bytes per byte of source.
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 6*localfs.MaxYAML+4096))
	dec.DisallowUnknownFields()
	if dec.Decode(payload) != nil || dec.Decode(new(any)) != io.EOF || *yaml == nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return false
	}
	if len(**yaml) > localfs.MaxYAML {
		http.Error(w, "template too large", http.StatusRequestEntityTooLarge)
		return false
	}
	return true
}

func (s *Server) validate(w http.ResponseWriter, r *http.Request) {
	var p struct {
		YAML           *string `json:"yaml"`
		Core           string  `json:"core"`
		FetchProviders bool    `json:"fetchProviders"`
	}
	if !decode(w, r, &p, &p.YAML) {
		return
	}
	bin := s.cfg.MihomoBin
	switch p.Core {
	case "mihomo":
	case "concord":
		bin = s.cfg.ConcordBin
	default:
		http.Error(w, "invalid core", http.StatusBadRequest)
		return
	}
	writeJSON(w, thv1.Validate(r.Context(), p.Core, []byte(*p.YAML), thv1.Options{ExplicitPath: bin, FetchProviders: p.FetchProviders}))
}

var filename = regexp.MustCompile(`^[A-Za-z0-9._-]+\.yml$`)

func (s *Server) save(w http.ResponseWriter, r *http.Request) {
	var p struct {
		YAML *string `json:"yaml"`
		Name string  `json:"name"`
	}
	if !decode(w, r, &p, &p.YAML) {
		return
	}
	if !filename.MatchString(p.Name) || len(p.Name) > 255 || strings.Contains(p.Name, "..") {
		http.Error(w, "invalid template name", http.StatusBadRequest)
		return
	}
	s.writes.Lock()
	defer s.writes.Unlock()
	if err := saveTemplate(p.Name, []byte(*p.YAML)); err != nil {
		http.Error(w, "cannot save template", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func saveTemplate(name string, yaml []byte) error {
	home, err := localfs.Home()
	if err != nil {
		return err
	}
	dir, err := localfs.PrivateDir(filepath.Join(home, ".config/tunhub/templates"))
	if err != nil {
		return err
	}
	defer dir.Close()
	if err := localfs.Write(dir, name, yaml); err != nil || name == "latest-base.yml" {
		return err
	}
	return localfs.Write(dir, "latest-base.yml", yaml)
}

func (s *Server) apply(w http.ResponseWriter, r *http.Request) {
	var p struct {
		YAML    *string `json:"yaml"`
		Summary string  `json:"summary"`
	}
	if !decode(w, r, &p, &p.YAML) {
		return
	}
	s.writes.Lock()
	defer s.writes.Unlock()
	active := s.cfg.Session
	if active == nil || !active.Active || alreadyApplied(s.applied) {
		http.Error(w, "no active session", http.StatusConflict)
		return
	}
	if err := session.WriteAppliedResult(active.Dir, active.ID, []byte(*p.YAML)); err != nil {
		http.Error(w, "cannot write proposal", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
	close(s.applied)
}

func alreadyApplied(done <-chan struct{}) bool {
	select {
	case <-done:
		return true
	default:
		return false
	}
}
