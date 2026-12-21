<?php
/**
 * Signed calls to the platform's plugin API (M1.10). Never called while rendering a storefront
 * page: only from wp-admin, AJAX of the admin and Action Scheduler jobs.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Api_Error extends Exception {

	public function __construct( public readonly string $error_code, public readonly int $status, string $message = '' ) {
		parent::__construct( '' !== $message ? $message : $error_code );
	}
}

class FAIC_Api {

	public const BASE = '/v1/integrations/woocommerce';

	public function __construct( private FAIC_Settings $settings ) {}

	/**
	 * One signed request; the decoded JSON answer, or FAIC_Api_Error.
	 *
	 * @param array<string, mixed>|null $body    JSON body.
	 * @param array<string, string>     $headers Extra headers (Idempotency-Key).
	 * @return array<string, mixed>
	 * @throws FAIC_Api_Error When not connected, unreachable or answered with an error.
	 */
	public function request( string $method, string $path, ?array $body = null, array $headers = array(), ?string $delivery = null ): array {
		$raw = null === $body ? null : (string) wp_json_encode( $body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		return $this->send( $method, $path, $raw, 'application/json', $headers, $delivery );
	}

	/**
	 * ADR 0076: the size-chart file as raw bytes; the platform parses it (one parser for the
	 * panel and the plugin) and answers the tables with their flat values.
	 *
	 * @return array<string, mixed>
	 * @throws FAIC_Api_Error When not connected, unreachable or answered with an error.
	 */
	public function parse_size_charts( string $file ): array {
		return $this->send( 'POST', self::BASE . '/plugin/size-charts/parse', $file, 'application/octet-stream', array(), null, 30 );
	}

	/**
	 * @param array<string, string> $headers
	 * @return array<string, mixed>
	 * @throws FAIC_Api_Error When not connected, unreachable or answered with an error.
	 */
	private function send( string $method, string $path, ?string $body, string $content_type, array $headers, ?string $delivery, int $timeout = 15 ): array {
		if ( ! $this->settings->is_connected() ) {
			throw new FAIC_Api_Error( 'NOT_CONNECTED', 0, __( 'افزونه هنوز به پلتفرم وصل نشده است.', 'fashion-ai-connector' ) );
		}
		$raw     = $body ?? '';
		$signed  = FAIC_Signer::headers(
			$this->settings->connection_id(),
			$this->settings->secret(),
			$method,
			$path,
			$delivery ?? FAIC_Signer::delivery_id(),
			$raw
		);
		$args    = array(
			'method'      => $method,
			'timeout'     => $timeout,
			'redirection' => 0,
			'headers'     => array_merge( array( 'Accept' => 'application/json' ), $signed, $headers ),
		);
		if ( null !== $body ) {
			$args['headers']['Content-Type'] = $content_type;
			$args['body']                    = $raw;
		}
		$response = wp_remote_request( $this->settings->platform_url() . $path, $args );
		if ( is_wp_error( $response ) ) {
			throw new FAIC_Api_Error( 'UNREACHABLE', 0, __( 'ارتباط با پلتفرم برقرار نشد.', 'fashion-ai-connector' ) );
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		$data   = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		$data   = is_array( $data ) ? $data : array();
		if ( $status < 200 || $status >= 300 ) {
			$error = isset( $data['error'] ) && is_array( $data['error'] ) ? $data['error'] : array();
			throw new FAIC_Api_Error(
				isset( $error['code'] ) ? (string) $error['code'] : 'HTTP_' . $status,
				$status,
				isset( $error['message'] ) ? (string) $error['message'] : ''
			);
		}
		return $data;
	}

	/** @return array<string, mixed> */
	public function status(): array {
		return $this->request( 'GET', self::BASE . '/plugin/status' );
	}

	/** @return array<string, mixed> */
	public function categories(): array {
		return $this->request( 'GET', self::BASE . '/plugin/categories' );
	}

	/**
	 * @param list<array{id: string, name: string}> $categories
	 * @return array<string, mixed>
	 */
	public function suggest( array $categories ): array {
		return $this->request( 'POST', self::BASE . '/plugin/categories/suggest', array( 'categories' => $categories ) );
	}

	/**
	 * @param list<array{wooCategoryId: string, wooName: string, categoryId: ?string}> $maps
	 * @return array<string, mixed>
	 */
	public function put_maps( array $maps ): array {
		return $this->request( 'PUT', self::BASE . '/plugin/categories', array( 'maps' => $maps ) );
	}

	/** @return array<string, mixed> */
	public function sync(): array {
		return $this->request( 'POST', self::BASE . '/plugin/sync' );
	}

	/**
	 * @param array<string, mixed> $body
	 * @return array<string, mixed>
	 */
	public function photoshoot( array $body, string $idempotency_key ): array {
		return $this->request( 'POST', self::BASE . '/plugin/photoshoot', $body, array( 'Idempotency-Key' => $idempotency_key ) );
	}

	/** @return array<string, mixed> */
	public function batch( string $batch_id ): array {
		return $this->request( 'GET', self::BASE . '/plugin/photoshoot/' . rawurlencode( $batch_id ) );
	}

	/**
	 * @param array<string, mixed> $body
	 * @return array<string, mixed>
	 */
	public function publish( string $batch_id, array $body ): array {
		return $this->request( 'POST', self::BASE . '/plugin/photoshoot/' . rawurlencode( $batch_id ) . '/publish', $body );
	}

	/**
	 * The signed product event (Webhooks).
	 *
	 * @param array<string, mixed> $body
	 * @return array<string, mixed>
	 */
	public function webhook( array $body, string $delivery ): array {
		return $this->request( 'POST', self::BASE . '/webhook', $body, array(), $delivery );
	}

	/**
	 * Completed and refunded order lines (M3.3, Sales).
	 *
	 * @param array<string, mixed> $body
	 * @return array<string, mixed>
	 */
	public function sales_events( array $body, string $delivery ): array {
		return $this->request( 'POST', self::BASE . '/plugin/sales-events', $body, array(), $delivery );
	}

	/**
	 * Cached status for admin screens (60 s), null when the platform cannot be reached.
	 *
	 * @return array<string, mixed>|null
	 */
	public function cached_status( bool $fresh = false ): ?array {
		$cached = $fresh ? false : get_transient( 'faic_status' );
		if ( is_array( $cached ) ) {
			return $cached;
		}
		try {
			$status = $this->status();
		} catch ( FAIC_Api_Error $e ) {
			return null;
		}
		set_transient( 'faic_status', $status, MINUTE_IN_SECONDS );
		update_option( 'faic_tryon_enabled', empty( $status['tryonEnabled'] ) ? 'no' : 'yes', true );
		return $status;
	}

	/**
	 * Cached taxonomy and maps (10 minutes).
	 *
	 * @return array<string, mixed>|null
	 */
	public function cached_categories( bool $fresh = false ): ?array {
		$cached = $fresh ? false : get_transient( 'faic_categories' );
		if ( is_array( $cached ) ) {
			return $cached;
		}
		try {
			$categories = $this->categories();
		} catch ( FAIC_Api_Error $e ) {
			return null;
		}
		set_transient( 'faic_categories', $categories, 10 * MINUTE_IN_SECONDS );
		// The storefront size table reads labels locally (no platform call on a product page).
		update_option( 'faic_measurement_labels', (array) ( $categories['measurementLabels'] ?? array() ), true );
		return $categories;
	}
}
