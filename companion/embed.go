package companion

import (
	"embed"
	"io/fs"
)

//go:embed all:embeddist
var dist embed.FS

func Web() fs.FS {
	name := "embeddist"
	if _, err := fs.Stat(dist, "embeddist/index.html"); err != nil {
		name += "/.placeholder"
	}
	web, err := fs.Sub(dist, name)
	if err != nil {
		panic(err)
	}
	return web
}
