<?php
/**
 * Local-only bridge between the Holiday staging copy (holiday repo, deploy/wp-staging) and a
 * Stylist running on this Mac (tools/holiday-local in the stylist repo). Copied by up.sh into
 * the staging's wp-content/mu-plugins; never uploaded to a live site.
 *
 * Works only when the staging wp-config defines HX_STAGING. The staging lock stays in force for
 * every other host; this file opens exactly one: the TLS gateway "stylist-gw".
 */
if ( ! defined( 'HX_STAGING' ) ) {
	return;
}

const FAIC_LOCAL_GATEWAY = 'stylist-gw';

// The staging wp-config sets WP_HTTP_BLOCK_EXTERNAL; WordPress then allows only the hosts named
// here. Must-use plugins load before any request, so defining it here is enough.
if ( ! defined( 'WP_ACCESSIBLE_HOSTS' ) ) {
	define( 'WP_ACCESSIBLE_HOSTS', FAIC_LOCAL_GATEWAY );
}

/** True when the URL points at the local gateway. */
function faic_local_is_gateway( string $url ): bool {
	return FAIC_LOCAL_GATEWAY === (string) wp_parse_url( $url, PHP_URL_HOST );
}

// The staging lock (priority 0) refuses every outside host; let the gateway through again.
add_filter(
	'pre_http_request',
	function ( $pre, $args, $url ) {
		if ( is_wp_error( $pre ) && 'hx_staging' === $pre->get_error_code() && faic_local_is_gateway( (string) $url ) ) {
			return false;
		}
		return $pre;
	},
	1,
	3
);

// WooCommerce posts the new API keys with wp_safe_remote_post, which refuses private addresses;
// the gateway sits on the staging's private Docker network.
add_filter(
	'http_request_host_is_external',
	function ( $external, $host ) {
		return FAIC_LOCAL_GATEWAY === $host ? true : $external;
	},
	10,
	2
);

// The gateway's certificate comes from a local CA made by up.sh; trust it for the gateway only.
add_filter(
	'http_request_args',
	function ( $args, $url ) {
		if ( faic_local_is_gateway( (string) $url ) ) {
			$args['sslcertificates'] = __DIR__ . '/faic-local-bridge/ca.pem';
		}
		return $args;
	},
	10,
	2
);

// WooCommerce checks API keys by Basic auth only over TLS (otherwise OAuth 1.0a). The local API
// reaches this copy over plain http on 127.0.0.1, so TLS is assumed only while WooCommerce's own
// key check runs (its filter has priority 15); its scope checks stay as they are.
add_filter(
	'determine_current_user',
	function ( $user ) {
		$name = isset( $_SERVER['PHP_AUTH_USER'] ) ? (string) $_SERVER['PHP_AUTH_USER'] : '';
		if ( empty( $user ) && ! is_ssl() && str_starts_with( $name, 'ck_' ) ) {
			$_SERVER['HTTPS']          = 'on';
			$GLOBALS['faic_local_tls'] = true;
		}
		return $user;
	},
	14
);
add_filter(
	'determine_current_user',
	function ( $user ) {
		if ( ! empty( $GLOBALS['faic_local_tls'] ) ) {
			unset( $_SERVER['HTTPS'] );
			$GLOBALS['faic_local_tls'] = false;
		}
		return $user;
	},
	16
);
