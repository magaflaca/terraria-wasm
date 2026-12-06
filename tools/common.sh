game_version() {
  grep -o 'versionNumber = "v[0-9.]*"' "$1" | head -1 | grep -o '"v[0-9.]*"' | tr -d '"'
}
