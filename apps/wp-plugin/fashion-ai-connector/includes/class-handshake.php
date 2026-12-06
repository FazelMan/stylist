<?php
/**
 * POST /wp-json/wc-fashion-ai/v1/handshake (Q193): the platform, authenticated by the API keys
 * WooCommerce just issued (Basic auth over https, a user who can manage WooCommerce), hands the
 * plugin its connection id and shared secret. Accepted only while a pairing started from this
 * site's settings page is open (30 minutes).
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Handshake {

	public const ROUTE_NAMESPACE = 'wc-fashion-ai/v1';

	public function __construct( private FAIC_Settings $settings ) {}

	public function register(): void {
		add_action( 'rest_api_init', array( $this, 'routes' ) );
	}

	public function routes(): void {
		register_rest_route(
			self::ROUTE_NAMESPACE,
			'/handshake',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'handle' ),
				'permission_callback' => array( $this, 'allowed' ),
			)
		);
	}

	public function allowed(): bool {
		return current_user_can( 'manage_woocommerce' );
	}

	/**
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function handle( $request ) {
		if ( ! $this->settings->pairing_open() ) {
			return new WP_Error( 'faic_no_pairing', 'no pairing in progress', array( 'status' => 409 ) );
		}
		$body = $request->get_json_params();
		$body = is_array( $body ) ? $body : array();
		$id       = isset( $body['connectionId'] ) ? (string) $body['connectionId'] : '';
		$secret   = isset( $body['secret'] ) ? (string) $body['secret'] : '';
		$platform = isset( $body['platformUrl'] ) ? (string) $body['platformUrl'] : '';
		$panel    = isset( $body['panelUrl'] ) ? (string) $body['panelUrl'] : '';
		if ( ! preg_match( '/^[a-z0-9]{10,40}$/', $id ) || ! preg_match( '/^[0-9a-f]{64}$/', $secret ) || ! self::is_http_url( $platform ) ) {
			return new WP_Error( 'faic_bad_handshake', 'invalid handshake', array( 'status' => 400 ) );
		}
		$this->settings->save_connection( $id, $secret, $platform, $panel );
		delete_transient( 'faic_status' );
		delete_transient( 'faic_categories' );
		return new WP_REST_Response( array( 'ok' => true, 'pluginVersion' => FAIC_VERSION ), 200 );
	}

	public static function is_http_url( string $url ): bool {
		$scheme = wp_parse_url( $url, PHP_URL_SCHEME );
		return false !== filter_var( $url, FILTER_VALIDATE_URL ) && in_array( $scheme, array( 'https', 'http' ), true );
	}
}
