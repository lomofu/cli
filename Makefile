.PHONY: dev setup check build

dev check build: setup
	bun run $@

setup:
	bun install --frozen-lockfile --ignore-scripts
