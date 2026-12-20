// ForemanWalk API: the server half of the local-first rewrite
// (stack spec 4.22). The Flutter field app is the other half and
// lands as its own slice; this API is what it syncs against.
package main

import (
	"fmt"
	"log/slog"
	"net/http"
	"os"

	"foremanwalk/internal/store"
	"foremanwalk/internal/syncx"
	"foremanwalk/internal/web"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	dbPath := os.Getenv("FOREMANWALK_DB")
	if dbPath == "" {
		dbPath = "./foremanwalk.db"
	}
	st, err := store.Open(dbPath)
	if err != nil {
		log.Error("open store", "error", err)
		os.Exit(1)
	}
	addr := os.Getenv("FOREMANWALK_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	srv := &web.Server{Store: st, Sync: &syncx.Engine{Store: st}, Log: log}
	log.Info("serving", "addr", addr, "db", dbPath)
	if err := http.ListenAndServe(addr, srv.Handler()); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
