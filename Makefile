SHELL := /bin/bash

APP := dist/mac-arm64/macterm.app
INSTALLED_APP := /Applications/macterm.app

.PHONY: all package deps rebuild test run open install clean

# `make` packages the app.
all: package

# Install dependencies when package.json or the lockfile changes.
node_modules/.package-lock.json: package.json package-lock.json
	npm ci

deps: node_modules/.package-lock.json

# node-pty must be rebuilt against Electron's ABI. The stamp lives inside
# node_modules so a fresh `npm ci` invalidates it automatically.
node_modules/.node-pty-rebuilt: node_modules/.package-lock.json
	npm run rebuild
	touch $@

rebuild: node_modules/.node-pty-rebuilt

package: rebuild
	npm run package

test: deps
	npm test

run: deps
	npm start

open: package
	open "$(APP)"

# Package and copy the app into /Applications.
install: package
	@if pgrep -x macterm >/dev/null; then \
		echo "macterm is running. Quit it first, then run 'make install' again."; \
		exit 1; \
	fi
	rm -rf "$(INSTALLED_APP)"
	ditto "$(APP)" "$(INSTALLED_APP)"
	@echo "Installed $(INSTALLED_APP)"

clean:
	rm -rf dist
