<?php
/**
 * HMAC signature of every plugin → platform request (Q193).
 *
 * The canonical string matches apps/api/src/modules/integrations/woocommerce/woo-signature.ts:
 * timestamp, METHOD, path (from /v1, with query), delivery id and sha256(body), joined by "\n".
 * Both test suites check the same vector.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class FAIC_Signer {

	public const HEADER_CONNECTION = 'X-Fai-Connection';
	public const HEADER_TIMESTAMP  = 'X-Fai-Timestamp';
	public const HEADER_DELIVERY   = 'X-Fai-Delivery';
	public const HEADER_SIGNATURE  = 'X-Fai-Signature';

	public static function canonical( string $timestamp, string $method, string $path, string $delivery, string $body ): string {
		return implode( "\n", array( $timestamp, strtoupper( $method ), $path, $delivery, hash( 'sha256', $body ) ) );
	}

	public static function sign( string $secret, string $timestamp, string $method, string $path, string $delivery, string $body ): string {
		return hash_hmac( 'sha256', self::canonical( $timestamp, $method, $path, $delivery, $body ), $secret );
	}

	/**
	 * The four signature headers.
	 *
	 * @return array<string, string>
	 */
	public static function headers( string $connection_id, string $secret, string $method, string $path, string $delivery, string $body, ?int $now = null ): array {
		$timestamp = (string) ( $now ?? time() );
		return array(
			self::HEADER_CONNECTION => $connection_id,
			self::HEADER_TIMESTAMP  => $timestamp,
			self::HEADER_DELIVERY   => $delivery,
			self::HEADER_SIGNATURE  => self::sign( $secret, $timestamp, $method, $path, $delivery, $body ),
		);
	}

	/** A random delivery id (accepted by the platform: [A-Za-z0-9._:-]{1,64}). */
	public static function delivery_id(): string {
		return bin2hex( random_bytes( 16 ) );
	}
}
