package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"tunhub-config-studio/companion/internal/localfs"
	"tunhub-config-studio/companion/internal/server"
	"tunhub-config-studio/companion/internal/session"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	var cfg server.Config
	dir := flag.String("tunhub-session", "", "TunHub plugin session directory")
	install := flag.Bool("install-tunhub-plugin", false, "register this executable with TunHub")
	noOpen := flag.Bool("no-open", false, "print URL without launching a browser")
	app := flag.Bool("app", false, "open in Chromium-based browser app mode when available")
	flag.StringVar(&cfg.MihomoBin, "mihomo-bin", "", "Mihomo validator path")
	flag.StringVar(&cfg.ConcordBin, "concord-bin", "", "Concord validator path")
	flag.StringVar(&cfg.Listen, "listen", "", "loopback listen address (default 127.0.0.1:41937 standalone, 127.0.0.1:0 session)")
	flag.Parse()
	if *install {
		if *dir != "" {
			return fmt.Errorf("cannot install during a session")
		}
		home, err := localfs.Home()
		if err != nil {
			return err
		}
		bin, err := os.Executable()
		if err != nil {
			return err
		}
		path, digest, err := session.InstallPluginManifest(bin, filepath.Join(home, ".local/share/tunhub/plugins"))
		if err != nil {
			return err
		}
		fmt.Printf("%s\nSHA-256 %s\n", path, digest)
		return nil
	}
	if *dir != "" {
		path, err := filepath.Abs(*dir)
		if err != nil {
			return err
		}
		active, err := session.Load(path)
		if err != nil {
			return err
		}
		// Also recognize a private HOME when launched by hand with only the flag.
		if err := os.Setenv("TUNHUB_SESSION_DIR", path); err != nil {
			return err
		}
		cfg.Session = active
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	var studio *server.Server
	var err error
	if cfg.Session != nil {
		if cfg.Listen == "" {
			cfg.Listen = "127.0.0.1:0"
		}
		studio, err = server.Listen(cfg)
	} else {
		if !*noOpen {
			cfg.IdleTimeout = 2 * time.Minute
		}
		if cfg.Listen == "" {
			cfg.Listen = "127.0.0.1:41937"
			studio, err = server.Listen(cfg)
			if err != nil {
				cfg.Listen = "127.0.0.1:0"
				studio, err = server.Listen(cfg)
			}
		} else {
			studio, err = server.Listen(cfg)
		}
	}
	if err != nil {
		return err
	}
	if cfg.Session != nil {
		// os.Stdout is unbuffered. Encode writes the entire newline-terminated ready record.
		if err := json.NewEncoder(os.Stdout).Encode(struct {
			Ready bool   `json:"ready"`
			URL   string `json:"url"`
		}{true, studio.URL()}); err != nil {
			return err
		}
	} else {
		fmt.Println(studio.URL())
		if !*noOpen {
			openBrowser(studio.URL(), *app)
		}
	}
	return studio.Serve(ctx)
}

func openBrowser(url string, app bool) {
	cmd := exec.Command("xdg-open", url)
	if app {
		for _, candidate := range []string{"chromium", "google-chrome", "brave"} {
			if bin, err := exec.LookPath(candidate); err == nil {
				cmd = exec.Command(bin, "--app="+url)
				break
			}
		}
	}
	if err := cmd.Start(); err != nil {
		fmt.Fprintln(os.Stderr, "Could not open browser. Use the printed URL.")
		return
	}
	go cmd.Wait()
}
