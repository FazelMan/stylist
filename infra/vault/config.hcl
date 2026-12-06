# Local development Vault for stylist secrets (ADR 0016). Never used in production.
# Data persists in the `vaultdata` volume; the unseal key and root token live in the macOS
# Keychain (service "stylist-vault"), written by `st vault up` on first start.
storage "file" {
  path = "/vault/file"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  # Plain HTTP is acceptable only because the port is published on 127.0.0.1 alone.
  tls_disable = true
}

# The container has no IPC_LOCK capability under every engine (Kiri); dev data only.
disable_mlock = true
ui            = false
api_addr      = "http://127.0.0.1:8210"
