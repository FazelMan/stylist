#!/usr/bin/env bash
# Smoke test of the plugin in a real WordPress + WooCommerce (Docker; no wp-env needed).
#   WP_IMAGE=wordpress:6.8-php8.3-apache WC_VERSION=8.9.3 tests/smoke/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
plugin="$(cd "$here/../.." && pwd)"
wp_image="${WP_IMAGE:-wordpress:6.8-php8.3-apache}"
db_image="${DB_IMAGE:-mariadb:11.4}"
wc_version="${WC_VERSION:-8.9.3}"
wpcli_version="2.12.0"
out="${FAIC_OUT_DIR:-$plugin/tests/smoke/out}"
name="faic-smoke-$$"

cleanup() { docker rm -f "$name-wp" "$name-db" >/dev/null 2>&1 || true; docker network rm "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

mkdir -p "$out"
docker network create "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" -e MARIADB_ROOT_PASSWORD=root -e MARIADB_DATABASE=wp "$db_image" >/dev/null
docker run -d --name "$name-wp" --network "$name" \
  -e WORDPRESS_DB_HOST="$name-db" -e WORDPRESS_DB_USER=root -e WORDPRESS_DB_PASSWORD=root -e WORDPRESS_DB_NAME=wp \
  -v "$plugin:/var/www/html/wp-content/plugins/fashion-ai-connector:ro" \
  -v "$out:/faic-out" "$wp_image" >/dev/null

wp() { docker exec -e FAIC_OUT=/faic-out "$name-wp" php /usr/local/bin/wp --allow-root --path=/var/www/html "$@"; }

docker exec "$name-wp" sh -c "curl -fsSL -o /usr/local/bin/wp https://github.com/wp-cli/wp-cli/releases/download/v$wpcli_version/wp-cli-$wpcli_version.phar"
for _ in $(seq 1 60); do
  docker exec "$name-wp" test -f /var/www/html/wp-config.php &&
    docker exec "$name-wp" php -r 'exit(@mysqli_connect(getenv("WORDPRESS_DB_HOST"), "root", "root", "wp") ? 0 : 1);' 2>/dev/null && break
  sleep 2
done
wp core install --url=http://localhost --title=FAIC --admin_user=admin --admin_password=admin-smoke-only --admin_email=admin@example.test --skip-email >/dev/null
wp rewrite structure '/%postname%/' >/dev/null
wp plugin install woocommerce --version="$wc_version" --activate >/dev/null
wp plugin activate fashion-ai-connector >/dev/null
wp eval-file /var/www/html/wp-content/plugins/fashion-ai-connector/tests/smoke/smoke.php
