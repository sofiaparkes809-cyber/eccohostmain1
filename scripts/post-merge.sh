#!/bin/bash
set -e

echo "Running post-merge setup..."

# Install npm dependencies (non-interactive)
npm install --yes 2>&1 || true

echo "Post-merge setup complete."
