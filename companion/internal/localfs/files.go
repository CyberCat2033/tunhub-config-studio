// Package localfs handles the companion's private local files.
package localfs

import (
	"crypto/rand"
	"errors"
	"io"
	"os"
	"os/user"
	"path/filepath"
	"strings"
	"syscall"
)

const MaxYAML = 262144

// The plugin launcher substitutes <session>/home and <session>/tmp.
func Home() (string, error) {
	home, err := os.UserHomeDir()
	dir := os.Getenv("TUNHUB_SESSION_DIR")
	if dir == "" && filepath.Base(home) == "home" && strings.HasPrefix(filepath.Base(filepath.Dir(home)), "tunhub-plugin-session-") {
		dir = filepath.Dir(home)
	}
	rel, relErr := filepath.Rel(dir, home)
	if dir != "" && relErr == nil && filepath.IsLocal(rel) {
		u, e := user.Current()
		if e != nil {
			return "", e
		}
		return u.HomeDir, nil
	}
	if err != nil || !filepath.IsAbs(home) {
		return "", errors.New("missing absolute home directory")
	}
	return home, nil
}

// Subdir pins the verified directory even if its pathname changes later.
func Subdir(parent *os.Root, name string, create bool) (*os.Root, error) {
	if create {
		if err := parent.Mkdir(name, 0700); err != nil && !errors.Is(err, os.ErrExist) {
			return nil, err
		}
	}
	before, err := parent.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !before.IsDir() {
		return nil, errors.New("expected a non-symlink directory")
	}
	dir, err := parent.OpenRoot(name)
	if err != nil {
		return nil, err
	}
	after, err := dir.Stat(".")
	if err != nil || !os.SameFile(before, after) {
		dir.Close()
		return nil, errors.New("directory changed")
	}
	return dir, nil
}

func PrivateDir(path string) (*os.Root, error) {
	parent := filepath.Dir(path)
	if err := os.MkdirAll(parent, 0700); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(parent)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return Subdir(root, filepath.Base(path), true)
}

func Read(dir *os.Root, name string, limit int) ([]byte, error) {
	// os.Root resolves symlinks within the root, even for O_NOFOLLOW.
	before, err := dir.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !before.Mode().IsRegular() {
		return nil, errors.New("expected a non-symlink file")
	}
	f, err := dir.OpenFile(name, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !os.SameFile(info, before) || info.Size() > int64(limit) {
		return nil, errors.New("invalid or oversized file")
	}
	data, err := io.ReadAll(io.LimitReader(f, int64(limit)+1))
	if len(data) > limit {
		return nil, errors.New("oversized file")
	}
	return data, err
}

func Write(dir *os.Root, name string, data []byte) error {
	tmp := ".tmp-" + rand.Text()
	f, err := dir.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer dir.Remove(tmp)
	_, err = f.Write(data)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return dir.Rename(tmp, name)
}
