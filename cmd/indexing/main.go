// main представляет точку входа для
// операций над поисковым индексом:
//   - создание индекса (флаг --create)
//   - заполнение индекса (флаг --scan)
//
// При отсутствии хотя бы одного из флагов, программа завершается ошибкой.
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"

	loader "quartz/internal/common/config"
	"quartz/internal/messenger/config"
	"quartz/internal/messenger/repository/cassandra"
	"quartz/internal/messenger/repository/opensearch"
)

const envFile = "deploy/messenger.env"

func main() {
	create := flag.Bool("create", false, "create the message index")
	scan := flag.Bool("scan", false, "load existing messages from Cassandra into the index")

	flag.Usage = func() {
		fmt.Fprintln(flag.CommandLine.Output(), "Usage: indexing [--create] [--scan]")
		flag.PrintDefaults()
	}
	flag.Parse()

	if !*create && !*scan {
		fmt.Fprintln(flag.CommandLine.Output(), "no action specified")
		flag.Usage()
		os.Exit(2)
	}

	if err := run(*create, *scan); err != nil {
		slog.Error("message indexing failed", "error", err)
		os.Exit(1)
	}
}

func run(create, scan bool) error {
	var cfg struct {
		OpenSearchURL string `env:"OPENSEARCH_URL,notEmpty"`
	}
	if err := loader.Load(&cfg, envFile); err != nil {
		return err
	}

	ctx := context.Background()
	index, err := opensearch.New(cfg.OpenSearchURL)
	if err != nil {
		return err
	}
	defer index.Close()

	if create {
		if err := index.CreateIndex(ctx); err != nil {
			return err
		}
	}
	if scan {
		return scanMessages(ctx, index)
	}
	return nil
}

func scanMessages(ctx context.Context, index *opensearch.Client) error {
	var cfg struct {
		Cassandra config.Cassandra `envPrefix:"CASSANDRA_"`
	}
	if err := loader.Load(&cfg, envFile); err != nil {
		return err
	}

	session, err := cassandra.NewSession(cfg.Cassandra.Hosts, cfg.Cassandra.Keyspace, cfg.Cassandra.DisableHostLookup)
	if err != nil {
		return err
	}
	defer session.Close()

	repository := cassandra.NewMessenger(session)
	return repository.ScanMessages(ctx, index.Index)
}
